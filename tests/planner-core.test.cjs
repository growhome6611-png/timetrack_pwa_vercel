const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const core = require('../planner-core.js');

const T0 = '2026-12-01T12:00:00.000Z';
const T1 = '2026-12-02T12:00:00.000Z';
function task(input = {}, now = T0) {
  return core.createTask({ title: 'Kiểm tra hiện trường', plannedDate: '2026-12-23', ...input }, now);
}

test('calendar ranges use Monday weeks and exclusive day/month/year boundaries', () => {
  assert.deepEqual(core.periodRange('day', '2026-12-23'), { start: '2026-12-23', end: '2026-12-24' });
  assert.deepEqual(core.periodRange('week', '2026-12-27'), { start: '2026-12-21', end: '2026-12-28' });
  assert.deepEqual(core.periodRange('week', '2027-01-01'), { start: '2026-12-28', end: '2027-01-04' });
  assert.deepEqual(core.periodRange('month', '2028-02-29'), { start: '2028-02-01', end: '2028-03-01' });
  assert.deepEqual(core.periodRange('year', '2026-12-23'), { start: '2026-01-01', end: '2027-01-01' });
  assert.equal(core.shiftPeriod('month', '2026-01-31', 1), '2026-02-28');
  assert.equal(core.shiftPeriod('year', '2028-02-29', 1), '2029-02-28');
  assert.equal(core.shiftPeriod('week', '2027-01-01', -1), '2026-12-25');
});

test('civil dates survive Vietnam and daylight-saving time zones without UTC date drift', () => {
  const modulePath = path.resolve(__dirname, '../planner-core.js');
  const script = `const c=require(${JSON.stringify(modulePath)}); process.stdout.write(JSON.stringify({date:c.localDateKey('2026-12-22T18:30:00Z'),week:c.periodRange('week','2026-03-08'),next:c.addDays('2026-03-08',1)}))`;
  const vi = JSON.parse(execFileSync(process.execPath, ['-e', script], { env: { ...process.env, TZ: 'Asia/Ho_Chi_Minh' } }).toString());
  const us = JSON.parse(execFileSync(process.execPath, ['-e', script], { env: { ...process.env, TZ: 'America/New_York' } }).toString());
  assert.equal(vi.date, '2026-12-23');
  assert.equal(us.date, '2026-12-22');
  assert.deepEqual(vi.week, { start: '2026-03-02', end: '2026-03-09' });
  assert.deepEqual(us.week, vi.week);
  assert.equal(vi.next, '2026-03-09');
  assert.equal(us.next, vi.next);
  assert.equal(core.localDateKey('2026-02-30'), '');
  assert.equal(core.validDate('2026-02-29'), false);
});

test('legacy data normalization tolerates malformed records and keeps additional fields', () => {
  const input = [null, 4, 'wrong', [], { id: 'a', title: ' Họp ', steps: ['Chuẩn bị', null, { title: 'Báo cáo', done: true }], estimateMinutes: -20, plannedDate: '2026-02-30', custom: { project: 'A' } }];
  const normalized = core.normalizePlans(input);
  assert.equal(normalized.length, 1);
  assert.equal(normalized[0].title, 'Họp');
  assert.equal(normalized[0].plannedDate, '');
  assert.equal(normalized[0].estimateMinutes, 0);
  assert.deepEqual(normalized[0].steps.map(s => [s.text, s.done]), [['Chuẩn bị', false], ['Báo cáo', true]]);
  assert.deepEqual(normalized[0].custom, { project: 'A' });
  assert.equal(input[4].title, ' Họp ');
  assert.deepEqual(core.normalizePlans(undefined), []);
});

test('imports without IDs retain independent tasks and stable identities when merged or reordered', () => {
  const meeting = { title: 'Họp công trường', plannedDate: '2026-12-23' };
  const bid = { title: 'Lập hồ sơ thầu', plannedDate: '2026-12-24' };
  const merged = core.mergePlans([meeting], [bid]);
  assert.equal(merged.length, 2);
  assert.deepEqual(new Set(merged.map(t => t.title)), new Set([meeting.title, bid.title]));
  assert.deepEqual(core.mergePlans(merged, [bid, meeting]), merged);
  assert.deepEqual(core.mergePlans([meeting], [bid]), core.mergePlans([bid], [meeting]));
  const forward = core.normalizePlans([meeting, bid]);
  const backward = core.normalizePlans([bid, meeting]);
  assert.equal(forward[0].id, backward[1].id);
  assert.equal(forward[1].id, backward[0].id);
  const duplicates = core.normalizePlans([meeting, { ...meeting }]);
  assert.equal(duplicates.length, 2);
  assert.notEqual(duplicates[0].id, duplicates[1].id);
  assert.deepEqual(core.normalizePlans(duplicates), duplicates);
  assert.equal(meeting.id, undefined);
});

test('creating and editing validate title, dates, duration and a scheduled recurring task', () => {
  assert.throws(() => core.createTask({ title: '' }, T0), /tên công việc/);
  assert.throws(() => core.createTask({ title: 'A', plannedDate: '2026-02-30' }, T0), /Ngày/);
  assert.throws(() => core.createTask({ title: 'A', plannedTime: '25:00' }, T0), /Giờ/);
  assert.throws(() => core.createTask({ title: 'A', estimateMinutes: -1 }, T0), /Thời lượng/);
  assert.throws(() => core.createTask({ title: 'A', repeat: 'weekly' }, T0), /chọn ngày/);
  const original = task({ repeat: 'weekly' });
  assert.throws(() => core.updateTask(original, { plannedDate: '', dueDate: '' }, T1), /chọn ngày/);
  const edited = core.updateTask(original, { title: 'Đã sửa', notes: 'Chi tiết', plannedDate: '2026-12-24' }, T1);
  assert.equal(edited.id, original.id);
  assert.equal(edited.createdAt, original.createdAt);
  assert.equal(edited.repeatAnchorDate, '2026-12-24');
  assert.equal(original.title, 'Kiểm tra hiện trường');
  assert.ok(edited.updatedAt > original.updatedAt);
});

test('same source list supports date periods, undated inbox and overdue inclusion', () => {
  const plans = [
    task({ id: 'today', title: 'A', plannedDate: '2026-12-23' }),
    task({ id: 'past', title: 'B', plannedDate: '2026-12-20' }),
    task({ id: 'finished', title: 'C', plannedDate: '2026-12-20', status: 'done' }),
    task({ id: 'later', title: 'D', plannedDate: '2026-12-28' }),
    task({ id: 'inbox', title: 'E', plannedDate: '' }),
    task({ id: 'due', title: 'F', plannedDate: '', dueDate: '2026-12-23' }),
  ];
  const options = { mode: 'day', anchorDate: '2026-12-23', today: '2026-12-23' };
  assert.deepEqual(core.filterTasks(plans, options).map(t => t.id), ['today', 'due']);
  assert.deepEqual(core.filterTasks(plans, { ...options, includeOverdue: true }).map(t => t.id), ['past', 'today', 'due']);
  assert.equal(core.filterTasks(plans, { ...options, mode: 'week' }).length, 2);
  assert.equal(core.filterTasks(plans, { ...options, mode: 'month' }).length, 5);
  assert.equal(core.filterTasks(plans, { ...options, mode: 'year' }).length, 5);
  assert.deepEqual(core.filterTasks(plans, { mode: 'inbox' }).map(t => t.id), ['inbox']);
  assert.equal(core.filterTasks(plans, { ...options, anchorDate: '2027-01-01', includeOverdue: true }).length, 0);
  assert.equal(core.filterTasks(plans, { ...options, includeUnscheduled: true }).length, 3);
});

test('priority, Vietnamese text search, status and category filters can be combined', () => {
  const plans = [
    task({ id: 'normal', title: 'Đọc hồ sơ', priority: 'normal', category: 'Làm việc', status: 'doing' }),
    task({ id: 'high', title: 'Kiểm tra điện', priority: 'high', category: 'Làm việc' }),
    task({ id: 'low', title: 'Gửi báo cáo', priority: 'low', category: 'Học tập', notes: 'Đọc sách' }),
  ];
  assert.deepEqual(core.filterTasks(plans, { mode: 'all', sort: 'priority' }).map(t => t.id), ['high', 'normal', 'low']);
  assert.deepEqual(core.filterTasks(plans, { mode: 'all', search: 'doc', category: 'Làm việc', status: 'doing' }).map(t => t.id), ['normal']);
  assert.equal(core.isOverdue(task({ plannedDate: '2026-12-20', dueDate: '2026-12-30' }), '2026-12-23'), false);
});

test('month-end recurrence preserves original day through short months', () => {
  const first = task({ id: 'month', plannedDate: '2027-01-31', dueDate: '2027-02-02', repeat: 'monthly', steps: [{ id: 's', text: 'Check', done: true }] });
  const afterJan = core.completeTask([first], first.id, true, '2027-01-31T12:00:00Z');
  const feb = afterJan.find(t => t.generatedFrom === first.id);
  assert.equal(feb.plannedDate, '2027-02-28');
  assert.equal(feb.dueDate, '2027-03-02');
  assert.equal(feb.repeatAnchorDate, '2027-01-31');
  assert.equal(feb.status, 'todo');
  assert.equal(feb.steps[0].done, false);
  assert.equal(afterJan[0].status, 'done');
  const afterFeb = core.completeTask(afterJan, feb.id, true, '2027-02-28T12:00:00Z');
  assert.equal(afterFeb.find(t => t.generatedFrom === feb.id).plannedDate, '2027-03-31');
  assert.equal(first.status, 'todo');
  assert.equal(first.steps[0].done, true);
});

test('annual leap-day recurrence restores February 29 in the next leap year', () => {
  const first = task({ id: 'leap', plannedDate: '2028-02-29', repeat: 'yearly' });
  let plans = [first], current = first;
  for (let year = 2028; year < 2032; year++) {
    const date = current.plannedDate;
    plans = core.completeTask(plans, current.id, true, date + 'T12:00:00Z');
    current = plans.find(t => t.generatedFrom === current.id);
    assert.equal(current.plannedDate, `${year + 1}-02-${year + 1 === 2032 ? '29' : '28'}`);
  }
});

test('overdue repeats skip missed dates, weekdays skip weekends and future completion remains after schedule', () => {
  const weekly = task({ id: 'weekly', plannedDate: '2026-12-07', repeat: 'weekly' });
  const after = core.completeTask([weekly], weekly.id, true, '2026-12-23T12:00:00Z');
  assert.equal(after.length, 2);
  assert.equal(after[1].plannedDate, '2026-12-28');
  const weekday = task({ id: 'weekday', plannedDate: '2026-12-25', repeat: 'weekdays' });
  assert.equal(core.completeTask([weekday], weekday.id, true, '2026-12-25T12:00:00Z')[1].plannedDate, '2026-12-28');
  const future = task({ id: 'future', plannedDate: '2027-01-01', repeat: 'daily' });
  assert.equal(core.completeTask([future], future.id, true, '2026-12-23T12:00:00Z')[1].plannedDate, '2027-01-02');
});

test('repeat completion remains idempotent after reopening and after deleting the generated successor', () => {
  const first = task({ id: 'repeat', plannedDate: '2026-12-23', repeat: 'daily' });
  const completed = core.completeTask([first], first.id, true, '2026-12-23T12:00:00Z');
  assert.equal(core.completeTask(completed, first.id, true, '2026-12-24T12:00:00Z').length, 2);
  const reopened = core.completeTask(completed, first.id, false, '2026-12-24T12:00:00Z');
  const recompleted = core.completeTask(reopened, first.id, true, '2026-12-25T12:00:00Z');
  assert.equal(recompleted.length, 2);
  assert.equal(recompleted[1].plannedDate, '2026-12-24');
  const deleted = core.deleteTask(reopened, reopened[1].id, '2026-12-24T13:00:00Z');
  const completedAgain = core.completeTask(deleted, first.id, true, '2026-12-25T12:00:00Z');
  assert.equal(completedAgain.length, 2);
  assert.ok(completedAgain[1].deletedAt);
});

test('simultaneous devices completing one occurrence generate the same successor identity', () => {
  const first = task({ id: 'shared', plannedDate: '2026-12-23', repeat: 'daily' });
  const a = core.completeTask([first], first.id, true, '2026-12-23T12:00:00Z');
  const b = core.completeTask([first], first.id, true, '2026-12-24T12:00:00Z');
  assert.equal(a[1].id, b[1].id);
  const merged = core.mergePlans(a, b);
  assert.equal(merged.length, 2);
  assert.equal(merged.find(t => t.generatedFrom === first.id).plannedDate, '2026-12-25');
});

test('merge preserves tasks absent from old payloads and propagates tombstones without resurrection', () => {
  const a = task({ id: 'a' }), b = task({ id: 'b' });
  const edited = core.updateTask(a, { title: 'Phiên bản mới' }, T1);
  const tombstones = core.deleteTask([b], 'b', T1);
  const merged = core.mergePlans([a, b], [edited, ...tombstones]);
  assert.equal(merged.find(t => t.id === 'a').title, 'Phiên bản mới');
  assert.ok(merged.find(t => t.id === 'b').deletedAt);
  assert.equal(core.filterTasks(merged, { mode: 'all' }).length, 1);
  assert.equal(core.mergePlans(merged, undefined).length, 2);
  assert.deepEqual(core.mergePlans([a, b], [edited, ...tombstones]), core.mergePlans([edited, ...tombstones], [a, b]));
  assert.throws(() => core.updateTask(tombstones[0], { title: 'Return' }, T1), /đã bị xóa/);
});

test('actual minutes count only linked valid logs; completing tasks never fabricates logged time', () => {
  const a = task({ id: 'a', estimateMinutes: 60, steps: [{ text: 'One', done: true }, { text: 'Two' }] });
  const b = task({ id: 'b', estimateMinutes: 30, status: 'doing' });
  const logs = [
    { planId: 'a', startTime: '2026-12-23T08:00', endTime: '2026-12-23T08:45' },
    { taskId: 'a', startTime: '2026-12-23T09:00', endTime: '2026-12-23T09:15' },
    { planId: 'a', startTime: '2026-12-23T10:00', endTime: '2026-12-23T09:00' },
    { planId: 'a', startTime: 'invalid', endTime: 'invalid' },
    { planId: 'unrelated', startTime: '2026-12-23T08:00', endTime: '2026-12-23T10:00' },
  ];
  assert.equal(core.taskActualMinutes('a', logs), 60);
  assert.equal(core.taskActualMinutes('b', logs), 0);
  const plans = core.completeTask([a, b], 'a', true, T1);
  const result = core.summarize(plans, logs, '2026-12-23');
  assert.equal(result.total, 2);
  assert.equal(result.done, 1);
  assert.equal(result.doing, 1);
  assert.equal(result.open, 1);
  assert.equal(result.plannedMinutes, 90);
  assert.equal(result.actualMinutes, 60);
  assert.equal(result.completedSteps, 1);
  assert.equal(result.totalSteps, 2);
  assert.equal(result.completionPercent, 50);
  assert.equal(logs.length, 5);
});
