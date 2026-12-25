(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PlannerCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const PRIORITIES = ['high', 'normal', 'low'];
  const STATUSES = ['todo', 'doing', 'done'];
  const REPEATS = ['none', 'daily', 'weekdays', 'weekly', 'monthly', 'yearly'];
  let localIdCounter = 0;

  function text(value) { return value == null ? '' : String(value); }
  function pad2(value) { return String(value).padStart(2, '0'); }
  function asTimestamp(value) {
    const n = Date.parse(value || '');
    return Number.isFinite(n) ? n : 0;
  }
  function instant(now) {
    const value = now == null ? new Date() : new Date(now);
    if (!Number.isFinite(value.getTime())) throw new Error('Thời điểm cập nhật không hợp lệ.');
    return value.toISOString();
  }
  function touchedAt(previous, now) {
    return new Date(Math.max(Date.parse(instant(now)), asTimestamp(previous) + 1)).toISOString();
  }
  function newId(prefix) {
    const generator = typeof globalThis !== 'undefined' && globalThis.crypto;
    if (generator && typeof generator.randomUUID === 'function') return prefix + '-' + generator.randomUUID();
    localIdCounter += 1;
    return prefix + '-' + Date.now().toString(36) + '-' + localIdCounter.toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  // Civil-date arithmetic deliberately uses UTC components; it does not move a
  // user's chosen calendar date across time zones or daylight-saving boundaries.
  function dateParts(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text(value));
    if (!match) return null;
    const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
    if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) return null;
    const d = new Date(0);
    d.setUTCHours(0, 0, 0, 0);
    d.setUTCFullYear(year, month - 1, day);
    if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
    return { year, month, day, date: d };
  }
  function validDate(value) { return !!dateParts(value); }
  function keyFromUTC(date) {
    return String(date.getUTCFullYear()).padStart(4, '0') + '-' + pad2(date.getUTCMonth() + 1) + '-' + pad2(date.getUTCDate());
  }
  function localDateKey(value) {
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return validDate(value) ? value : '';
    const d = value == null ? new Date() : new Date(value);
    if (!Number.isFinite(d.getTime())) return '';
    return String(d.getFullYear()).padStart(4, '0') + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function addDays(key, count) {
    const parsed = dateParts(key);
    if (!parsed || !Number.isFinite(Number(count))) return '';
    parsed.date.setUTCDate(parsed.day + Math.trunc(Number(count)));
    const result = keyFromUTC(parsed.date);
    return validDate(result) ? result : '';
  }
  function daysInMonth(year, month) {
    const d = new Date(0);
    d.setUTCFullYear(year, month, 0);
    return d.getUTCDate();
  }
  function addMonths(key, count, anchorDay) {
    const parsed = dateParts(key);
    if (!parsed || !Number.isFinite(Number(count))) return '';
    const total = parsed.year * 12 + parsed.month - 1 + Math.trunc(Number(count));
    const year = Math.floor(total / 12), month = ((total % 12) + 12) % 12 + 1;
    if (year < 1 || year > 9999) return '';
    const day = Math.min(anchorDay || parsed.day, daysInMonth(year, month));
    return String(year).padStart(4, '0') + '-' + pad2(month) + '-' + pad2(day);
  }
  function dayDistance(a, b) {
    const first = dateParts(a), second = dateParts(b);
    return first && second ? Math.round((second.date - first.date) / 86400000) : 0;
  }
  function periodRange(mode, anchorDate) {
    const anchor = validDate(anchorDate) ? anchorDate : localDateKey();
    const p = dateParts(anchor);
    if (mode === 'all' || mode === 'inbox') return { start: '', end: '' };
    if (mode === 'week') {
      const start = addDays(anchor, -((p.date.getUTCDay() + 6) % 7));
      return { start, end: addDays(start, 7) };
    }
    if (mode === 'month') {
      const start = anchor.slice(0, 7) + '-01';
      return { start, end: addMonths(start, 1) };
    }
    if (mode === 'year') return { start: anchor.slice(0, 4) + '-01-01', end: String(p.year + 1).padStart(4, '0') + '-01-01' };
    return { start: anchor, end: addDays(anchor, 1) };
  }
  function shiftPeriod(mode, anchorDate, delta) {
    const anchor = validDate(anchorDate) ? anchorDate : localDateKey();
    const shift = Number.isFinite(Number(delta)) ? Math.trunc(Number(delta)) : 0;
    if (mode === 'month') return addMonths(anchor, shift);
    if (mode === 'year') return addMonths(anchor, shift * 12);
    return addDays(anchor, shift * (mode === 'week' ? 7 : 1));
  }

  function normalizeSteps(steps, parentId) {
    if (!Array.isArray(steps)) return [];
    return steps.filter(s => typeof s === 'string' || (s && typeof s === 'object' && !Array.isArray(s))).map((step, index) => {
      const item = typeof step === 'string' ? { text: step } : step;
      return { ...item, id: text(item.id || parentId + '-step-' + index), text: text(item.text == null ? item.title : item.text).trim(), done: item.done === true };
    }).filter(step => step.text);
  }
  function importedTaskId(raw) {
    // Records from older/manual exports may lack IDs. An array position is not
    // an identity: two independent imports can both contain a different item 0.
    // Keep an unchanged imported record stable across order changes and syncs.
    const source = stableString(raw);
    let first = 2166136261, second = 5381;
    for (let i = 0; i < source.length; i += 1) {
      first = Math.imul(first ^ source.charCodeAt(i), 16777619);
      second = Math.imul(second, 33) ^ source.charCodeAt(i);
    }
    return 'legacy-plan-' + (first >>> 0).toString(36) + '-' + (second >>> 0).toString(36);
  }
  function normalizeTask(raw) {
    const id = text(raw.id || importedTaskId(raw));
    const estimate = Number(raw.estimateMinutes);
    const createdAt = asTimestamp(raw.createdAt) ? new Date(raw.createdAt).toISOString() : '';
    const updatedAt = asTimestamp(raw.updatedAt) ? new Date(raw.updatedAt).toISOString() : createdAt;
    const task = {
      ...raw,
      id,
      title: text(raw.title).trim(),
      notes: text(raw.notes),
      category: text(raw.category),
      subCategory: text(raw.subCategory),
      plannedDate: validDate(raw.plannedDate) ? raw.plannedDate : '',
      plannedTime: /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(text(raw.plannedTime)) ? raw.plannedTime : '',
      dueDate: validDate(raw.dueDate) ? raw.dueDate : '',
      priority: PRIORITIES.includes(raw.priority) ? raw.priority : 'normal',
      status: STATUSES.includes(raw.status) ? raw.status : 'todo',
      estimateMinutes: Number.isFinite(estimate) ? Math.max(0, estimate) : 0,
      steps: normalizeSteps(raw.steps, id),
      repeat: REPEATS.includes(raw.repeat) ? raw.repeat : 'none',
      repeatAnchorDate: validDate(raw.repeatAnchorDate) ? raw.repeatAnchorDate : '',
      seriesId: text(raw.seriesId),
      generatedFrom: text(raw.generatedFrom),
      recurrenceIndex: Number.isSafeInteger(raw.recurrenceIndex) && raw.recurrenceIndex >= 0 ? raw.recurrenceIndex : 0,
      completedAt: asTimestamp(raw.completedAt) ? new Date(raw.completedAt).toISOString() : null,
      createdAt,
      updatedAt,
      deletedAt: asTimestamp(raw.deletedAt) ? new Date(raw.deletedAt).toISOString() : null,
    };
    if (task.repeat !== 'none' && !effectiveDate(task)) task.repeat = 'none';
    if (task.repeat !== 'none' && !task.repeatAnchorDate) task.repeatAnchorDate = effectiveDate(task);
    return task;
  }
  function stableString(value) {
    if (Array.isArray(value)) return '[' + value.map(stableString).join(',') + ']';
    if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stableString(value[key])).join(',') + '}';
    return JSON.stringify(value);
  }
  function chooseLatest(a, b) {
    const aTime = Math.max(asTimestamp(a.updatedAt), asTimestamp(a.deletedAt));
    const bTime = Math.max(asTimestamp(b.updatedAt), asTimestamp(b.deletedAt));
    if (aTime !== bTime) return aTime > bTime ? a : b;
    if (!!a.deletedAt !== !!b.deletedAt) return a.deletedAt ? a : b;
    return stableString(a) >= stableString(b) ? a : b;
  }
  function normalizePlans(plans) {
    if (!Array.isArray(plans)) return [];
    const byId = new Map(), importedCopies = new Map();
    plans.forEach(raw => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
      let item = normalizeTask(raw);
      if (!raw.id) {
        const copy = importedCopies.get(item.id) || 0;
        importedCopies.set(item.id, copy + 1);
        // Identical, separately listed tasks still represent distinct items.
        if (copy) item = normalizeTask({ ...raw, id: item.id + '-copy-' + copy });
      }
      byId.set(item.id, byId.has(item.id) ? chooseLatest(byId.get(item.id), item) : item);
    });
    return Array.from(byId.values());
  }
  function validateInput(input) {
    if (!text(input.title).trim()) throw new Error('Hãy nhập tên công việc.');
    for (const key of ['plannedDate', 'dueDate']) {
      if (input[key] && !validDate(input[key])) throw new Error('Ngày của công việc không hợp lệ.');
    }
    if (input.plannedTime && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(text(input.plannedTime))) throw new Error('Giờ dự kiến không hợp lệ.');
    if (input.estimateMinutes != null && (!Number.isFinite(Number(input.estimateMinutes)) || Number(input.estimateMinutes) < 0)) throw new Error('Thời lượng dự kiến phải là số phút không âm.');
    if (input.repeat && !REPEATS.includes(input.repeat)) throw new Error('Kiểu lặp lại không hợp lệ.');
    if (input.repeat && input.repeat !== 'none' && !input.plannedDate && !input.dueDate) throw new Error('Hãy chọn ngày thực hiện hoặc hạn hoàn thành trước khi đặt lặp lại.');
  }
  function createTask(input, now) {
    const raw = input && typeof input === 'object' ? input : {};
    validateInput(raw);
    const time = instant(now);
    const task = normalizeTask({ ...raw, id: text(raw.id || newId('plan')), createdAt: time, updatedAt: time, completedAt: raw.status === 'done' ? time : null, deletedAt: null });
    if (task.repeat !== 'none') {
      task.seriesId = task.seriesId || task.id;
      task.repeatAnchorDate = task.repeatAnchorDate || effectiveDate(task);
    }
    return task;
  }
  function updateTask(task, input, now) {
    if (!task || typeof task !== 'object') throw new Error('Không tìm thấy công việc.');
    const before = normalizeTask(task);
    if (before.deletedAt) throw new Error('Công việc đã bị xóa.');
    const changes = input && typeof input === 'object' ? input : {};
    const raw = { ...before, ...changes, id: before.id, createdAt: before.createdAt, deletedAt: null };
    validateInput(raw);
    const next = normalizeTask(raw);
    next.updatedAt = touchedAt(before.updatedAt, now);
    next.completedAt = next.status === 'done' ? before.completedAt || next.updatedAt : null;
    if (next.repeat !== 'none') {
      if (effectiveDate(next) !== effectiveDate(before) || next.repeat !== before.repeat) next.repeatAnchorDate = effectiveDate(next);
      next.seriesId = next.seriesId || next.id;
    }
    return next;
  }
  function effectiveDate(task) { return task.plannedDate || task.dueDate || ''; }
  function isOverdue(task, today) {
    const current = validDate(today) ? today : localDateKey();
    const deadline = task.dueDate || task.plannedDate;
    return !task.deletedAt && task.status !== 'done' && !!deadline && deadline < current;
  }

  function nextOccurrenceDate(task, completedDate) {
    const current = effectiveDate(task), anchor = task.repeatAnchorDate || current;
    if (!validDate(current) || !validDate(anchor) || task.repeat === 'none') return '';
    const cutoff = validDate(completedDate) && completedDate > current ? completedDate : current;
    const source = dateParts(current), fixed = dateParts(anchor), cut = dateParts(cutoff);
    if (task.repeat === 'daily') return addDays(cutoff, 1);
    if (task.repeat === 'weekdays') {
      let day = addDays(cutoff, 1);
      while (dateParts(day) && [0, 6].includes(dateParts(day).date.getUTCDay())) day = addDays(day, 1);
      return day;
    }
    if (task.repeat === 'weekly') return addDays(current, (Math.floor(dayDistance(current, cutoff) / 7) + 1) * 7);
    if (task.repeat === 'monthly') {
      let months = (cut.year - source.year) * 12 + cut.month - source.month;
      let candidate = addMonths(current, months, fixed.day);
      if (candidate <= cutoff) candidate = addMonths(current, months + 1, fixed.day);
      return candidate;
    }
    if (task.repeat === 'yearly') {
      let year = cut.year;
      let candidate = String(year).padStart(4, '0') + '-' + pad2(fixed.month) + '-' + pad2(Math.min(fixed.day, daysInMonth(year, fixed.month)));
      if (candidate <= cutoff) {
        year += 1;
        candidate = String(year).padStart(4, '0') + '-' + pad2(fixed.month) + '-' + pad2(Math.min(fixed.day, daysInMonth(year, fixed.month)));
      }
      return validDate(candidate) ? candidate : '';
    }
    return '';
  }
  function completeTask(tasks, id, done, now) {
    const list = normalizePlans(tasks), index = list.findIndex(task => task.id === text(id));
    if (index < 0 || list[index].deletedAt) return list;
    const before = list[index], shouldComplete = done !== false;
    if ((before.status === 'done') === shouldComplete) return list;
    const time = touchedAt(before.updatedAt, now);
    const task = { ...before, status: shouldComplete ? 'done' : 'todo', completedAt: shouldComplete ? time : null, updatedAt: time };
    list[index] = task;
    if (!shouldComplete || task.repeat === 'none') return list;
    // Include deleted successors in this lookup: deleting the next occurrence
    // should not silently recreate it when a completed occurrence is reopened.
    if (list.some(item => item.generatedFrom === task.id)) return list;
    const nextDate = nextOccurrenceDate(task, localDateKey(now == null ? new Date() : now));
    if (!nextDate) return list;
    const seriesId = task.seriesId || task.id;
    const recurrenceIndex = task.recurrenceIndex + 1;
    const nextId = 'repeat:' + seriesId + ':' + recurrenceIndex;
    if (list.some(item => item.id === nextId)) return list;
    const nextTask = {
      ...task,
      id: nextId,
      seriesId,
      generatedFrom: task.id,
      recurrenceIndex,
      repeatAnchorDate: task.repeatAnchorDate || effectiveDate(task),
      status: 'todo',
      completedAt: null,
      deletedAt: null,
      createdAt: time,
      updatedAt: time,
      steps: task.steps.map((step, i) => ({ ...step, id: nextId + '-step-' + i, done: false })),
    };
    if (task.plannedDate) {
      nextTask.plannedDate = nextDate;
      nextTask.dueDate = task.dueDate ? addDays(nextDate, dayDistance(task.plannedDate, task.dueDate)) : '';
    } else {
      nextTask.plannedDate = '';
      nextTask.dueDate = nextDate;
    }
    list.push(nextTask);
    return list;
  }
  function deleteTask(tasks, id, now) {
    return normalizePlans(tasks).map(task => {
      if (task.id !== text(id) || task.deletedAt) return task;
      const time = touchedAt(task.updatedAt, now);
      return { ...task, deletedAt: time, updatedAt: time };
    });
  }
  function mergePlans(local, remote) {
    const byId = new Map();
    for (const task of normalizePlans(local).concat(normalizePlans(remote))) {
      byId.set(task.id, byId.has(task.id) ? chooseLatest(byId.get(task.id), task) : task);
    }
    return Array.from(byId.values()).sort((a, b) => a.id.localeCompare(b.id));
  }

  function fold(value) {
    return text(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLocaleLowerCase('vi');
  }
  function filterTasks(tasks, options) {
    const opts = options || {}, mode = opts.mode || 'day';
    const today = validDate(opts.today) ? opts.today : localDateKey();
    const range = periodRange(mode, opts.anchorDate);
    const currentPeriod = !!range.start && range.start <= today && today < range.end;
    const search = fold(opts.search).trim();
    let filtered = normalizePlans(tasks).filter(task => {
      if (task.deletedAt) return false;
      const date = effectiveDate(task);
      let included = mode === 'all' || (mode === 'inbox' ? !date : !!date && date >= range.start && date < range.end);
      if (mode !== 'inbox' && opts.includeUnscheduled && !date) included = true;
      if (opts.includeOverdue && currentPeriod && isOverdue(task, today)) included = true;
      if (!included) return false;
      if (opts.status === 'open' && task.status === 'done') return false;
      if (STATUSES.includes(opts.status) && task.status !== opts.status) return false;
      if (opts.status === 'overdue' && !isOverdue(task, today)) return false;
      if (opts.category && opts.category !== 'all' && task.category !== opts.category) return false;
      if (search && !fold([task.title, task.notes, task.category, task.subCategory, ...task.steps.map(s => s.text)].join(' ')).includes(search)) return false;
      return true;
    });
    const sort = opts.sort || 'date';
    const name = (a, b) => a.title.localeCompare(b.title, 'vi', { sensitivity: 'base' }) || a.id.localeCompare(b.id);
    const byDate = (a, b) => (effectiveDate(a) || '9999-12-31').localeCompare(effectiveDate(b) || '9999-12-31') || (a.plannedTime || '99:99').localeCompare(b.plannedTime || '99:99');
    filtered.sort((a, b) => {
      if (sort === 'name' || sort === 'name_asc') return name(a, b);
      if (sort === 'priority') return PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority) || byDate(a, b) || name(a, b);
      if (sort === 'due' || sort === 'dueDate') return (a.dueDate || effectiveDate(a) || '9999-12-31').localeCompare(b.dueDate || effectiveDate(b) || '9999-12-31') || name(a, b);
      if (sort === 'created') return asTimestamp(b.createdAt) - asTimestamp(a.createdAt) || name(a, b);
      return byDate(a, b) || PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority) || name(a, b);
    });
    return filtered;
  }
  function taskActualMinutes(taskId, logs) {
    if (!Array.isArray(logs)) return 0;
    return logs.reduce((total, log) => {
      if (!log || log.deletedAt || text(log.planId == null ? log.taskId : log.planId) !== text(taskId)) return total;
      const start = Date.parse(log.startTime), end = Date.parse(log.endTime);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return total;
      return total + (end - start) / 60000;
    }, 0);
  }
  function summarize(tasks, logs, today) {
    const list = normalizePlans(tasks).filter(task => !task.deletedAt);
    const result = { total: list.length, done: 0, doing: 0, todo: 0, open: 0, overdue: 0, plannedMinutes: 0, actualMinutes: 0, completedSteps: 0, totalSteps: 0, completionPercent: 0 };
    for (const task of list) {
      result[task.status] += 1;
      if (task.status !== 'done') result.open += 1;
      if (isOverdue(task, today)) result.overdue += 1;
      result.plannedMinutes += task.estimateMinutes;
      result.actualMinutes += taskActualMinutes(task.id, logs);
      result.totalSteps += task.steps.length;
      result.completedSteps += task.steps.filter(step => step.done).length;
    }
    result.completionPercent = result.total ? Math.round(result.done * 100 / result.total) : 0;
    return result;
  }

  return Object.freeze({
    PRIORITIES, STATUSES, REPEATS, localDateKey, validDate, addDays, addMonths,
    periodRange, shiftPeriod, normalizePlans, createTask, updateTask,
    completeTask, deleteTask, mergePlans, effectiveDate, isOverdue,
    nextOccurrenceDate, filterTasks, taskActualMinutes, summarize,
  });
});
