/* TimeTrack planner UI. All persisted changes go through the host application's save. */
(function (root) {
  'use strict';

  const MODES = [['day', 'Ngày'], ['week', 'Tuần'], ['month', 'Tháng'], ['year', 'Năm']];
  const PRIORITIES = { high: 'Cao', normal: 'Vừa', low: 'Thấp' };
  const STATUSES = { todo: 'Chưa làm', doing: 'Đang làm', done: 'Hoàn thành' };
  const REPEATS = { none: 'Không lặp', daily: 'Hằng ngày', weekdays: 'Thứ Hai – Thứ Sáu', weekly: 'Hằng tuần', monthly: 'Hằng tháng', yearly: 'Hằng năm' };
  const PATHS = {
    plus: 'M12 5v14M5 12h14', close: 'M6 6l12 12M18 6L6 18',
    left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7',
    clock: 'M12 8v4l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
    calendar: 'M8 3v4M16 3v4M4 10h16M5 5h14a1 1 0 0 1 1 1v14H4V6a1 1 0 0 1 1-1',
    search: 'M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
    edit: 'M4 16v4h4L20 8l-4-4L4 16M13 7l4 4',
    trash: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7',
    list: 'M9 6h12M9 12h12M9 18h12M3 5l1 1 2-2M3 11l1 1 2-2M3 17l1 1 2-2',
    repeat: 'M4 7h14l-3-3M18 7l-3 3M20 17H6l3 3M6 17l3-3',
    flag: 'M5 22V3M5 4c4-4 8 4 14 0v10c-6 4-10-4-14 0'
  };
  let bridge;
  let core;
  let host;
  let dialog;
  let editor = null;
  let feedbackTimer;
  let priorFocus;
  let priorFocusTaskId;
  const refs = {};
  const state = { mode: 'day', anchorDate: '', view: 'scheduled', status: 'all', category: '', search: '', sort: 'priority', expanded: new Set() };

  function element(tag, options, ...children) {
    const node = document.createElement(tag);
    Object.entries(options || {}).forEach(([key, value]) => {
      if (value === undefined || value === null) return;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key === 'on') Object.entries(value).forEach(([type, fn]) => node.addEventListener(type, fn));
      else if (key === 'hidden') node.hidden = !!value;
      else if (key === 'value') node.value = value;
      else if (key === 'checked') node.checked = !!value;
      else node.setAttribute(key, value);
    });
    children.flat().forEach(child => {
      if (child === undefined || child === null) return;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    });
    return node;
  }
  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    [['viewBox', '0 0 24 24'], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '1.8'], ['stroke-linecap', 'round'], ['stroke-linejoin', 'round'], ['aria-hidden', 'true']].forEach(([key, value]) => svg.setAttribute(key, value));
    svg.classList.add('tt-plan-icon');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', PATHS[name] || PATHS.list);
    svg.append(path);
    return svg;
  }
  function button(label, action, style, iconName) {
    return element('button', { type: 'button', class: style || 'tt-plan-button', on: { click: action } }, iconName ? icon(iconName) : null, label ? element('span', {}, label) : null);
  }
  function iconButton(label, action, name, style) {
    const node = button('', action, style || 'tt-plan-icon-button', name);
    node.setAttribute('aria-label', label);
    node.title = label;
    return node;
  }
  function select(options, label, change) {
    const node = element('select', { class: 'tt-plan-select', 'aria-label': label, on: { change } });
    options.forEach(([value, text]) => node.append(element('option', { value }, text)));
    return node;
  }
  function today() { return core.localDateKey(new Date()); }
  function allTasks() { return core.normalizePlans(bridge.getDB().plans || []); }
  function activeTasks() { return allTasks().filter(task => !task.deletedAt); }
  function localDate(value) {
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const [year, month, day] = value.split('-').map(Number);
    return new Date(year, month - 1, day, 12);
  }
  function shortDate(value, year = false) {
    const date = localDate(value);
    return date ? date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', ...(year ? { year: 'numeric' } : {}) }) : 'Chưa xếp lịch';
  }
  function dateName(value) {
    const date = localDate(value);
    if (!date) return 'Chưa xếp lịch';
    const name = date.toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit' });
    return name.charAt(0).toUpperCase() + name.slice(1);
  }
  function minutes(value) {
    const total = Math.max(0, Math.round(Number(value) || 0));
    const hours = Math.floor(total / 60);
    const remainder = total % 60;
    return hours ? hours + ' giờ' + (remainder ? ' ' + remainder + ' phút' : '') : total + ' phút';
  }
  function metricMinutes(value) {
    const total = Math.max(0, Math.round(Number(value) || 0));
    return total >= 60 ? Math.floor(total / 60) + 'g' + (total % 60 ? ' ' + total % 60 + 'p' : '') : total + 'p';
  }
  function newStepId() {
    // Steps keep their identity when an earlier step is removed or reordered.
    return 'step-' + (root.crypto && typeof root.crypto.randomUUID === 'function'
      ? root.crypto.randomUUID()
      : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12));
  }
  function announce(text, isError = false) {
    if (!refs.feedback) return;
    refs.feedback.textContent = text;
    refs.feedback.classList.toggle('tt-plan-feedback-error', isError);
    refs.feedback.hidden = false;
    clearTimeout(feedbackTimer);
    feedbackTimer = setTimeout(() => { refs.feedback.hidden = true; }, 4500);
  }
  function commit(tasks, message) {
    bridge.getDB().plans = tasks;
    bridge.save();
    render();
    if (message) announce(message);
  }
  function safely(action) {
    try { return action(); }
    catch (error) { announce(error.message || 'Chưa lưu được công việc. Vui lòng thử lại.', true); return undefined; }
  }
  function focusListItem(taskId, stepId) {
    const card = [...refs.list.querySelectorAll('[data-plan-id]')].find(node => node.dataset.planId === taskId);
    const completed = card && card.closest('.tt-plan-completed');
    let target;
    if (completed && !completed.open) target = completed.querySelector('summary');
    else if (card && stepId) target = [...card.querySelectorAll('[data-plan-step-id]')].find(node => node.dataset.planStepId === stepId);
    else if (card) target = card.querySelector('.tt-plan-checkbox');
    if (!target) target = refs.list.querySelector('.tt-plan-completed > summary') || refs.quickInput;
    if (target) target.focus({ preventScroll: true });
  }

  function init(options) {
    bridge = options;
    core = root.PlannerCore;
    host = document.getElementById('tab-planner');
    if (!host || !core) return;
    if (!state.anchorDate) state.anchorDate = today();
    if (!refs.shell || !host.contains(refs.shell)) mount();
    render();
  }
  function mount() {
    const shell = element('div', { class: 'tt-plan-shell' });
    refs.shell = shell;
    const heading = element('div', { class: 'tt-plan-heading' },
      element('div', {}, element('p', { class: 'tt-plan-eyebrow' }, 'LÀM VIỆC CÓ CHỦ ĐÍCH'), element('h2', {}, 'Kế hoạch của tôi')),
      button('Thêm việc', () => openTask(), 'tt-plan-button tt-plan-primary', 'plus'));
    const periods = element('div', { class: 'tt-plan-periods', role: 'group', 'aria-label': 'Khoảng thời gian kế hoạch' });
    refs.periodButtons = {};
    MODES.forEach(([mode, text]) => {
      const b = button(text, () => { state.mode = mode; state.view = 'scheduled'; render(); });
      b.dataset.planMode = mode;
      refs.periodButtons[mode] = b;
      periods.append(b);
    });
    refs.rangeTitle = element('h3', { class: 'tt-plan-range-title' });
    refs.rangeSubtitle = element('span', { class: 'tt-plan-muted' });
    refs.anchor = element('input', { type: 'date', class: 'tt-plan-date-input', 'aria-label': 'Ngày xem kế hoạch', on: { change: event => {
      const input = event.target.value;
      if (!input) return;
      state.anchorDate = state.mode === 'year' ? input.padStart(4, '0') + '-01-01' : state.mode === 'month' ? input + '-01' : input;
      if (!localDate(state.anchorDate) || +state.anchorDate.slice(0, 4) < 1900 || +state.anchorDate.slice(0, 4) > 9998) { state.anchorDate = today(); }
      render();
    } } });
    refs.rangeControls = element('div', { class: 'tt-plan-range-controls' },
      iconButton('Kỳ trước', () => { state.anchorDate = core.shiftPeriod(state.mode, state.anchorDate, -1); render(); }, 'left'),
      refs.anchor,
      iconButton('Kỳ tiếp theo', () => { state.anchorDate = core.shiftPeriod(state.mode, state.anchorDate, 1); render(); }, 'right'),
      button('Hôm nay', () => { state.anchorDate = today(); state.view = 'scheduled'; render(); }, 'tt-plan-button tt-plan-today'));
    refs.periodBox = element('section', { class: 'tt-plan-panel tt-plan-calendar-panel' }, periods,
      element('div', { class: 'tt-plan-range-caption' }, refs.rangeTitle, refs.rangeSubtitle), refs.rangeControls);
    refs.overview = element('div', { class: 'tt-plan-overview' });
    refs.periodBox.append(refs.overview);

    refs.summary = element('details', { class: 'tt-plan-summary', 'aria-label': 'Tổng hợp công việc đang xem' });
    refs.quickInput = element('input', { type: 'text', class: 'tt-plan-input', placeholder: 'Thêm công việc cần làm…', maxlength: '240', 'aria-label': 'Tên công việc thêm nhanh', required: '' });
    const quickForm = element('form', { class: 'tt-plan-quick-form', on: { submit: event => { event.preventDefault(); quickAdd(); } } }, refs.quickInput);
    const quickSubmit = button('', null, 'tt-plan-icon-button tt-plan-primary', 'plus');
    quickSubmit.type = 'submit';
    quickSubmit.setAttribute('aria-label', 'Lưu công việc thêm nhanh');
    quickForm.append(quickSubmit);
    refs.quickHint = element('span', { class: 'tt-plan-muted' });
    const quickDetails = button('Thêm chi tiết', () => openTask(null, refs.quickInput.value), 'tt-plan-text-button');
    const quick = element('section', { class: 'tt-plan-panel tt-plan-quick' }, quickForm,
      element('div', { class: 'tt-plan-quick-foot' }, refs.quickHint, quickDetails));

    refs.views = {};
    const views = element('div', { class: 'tt-plan-view-pills', role: 'group', 'aria-label': 'Loại danh sách' });
    [['scheduled', 'Theo lịch'], ['inbox', 'Chưa xếp lịch'], ['all', 'Tất cả']].forEach(([name, label]) => {
      const b = button(label, () => { state.view = name; render(); }, 'tt-plan-pill');
      b.dataset.planView = name;
      refs.views[name] = b;
      views.append(b);
    });
    refs.search = element('input', { type: 'search', class: 'tt-plan-input', placeholder: 'Tìm công việc, ghi chú…', 'aria-label': 'Tìm công việc', on: { input: event => { state.search = event.target.value; renderLists(); } } });
    const searchBox = element('div', { class: 'tt-plan-search' }, icon('search'), refs.search);
    refs.status = select([['all', 'Mọi trạng thái'], ['open', 'Chưa hoàn thành'], ['doing', 'Đang làm'], ['done', 'Đã hoàn thành'], ['overdue', 'Quá hạn']], 'Lọc trạng thái công việc', event => { state.status = event.target.value; renderLists(); });
    refs.category = select([['', 'Mọi danh mục']], 'Lọc danh mục công việc', event => { state.category = event.target.value; renderLists(); });
    refs.sort = select([['priority', 'Ưu tiên cao trước'], ['date', 'Theo ngày thực hiện'], ['due', 'Theo hạn hoàn thành'], ['name', 'Theo tên A → Z'], ['created', 'Mới tạo trước']], 'Sắp xếp công việc', event => { state.sort = event.target.value; renderLists(); });
    refs.filterCount = element('span', { class: 'tt-plan-filter-count', hidden: true });
    refs.clearFilters = button('Bỏ bộ lọc', () => {
      state.status = 'all'; state.category = ''; state.search = ''; state.sort = 'priority';
      refs.search.value = ''; refs.status.value = 'all'; refs.category.value = ''; refs.sort.value = 'priority';
      renderLists();
    }, 'tt-plan-text-button');
    refs.filterDetails = element('details', { class: 'tt-plan-filter-details' },
      element('summary', {}, element('span', {}, 'Lọc & sắp xếp'), refs.filterCount),
      element('div', { class: 'tt-plan-filter-row' }, refs.status, refs.category), refs.sort, refs.clearFilters);
    const filters = element('section', { class: 'tt-plan-filters' }, views, searchBox, refs.filterDetails);
    refs.feedback = element('div', { class: 'tt-plan-feedback', role: 'status', 'aria-live': 'polite', hidden: true });
    refs.list = element('div', { class: 'tt-plan-list' });
    shell.append(heading, refs.periodBox, quick, refs.summary, filters, refs.feedback, refs.list);
    host.replaceChildren(shell);
    createDialog();
  }

  function render() {
    if (!host || !bridge || !refs.shell) return;
    Object.entries(refs.periodButtons).forEach(([mode, node]) => {
      const selected = mode === state.mode && state.view === 'scheduled';
      node.classList.toggle('is-active', selected);
      node.setAttribute('aria-pressed', String(selected));
    });
    const plans = activeTasks();
    const inboxCount = plans.filter(task => !core.effectiveDate(task) && task.status !== 'done').length;
    refs.views.inbox.querySelector('span').textContent = 'Chưa xếp lịch' + (inboxCount ? ' · ' + inboxCount : '');
    Object.entries(refs.views).forEach(([view, node]) => {
      node.classList.toggle('is-active', view === state.view);
      node.setAttribute('aria-pressed', String(view === state.view));
    });
    refs.rangeControls.hidden = state.view !== 'scheduled';
    refs.overview.hidden = state.view !== 'scheduled';
    refs.anchor.type = state.mode === 'month' ? 'month' : state.mode === 'year' ? 'number' : 'date';
    refs.anchor.setAttribute('aria-label', state.mode === 'week' ? 'Chọn ngày trong tuần cần xem' : state.mode === 'month' ? 'Chọn tháng cần xem' : state.mode === 'year' ? 'Chọn năm cần xem' : 'Chọn ngày cần xem');
    if (state.mode === 'year') { refs.anchor.min = '1900'; refs.anchor.max = '9998'; refs.anchor.value = state.anchorDate.slice(0, 4); }
    else { refs.anchor.removeAttribute('min'); refs.anchor.removeAttribute('max'); refs.anchor.value = state.mode === 'month' ? state.anchorDate.slice(0, 7) : state.anchorDate; }
    let caption = '', subtitle = '';
    if (state.view === 'inbox') { caption = 'Chưa xếp lịch'; subtitle = 'Ý tưởng và việc sẽ sắp xếp sau'; }
    else if (state.view === 'all') { caption = 'Tất cả công việc'; subtitle = 'Toàn bộ lịch và các việc chưa xếp lịch'; }
    else {
      const range = core.periodRange(state.mode, state.anchorDate);
      const last = localDate(range.end); last.setDate(last.getDate() - 1);
      if (state.mode === 'day') { caption = dateName(state.anchorDate); subtitle = state.anchorDate === today() ? 'Hôm nay' : state.anchorDate.slice(0, 4); }
      else if (state.mode === 'week') { caption = 'Tuần ' + shortDate(range.start) + ' – ' + shortDate(core.localDateKey(last)); subtitle = 'Thứ Hai đến Chủ Nhật'; }
      else if (state.mode === 'month') { caption = 'Tháng ' + Number(state.anchorDate.slice(5, 7)) + ' / ' + state.anchorDate.slice(0, 4); subtitle = 'Từng bước cho cả tháng'; }
      else { caption = 'Năm ' + state.anchorDate.slice(0, 4); subtitle = '12 tháng, một kế hoạch chung'; }
    }
    refs.rangeTitle.textContent = caption;
    refs.rangeSubtitle.textContent = subtitle;
    refs.quickHint.textContent = state.view === 'inbox' ? 'Lưu vào danh sách chưa xếp lịch' : 'Thêm vào ngày ' + shortDate(state.anchorDate, true);
    const names = new Set([...Object.keys(bridge.getDB().categories || {}), ...plans.map(task => task.category).filter(Boolean)]);
    const currentCategory = state.category;
    refs.category.replaceChildren(element('option', { value: '' }, 'Mọi danh mục'));
    [...names].sort((a, b) => a.localeCompare(b, 'vi')).forEach(name => refs.category.append(element('option', { value: name }, name)));
    if (currentCategory && !names.has(currentCategory)) state.category = '';
    refs.category.value = state.category;
    renderOverview(plans);
    renderLists();
  }

  function renderOverview(plans) {
    refs.overview.replaceChildren();
    if (state.view !== 'scheduled') return;
    if (state.mode === 'week') {
      const range = core.periodRange('week', state.anchorDate);
      const strip = element('div', { class: 'tt-plan-week-strip', 'aria-label': 'Các ngày trong tuần' });
      for (let i = 0; i < 7; i++) {
        const date = localDate(range.start); date.setDate(date.getDate() + i);
        const key = core.localDateKey(date);
        const count = plans.filter(task => core.effectiveDate(task) === key && task.status !== 'done').length;
        const b = button('', () => { state.anchorDate = key; state.mode = 'day'; render(); }, 'tt-plan-day-chip' + (key === today() ? ' is-today' : ''));
        b.setAttribute('aria-label', dateName(key) + ': ' + count + ' việc chưa hoàn thành');
        b.append(element('span', {}, i === 6 ? 'CN' : 'T' + (i + 2)), element('strong', {}, date.getDate()), element('small', {}, count ? count + ' việc' : '—'));
        strip.append(b);
      }
      refs.overview.append(strip);
    } else if (state.mode === 'year') {
      const year = state.anchorDate.slice(0, 4);
      const grid = element('div', { class: 'tt-plan-year-grid', 'aria-label': 'Kế hoạch 12 tháng' });
      for (let month = 1; month <= 12; month++) {
        const prefix = year + '-' + String(month).padStart(2, '0');
        const tasks = plans.filter(task => (core.effectiveDate(task) || '').startsWith(prefix));
        const complete = tasks.filter(task => task.status === 'done').length;
        const b = button('', () => { state.anchorDate = prefix + '-01'; state.mode = 'month'; render(); }, 'tt-plan-month-chip' + (prefix === today().slice(0, 7) ? ' is-today' : ''));
        b.append(element('strong', {}, 'Tháng ' + month), element('span', {}, tasks.length ? complete + '/' + tasks.length + ' xong' : 'Chưa có việc'));
        const bar = element('span', { class: 'tt-plan-month-progress' }, element('i'));
        bar.firstElementChild.style.width = (tasks.length ? Math.round(complete * 100 / tasks.length) : 0) + '%';
        b.append(bar); grid.append(b);
      }
      refs.overview.append(grid);
    }
  }

  function getVisible() {
    return core.filterTasks(allTasks(), { mode: state.view === 'scheduled' ? state.mode : state.view, anchorDate: state.anchorDate, status: state.status, category: state.category, search: state.search, sort: state.sort, includeOverdue: state.view === 'scheduled', includeUnscheduled: false });
  }
  function renderLists() {
    if (!refs.list) return;
    const tasks = getVisible();
    const sum = core.summarize(tasks, bridge.getDB().logs || []);
    refs.summary.replaceChildren();
    const summaryToggle = element('summary', { class: 'tt-plan-summary-toggle' },
      element('span', {}, sum.done + '/' + sum.total + ' việc hoàn thành'),
      element('strong', {}, sum.actualMinutes ? metricMinutes(sum.actualMinutes) + ' đã ghi' : 'Tổng quan'));
    const progressHeading = element('div', { class: 'tt-plan-progress-heading' }, element('strong', {}, sum.done + '/' + sum.total + ' việc hoàn thành'), element('span', {}, sum.completionPercent + '%'));
    const progress = element('div', { class: 'tt-plan-progress', role: 'progressbar', 'aria-label': 'Tỷ lệ hoàn thành công việc đang xem', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(sum.completionPercent) }, element('i'));
    progress.firstElementChild.style.width = sum.completionPercent + '%';
    refs.summary.append(summaryToggle, progressHeading, progress,
      element('div', { class: 'tt-plan-metrics' },
        element('div', {}, element('span', {}, 'Dự kiến'), element('strong', {}, metricMinutes(sum.plannedMinutes))),
        element('div', {}, element('span', {}, 'Đã ghi nhận'), element('strong', {}, metricMinutes(sum.actualMinutes))),
        element('div', {}, element('span', {}, 'Quá hạn'), element('strong', { class: sum.overdue ? 'tt-plan-danger-text' : '' }, sum.overdue))),
      element('p', { class: 'tt-plan-summary-caption' }, 'Tổng hợp các công việc đang xem' + (state.view === 'scheduled' ? ', gồm việc quá hạn được hiển thị.' : '.')));
    const activeFilters = Number(state.status !== 'all') + Number(!!state.category) + Number(!!state.search) + Number(state.sort !== 'priority');
    refs.filterCount.textContent = activeFilters ? activeFilters + ' lựa chọn' : '';
    refs.filterCount.hidden = !activeFilters;
    refs.clearFilters.hidden = !activeFilters;
    refs.list.replaceChildren();
    if (!tasks.length) {
      const empty = element('div', { class: 'tt-plan-empty' }, icon('list'), element('h3', {}, state.search || state.category || state.status !== 'all' ? 'Chưa tìm thấy công việc' : 'Dành chỗ cho điều quan trọng'),
        element('p', {}, state.search || state.category || state.status !== 'all' ? 'Thử đổi bộ lọc hoặc từ khóa để xem các công việc khác.' : 'Thêm việc đầu tiên, chia thành vài bước nhỏ và đánh dấu khi hoàn thành.'),
        button('Thêm công việc', () => openTask(), 'tt-plan-button tt-plan-primary', 'plus'));
      refs.list.append(empty);
      return;
    }
    const open = tasks.filter(task => task.status !== 'done');
    const overdue = open.filter(task => core.isOverdue(task, today()));
    const remaining = open.filter(task => !core.isOverdue(task, today()));
    if (overdue.length) {
      const section = group('Quá hạn · ' + overdue.length, 'tt-plan-group tt-plan-overdue');
      section.append(element('p', { class: 'tt-plan-group-note' }, 'Các việc chưa hoàn thành vẫn được giữ để bạn sắp xếp lại.'));
      overdue.forEach(task => section.append(taskCard(task)));
      refs.list.append(section);
    }
    appendGrouped(remaining);
    const completed = tasks.filter(task => task.status === 'done');
    if (completed.length) {
      const key = ['done', state.mode, state.anchorDate, state.view].join(':');
      const details = element('details', { class: 'tt-plan-completed', on: { toggle: event => { if (event.target.open) state.expanded.add(key); else state.expanded.delete(key); } } });
      details.open = state.expanded.has(key) || state.status === 'done';
      details.append(element('summary', {}, 'Đã hoàn thành · ' + completed.length));
      completed.forEach(task => details.append(taskCard(task)));
      refs.list.append(details);
    }
  }
  function group(title, className = 'tt-plan-group') { return element('section', { class: className }, element('h3', { class: 'tt-plan-group-title' }, title)); }
  function appendGrouped(tasks) {
    const groups = new Map();
    tasks.forEach(task => {
      const date = core.effectiveDate(task);
      const key = !date ? '' : state.mode === 'year' && state.view === 'scheduled' ? date.slice(0, 7) : date;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(task);
    });
    [...groups.keys()].sort((a, b) => !a ? 1 : !b ? -1 : a.localeCompare(b)).forEach(key => {
      const title = !key ? 'Chưa xếp lịch' : key.length === 7 ? 'Tháng ' + Number(key.slice(5, 7)) + ' / ' + key.slice(0, 4) : dateName(key);
      const section = group(title + ' · ' + groups.get(key).length);
      groups.get(key).forEach(task => section.append(taskCard(task)));
      refs.list.append(section);
    });
  }

  function taskCard(task) {
    const card = element('article', { class: 'tt-plan-card' + (task.status === 'done' ? ' is-done' : ''), 'data-plan-id': task.id });
    const toggle = element('input', { type: 'checkbox', class: 'tt-plan-checkbox', checked: task.status === 'done', 'aria-label': 'Hoàn thành: ' + task.title, on: { change: event => safely(() => {
      const done = event.target.checked;
      const result = core.completeTask(allTasks(), task.id, done);
      const newCount = result.filter(item => item.generatedFrom === task.id && !item.deletedAt).length;
      commit(result, done ? (task.repeat !== 'none' && newCount ? 'Đã hoàn thành. Lần tiếp theo đã có trong kế hoạch.' : 'Đã đánh dấu hoàn thành.') : 'Đã mở lại công việc.');
      focusListItem(task.id);
    }) } });
    const title = button(task.title, () => openTask(task.id), 'tt-plan-card-title');
    const line = element('div', { class: 'tt-plan-card-main' }, toggle,
      element('div', { class: 'tt-plan-card-content' }, title,
        task.category ? element('p', { class: 'tt-plan-category' }, task.category + (task.subCategory ? ' · ' + task.subCategory : '')) : null),
      iconButton('Sửa ' + task.title, () => openTask(task.id), 'edit'));
    card.append(line);
    const badges = element('div', { class: 'tt-plan-badges' });
    badges.append(element('span', { class: 'tt-plan-badge tt-plan-priority-' + task.priority }, icon('flag'), PRIORITIES[task.priority] || 'Vừa'));
    if (task.status === 'doing') badges.append(element('span', { class: 'tt-plan-badge tt-plan-doing' }, 'Đang làm'));
    if (task.plannedTime) badges.append(element('span', { class: 'tt-plan-badge' }, icon('clock'), task.plannedTime));
    if (task.dueDate) badges.append(element('span', { class: 'tt-plan-badge' + (core.isOverdue(task, today()) ? ' tt-plan-late' : '') }, 'Hạn ' + shortDate(task.dueDate)));
    if (task.repeat !== 'none') badges.append(element('span', { class: 'tt-plan-badge' }, icon('repeat'), REPEATS[task.repeat]));
    card.append(badges);
    if (task.notes) card.append(element('p', { class: 'tt-plan-card-notes' }, task.notes));
    if (task.steps.length) {
      const key = 'steps:' + task.id;
      const steps = element('details', { class: 'tt-plan-card-steps', on: { toggle: event => { if (event.target.open) state.expanded.add(key); else state.expanded.delete(key); } } });
      steps.open = state.expanded.has(key);
      steps.append(element('summary', {}, task.steps.filter(step => step.done).length + '/' + task.steps.length + ' bước hoàn thành'));
      task.steps.forEach(step => {
        const check = element('input', { type: 'checkbox', class: 'tt-plan-step-check', checked: step.done, 'data-plan-step-id': step.id, on: { change: event => safely(() => {
          const live = allTasks().find(item => item.id === task.id && !item.deletedAt);
          if (!live) return;
          const updated = core.updateTask(live, { steps: live.steps.map(item => item.id === step.id ? { ...item, done: event.target.checked } : item) });
          state.expanded.add(key);
          commit(allTasks().map(item => item.id === task.id ? updated : item));
          focusListItem(task.id, step.id);
        }) } });
        steps.append(element('label', { class: 'tt-plan-step-label' + (step.done ? ' is-done' : '') }, check, element('span', {}, step.text)));
      });
      card.append(steps);
    }
    const actual = core.taskActualMinutes(task.id, bridge.getDB().logs || []);
    card.append(element('div', { class: 'tt-plan-card-footer' },
      element('div', { class: 'tt-plan-time-comparison' }, element('span', {}, 'Dự kiến ', element('strong', {}, minutes(task.estimateMinutes))), element('span', {}, 'Thực tế ', element('strong', {}, minutes(actual)))),
      button('Ghi thời gian', () => { closeDialog(); bridge.recordTime(task); }, 'tt-plan-record-button', 'clock')));
    return card;
  }

  function defaultCategory() {
    const names = Object.keys(bridge.getDB().categories || {});
    return names.includes('Làm việc') ? 'Làm việc' : names[0] || '';
  }
  function quickAdd() {
    safely(() => {
      const title = refs.quickInput.value.trim();
      if (!title) return refs.quickInput.focus();
      const task = core.createTask({ title, plannedDate: state.view === 'inbox' ? '' : state.anchorDate, category: defaultCategory(), priority: 'normal', status: 'todo', repeat: 'none', steps: [] });
      commit([...allTasks(), task], 'Đã thêm công việc.');
      refs.quickInput.value = '';
      refs.quickInput.focus();
    });
  }

  function createDialog() {
    if (dialog && document.body.contains(dialog)) return;
    dialog = element('dialog', { class: 'tt-plan-dialog', 'aria-labelledby': 'ttPlanDialogTitle', on: {
      cancel: () => { editor = null; },
      close: () => {
        editor = null;
        if (priorFocus && priorFocus.isConnected) priorFocus.focus({ preventScroll: true });
        else if (priorFocusTaskId) focusListItem(priorFocusTaskId);
      },
      click: event => {
        if (event.target !== dialog) return;
        const box = dialog.getBoundingClientRect();
        if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) closeDialog();
      }
    } });
    document.body.append(dialog);
  }
  function closeDialog() { if (dialog && dialog.open) dialog.close(); }
  function field(label, control, hint) {
    const id = control.id || 'ttPlanField' + Math.random().toString(36).slice(2);
    control.id = id;
    return element('div', { class: 'tt-plan-field' }, element('label', { for: id }, label), control, hint ? element('small', {}, hint) : null);
  }
  function openTask(id, initialTitle = '') {
    if (!bridge || !core) return;
    createDialog();
    const task = id ? allTasks().find(item => item.id === id && !item.deletedAt) : null;
    if (id && !task) return announce('Công việc này không còn trong danh sách.', true);
    const source = task || { title: initialTitle || '', notes: '', category: defaultCategory(), subCategory: '', plannedDate: state.view === 'inbox' ? '' : state.anchorDate, plannedTime: '', dueDate: '', priority: 'normal', status: 'todo', estimateMinutes: 0, steps: [], repeat: 'none' };
    priorFocus = document.activeElement;
    const priorCard = priorFocus && priorFocus.closest('[data-plan-id]');
    priorFocusTaskId = priorCard ? priorCard.dataset.planId : '';
    editor = { id: task ? task.id : null, steps: source.steps.map(step => ({ ...step })), fields: {} };
    const fields = editor.fields;
    const head = element('header', { class: 'tt-plan-dialog-head' }, element('div', {}, element('p', { class: 'tt-plan-eyebrow' }, task ? 'CHI TIẾT CÔNG VIỆC' : 'MỘT BƯỚC CHO KẾ HOẠCH'), element('h2', { id: 'ttPlanDialogTitle' }, task ? 'Chỉnh sửa công việc' : 'Thêm công việc')), iconButton('Đóng cửa sổ công việc', closeDialog, 'close'));
    const form = element('form', { class: 'tt-plan-editor-form', on: { submit: event => { event.preventDefault(); saveEditor(); } } });
    const body = element('div', { class: 'tt-plan-dialog-body' });
    fields.title = element('input', { type: 'text', class: 'tt-plan-input tt-plan-title-input', value: source.title, required: '', maxlength: '240', placeholder: 'VD: Kiểm tra chất lượng khu A', autocomplete: 'off' });
    fields.notes = element('textarea', { class: 'tt-plan-input', rows: '3', maxlength: '10000', placeholder: 'Kết quả cần đạt, tài liệu hoặc lưu ý…' }); fields.notes.value = source.notes;
    fields.plannedDate = element('input', { type: 'date', class: 'tt-plan-input', value: source.plannedDate });
    fields.plannedTime = element('input', { type: 'time', class: 'tt-plan-input', value: source.plannedTime });
    fields.dueDate = element('input', { type: 'date', class: 'tt-plan-input', value: source.dueDate });
    fields.priority = select(Object.entries(PRIORITIES), 'Mức ưu tiên', () => {}); fields.priority.value = source.priority;
    fields.status = select(Object.entries(STATUSES), 'Trạng thái', () => {}); fields.status.value = source.status;
    fields.estimateMinutes = element('input', { type: 'number', class: 'tt-plan-input', min: '0', max: '525600', step: '1', value: source.estimateMinutes || '', placeholder: 'VD: 45', inputmode: 'numeric' });
    fields.category = select([['', 'Chưa phân loại'], ...Object.keys(bridge.getDB().categories || {}).map(name => [name, name])], 'Danh mục', () => refreshEditorSubCategories());
    if (source.category && ![...fields.category.options].some(option => option.value === source.category)) fields.category.append(element('option', { value: source.category }, source.category));
    fields.category.value = source.category;
    fields.subCategory = select([['', 'Chưa chọn việc cụ thể']], 'Công việc cụ thể', () => {});
    fields.repeat = select(Object.entries(REPEATS), 'Lặp lại công việc', () => updateRepeatHint()); fields.repeat.value = source.repeat;
    fields.repeatHint = element('p', { class: 'tt-plan-repeat-help' });
    fields.error = element('div', { class: 'tt-plan-editor-error', role: 'alert', hidden: true });
    fields.stepsList = element('div', { class: 'tt-plan-editor-steps' });
    const addStep = button('Thêm bước', () => { if (!editor) return; editor.steps.push({ id: newStepId(), text: '', done: false }); renderEditorSteps(); const inputs = fields.stepsList.querySelectorAll('input[type="text"]'); inputs[inputs.length - 1].focus(); }, 'tt-plan-text-button', 'plus');
    fields.addStep = addStep;
    body.append(field('Tên công việc *', fields.title), field('Ghi chú', fields.notes),
      element('div', { class: 'tt-plan-form-grid' }, field('Ngày thực hiện', fields.plannedDate, 'Có thể để trống để xếp lịch sau.'), field('Giờ dự kiến', fields.plannedTime)),
      element('div', { class: 'tt-plan-form-grid' }, field('Hạn hoàn thành', fields.dueDate), field('Ưu tiên', fields.priority)),
      element('div', { class: 'tt-plan-form-grid' }, field('Danh mục', fields.category), field('Công việc cụ thể', fields.subCategory)),
      element('div', { class: 'tt-plan-form-grid' }, field('Dự kiến (phút)', fields.estimateMinutes), field('Trạng thái', fields.status)),
      field('Lặp lại', fields.repeat), fields.repeatHint,
      element('section', { class: 'tt-plan-step-editor-section' }, element('div', { class: 'tt-plan-step-editor-heading' }, element('h3', {}, 'Các bước cần làm'), addStep), fields.stepsList),
      fields.error);
    const footer = element('footer', { class: 'tt-plan-dialog-footer' });
    if (task) footer.append(iconButton('Xóa công việc', () => deleteFromEditor(), 'trash', 'tt-plan-icon-button tt-plan-delete-button'));
    footer.append(button('Hủy', closeDialog, 'tt-plan-button tt-plan-cancel'));
    const saveButton = button('Lưu công việc', null, 'tt-plan-button tt-plan-primary tt-plan-save'); saveButton.type = 'submit'; footer.append(saveButton);
    form.append(body, footer);
    dialog.replaceChildren(head, form);
    refreshEditorSubCategories(source.subCategory);
    renderEditorSteps(); updateRepeatHint();
    if (!dialog.open) dialog.showModal();
    requestAnimationFrame(() => fields.title.focus({ preventScroll: true }));
  }
  function refreshEditorSubCategories(selected = '') {
    if (!editor) return;
    const fields = editor.fields;
    const names = (bridge.getDB().categories || {})[fields.category.value] || [];
    fields.subCategory.replaceChildren(element('option', { value: '' }, 'Chưa chọn việc cụ thể'));
    names.forEach(name => fields.subCategory.append(element('option', { value: name }, name)));
    if (selected && !names.includes(selected)) fields.subCategory.append(element('option', { value: selected }, selected));
    fields.subCategory.value = selected;
  }
  function updateRepeatHint() {
    if (!editor) return;
    const fields = editor.fields;
    const repeated = fields.repeat.value !== 'none';
    fields.repeatHint.hidden = !repeated;
    fields.repeatHint.textContent = 'Khi đánh dấu hoàn thành, phần mềm tạo lần tiếp theo sau ngày hoàn thành theo lịch lặp. Các lần đã xong vẫn được giữ lại. Cần chọn ngày thực hiện hoặc hạn hoàn thành.';
  }
  function renderEditorSteps() {
    if (!editor) return;
    const list = editor.fields.stepsList;
    list.replaceChildren();
    if (!editor.steps.length) { list.append(element('p', { class: 'tt-plan-muted' }, 'Chia công việc thành các bước nhỏ để dễ theo dõi.')); return; }
    editor.steps.forEach((step, index) => {
      const check = element('input', { type: 'checkbox', class: 'tt-plan-step-check', checked: step.done, 'aria-label': 'Hoàn thành bước ' + (index + 1), on: { change: event => { if (editor) editor.steps[index].done = event.target.checked; } } });
      const text = element('input', { type: 'text', class: 'tt-plan-input', value: step.text, maxlength: '500', placeholder: 'Nội dung bước ' + (index + 1), 'aria-label': 'Nội dung bước ' + (index + 1), on: { input: event => { if (editor) editor.steps[index].text = event.target.value; } } });
      list.append(element('div', { class: 'tt-plan-editor-step' }, check, text,
        iconButton('Bỏ bước ' + (index + 1), () => {
          if (!editor) return;
          editor.steps.splice(index, 1);
          renderEditorSteps();
          const remaining = list.querySelectorAll('input[type="text"]');
          const target = remaining[Math.min(index, remaining.length - 1)] || editor.fields.addStep;
          if (target) target.focus();
        }, 'close')));
    });
  }
  function saveEditor() {
    if (!editor) return;
    const currentEditor = editor;
    const fields = currentEditor.fields;
    fields.error.hidden = true;
    try {
      const input = {};
      ['title', 'notes', 'category', 'subCategory', 'plannedDate', 'plannedTime', 'dueDate', 'priority', 'status', 'repeat'].forEach(key => { input[key] = fields[key].value; });
      input.estimateMinutes = Number(fields.estimateMinutes.value) || 0;
      input.steps = currentEditor.steps.filter(step => step.text.trim()).map(step => ({ ...step, text: step.text.trim() }));
      if (!input.title.trim()) throw new Error('Bạn hãy nhập tên công việc.');
      if (input.plannedTime && !input.plannedDate) throw new Error('Hãy chọn ngày thực hiện khi có giờ dự kiến.');
      const intendedStatus = input.status;
      const plans = allTasks();
      const existing = currentEditor.id ? plans.find(task => task.id === currentEditor.id && !task.deletedAt) : null;
      if (currentEditor.id && !existing) throw new Error('Công việc đã bị xóa. Hãy đóng cửa sổ và tạo việc mới nếu cần.');
      input.status = existing ? existing.status : 'todo';
      const saved = existing ? core.updateTask(existing, input) : core.createTask(input);
      let next = existing ? plans.map(task => task.id === saved.id ? saved : task) : [...plans, saved];
      if (intendedStatus === 'done' && saved.status !== 'done') next = core.completeTask(next, saved.id, true);
      else if (intendedStatus !== 'done' && saved.status === 'done') next = core.completeTask(next, saved.id, false);
      next = next.map(task => task.id === saved.id && task.status !== intendedStatus ? core.updateTask(task, { status: intendedStatus }) : task);
      commit(next, existing ? 'Đã lưu thay đổi.' : 'Đã thêm công việc.');
      if (!existing) refs.quickInput.value = '';
      closeDialog();
    } catch (error) {
      fields.error.textContent = error.message || 'Chưa lưu được công việc. Vui lòng thử lại.';
      fields.error.hidden = false;
      fields.error.scrollIntoView({ block: 'nearest' });
    }
  }
  function deleteFromEditor() {
    if (!editor || !editor.id) return;
    const id = editor.id;
    if (!root.confirm('Xóa công việc này khỏi kế hoạch? Nhật ký thời gian đã ghi vẫn được giữ lại.')) return;
    try { commit(core.deleteTask(allTasks(), id), 'Đã xóa công việc khỏi kế hoạch.'); closeDialog(); }
    catch (error) { editor.fields.error.textContent = error.message; editor.fields.error.hidden = false; }
  }

  root.TimeTrackPlanner = { init, render, openTask, closeDialog };
})(window);
