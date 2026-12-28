'use strict';

// Exercise the shipped inline sync/import code, with synthetic storage/network.
// Run with: node --test tests/planner-sync.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const core = require('../planner-core.js');

const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const inlineScripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(match => match[1]);
const mainScript = inlineScripts.find(source => source.includes('function normalizeTimeTrackDB('));
const syncScript = inlineScripts.find(source => source.includes('function queueDriveSync('));
assert.ok(mainScript && syncScript, 'Expected the actual inline application functions');
const normalizeSource = mainScript.slice(mainScript.indexOf('function normalizeTimeTrackDB('), mainScript.indexOf('let currentTabId'));
const importSource = mainScript.slice(mainScript.indexOf('function importData(event)'), mainScript.indexOf('window.onload = initApp'));

const ACCOUNT = 'first@example.test';
const SECOND_ACCOUNT = 'second@example.test';
const T0 = '2026-12-21T08:00:00.000Z';
const T1 = '2026-12-22T08:00:00.000Z';
const T2 = '2026-12-23T08:00:00.000Z';
const T3 = '2026-12-23T08:01:00.000Z';
const clone = value => JSON.parse(JSON.stringify(value));
const plan = (id, overrides = {}, now = T0) => core.createTask({ id, title: id, plannedDate: '2026-12-23', ...overrides }, now);
const data = (plans = [], logs = []) => ({ categories: { 'Làm việc': ['Hồ sơ'] }, logs, plans });
const payload = (db, updatedAt = T0, email = ACCOUNT) => ({ app: 'timetrack', version: 2, email, updatedAt, data: db });

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function harness(initial = data(), options = {}) {
  let now = options.now || T2;
  let transport = async () => { throw new Error('No synthetic response configured'); };
  let nextTimer = 0;
  const storage = new Map();
  const nodes = new Map();
  const timers = new Map();
  const requests = [], alerts = [], redirects = [];
  let uiUpdates = 0;
  const localStorage = {
    getItem: key => storage.has(key) ? storage.get(key) : null,
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: key => storage.delete(key),
  };
  const node = id => {
    if (!nodes.has(id)) {
      const classes = new Set();
      nodes.set(id, { innerText: '', className: '', classList: {
        add: value => classes.add(value), remove: value => classes.delete(value),
        contains: value => classes.has(value),
        toggle: (value, force) => force ? classes.add(value) : classes.delete(value),
      } });
    }
    return nodes.get(id);
  };
  const context = vm.createContext({
    PlannerCore: core,
    __initialDB: clone(initial),
    localStorage,
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [now])); }
      static now() { return Date.parse(now); }
    },
    navigator: { onLine: options.online !== false },
    document: { getElementById: node },
    window: { addEventListener() {}, location: { assign: value => redirects.push(value) } },
    alert: value => alerts.push(value),
    console: { error() {} },
    setTimeout: fn => { const id = ++nextTimer; timers.set(id, fn); return id; },
    clearTimeout: id => timers.delete(id),
    updateAllUI: () => { uiUpdates += 1; },
    FileReader: class {
      readAsText(file) { this.onload({ target: { result: file.contents } }); }
    },
    fetch: async (url, settings = {}) => {
      const request = { url, method: settings.method || 'GET', body: settings.body ? JSON.parse(settings.body) : undefined };
      requests.push(request);
      const result = await transport(request);
      const status = result.status || 200;
      return { status, ok: status >= 200 && status < 300, text: async () => result.body == null ? '' : JSON.stringify(result.body) };
    },
  });
  vm.runInContext(`let db = __initialDB;\n${normalizeSource}\n${importSource}\n${syncScript}\n
    globalThis.syncTestAPI = {
      getDB: () => db,
      setDB: value => { db = value; },
      setAccount: (email, connected = true) => { activeDriveEmail = email; serverDriveConnected = connected; },
      saveData, normalizeTimeTrackDB, importData, queueDriveSync, pushCloudData, pullCloudData, syncNow,
      signOutGoogleDrive, driveDataKey, driveUpdatedKey
    };`, context, { filename: 'index.html:inline-sync' });
  const api = context.syncTestAPI;
  api.setAccount(options.email || ACCOUNT, options.connected !== false);
  storage.set('timetrack_db_v2', JSON.stringify(initial));
  storage.set(api.driveDataKey(), JSON.stringify(initial));
  storage.set(api.driveUpdatedKey(), options.updatedAt || T0);
  return {
    api, requests, alerts, redirects, storage, timers,
    get db() { return clone(api.getDB()); },
    get state() { return node('driveSyncText').innerText; },
    get uiUpdates() { return uiUpdates; },
    use: handler => { transport = handler; },
    setNow: value => { now = value; },
    saved: key => JSON.parse(storage.get(key || 'timetrack_db_v2')),
    import: value => api.importData({ target: { files: [{ contents: typeof value === 'string' ? value : JSON.stringify(value) }] } }),
  };
}

test('newer legacy Drive payload updates logs without deleting local plans', async () => {
  const localPlan = plan('local-only');
  const local = data([localPlan], [{ id: 'old-log' }]);
  const legacy = { categories: { 'Làm việc': ['Họp'] }, logs: [{ id: 'new-log' }] };
  const h = harness(local);
  h.use(async request => ({ body: request.method === 'GET' ? payload(legacy, T1) : { ok: true } }));
  assert.equal(await h.api.syncNow(false), true);
  assert.deepEqual(h.db.logs, legacy.logs);
  assert.deepEqual(h.db.plans, [localPlan]);
  const upload = h.requests.find(request => request.method === 'PUT').body;
  assert.deepEqual(upload.data.plans, [localPlan]);
  assert.deepEqual(upload.data.logs, legacy.logs);
  assert.deepEqual(h.saved().plans, [localPlan]);
  assert.equal(h.state, 'Đã đồng bộ');
});

test('Drive pull merges newer plan edits, independent additions and deletion tombstones', async () => {
  const original = plan('edited'), deleted = plan('deleted');
  const localOnly = plan('local'), remoteOnly = plan('remote');
  const updated = core.updateTask(original, { title: 'Sửa trên máy khác' }, T1);
  const [tombstone] = core.deleteTask([deleted], deleted.id, T1);
  const h = harness(data([original, deleted, localOnly]));
  h.use(async request => ({ body: request.method === 'GET' ? payload(data([updated, tombstone, remoteOnly]), T1) : { ok: true } }));
  assert.equal(await h.api.pullCloudData(false), true);
  assert.equal(h.db.plans.length, 4);
  assert.equal(h.db.plans.find(item => item.id === 'edited').title, updated.title);
  assert.ok(h.db.plans.find(item => item.id === 'deleted').deletedAt);
  assert.deepEqual(new Set(core.filterTasks(h.db.plans, { mode: 'all' }).map(item => item.id)), new Set(['edited', 'local', 'remote']));
  assert.deepEqual(h.requests.find(request => request.method === 'PUT').body.data.plans, h.db.plans);
});

test('queued writes capture changes saved while an earlier upload is pending', async () => {
  const first = plan('first');
  const h = harness(data([first]));
  let remote = payload(data([first]));
  const uploadStarted = deferred(), releaseUpload = deferred();
  const uploads = [];
  h.use(async request => {
    if (request.method === 'GET') return { body: clone(remote) };
    uploads.push(request.body);
    if (uploads.length === 1) { uploadStarted.resolve(); await releaseUpload.promise; }
    remote = clone(request.body);
    return { body: { ok: true } };
  });
  const firstSync = h.api.pushCloudData(false);
  await uploadStarted.promise;
  h.setNow(T3);
  const second = plan('added-during-upload', {}, T3);
  h.api.setDB({ ...h.db, plans: [...h.db.plans, second] });
  h.api.saveData();
  const secondSync = h.api.pushCloudData(false);
  await Promise.resolve();
  assert.equal(h.requests.filter(request => request.method === 'GET').length, 1, 'Second sync waits for the first upload');
  assert.equal(uploads[0].data.plans.length, 1, 'In-flight snapshot cannot be changed by later edits');
  releaseUpload.resolve();
  assert.equal(await firstSync, true);
  assert.equal(await secondSync, true);
  assert.equal(uploads.length, 2);
  assert.deepEqual(new Set(uploads[1].data.plans.map(item => item.id)), new Set(['first', 'added-during-upload']));
  assert.deepEqual(h.db.plans, uploads[1].data.plans);
  assert.deepEqual(h.saved().plans, uploads[1].data.plans);
});

test('edits saved during a pending download are merged from current local state', async () => {
  const h = harness(data([plan('first')]));
  const getStarted = deferred(), download = deferred();
  h.use(async request => {
    if (request.method === 'GET') { getStarted.resolve(); return { body: await download.promise }; }
    return { body: { ok: true } };
  });
  const sync = h.api.syncNow(false);
  await getStarted.promise;
  h.api.setDB(data([plan('first'), plan('saved-during-download', {}, T2)]));
  h.api.saveData();
  download.resolve(payload(data([plan('remote')]), T1));
  assert.equal(await sync, true);
  assert.deepEqual(new Set(h.db.plans.map(item => item.id)), new Set(['first', 'remote', 'saved-during-download']));
});

test('switching account during a download prevents the old response from changing the new account', async () => {
  const h = harness(data([plan('account-one')]));
  const started = deferred(), download = deferred();
  h.use(async () => { started.resolve(); return { body: await download.promise }; });
  const sync = h.api.syncNow(false);
  await started.promise;
  const secondDB = data([plan('account-two')]);
  h.api.setAccount(SECOND_ACCOUNT);
  h.api.setDB(secondDB);
  h.api.saveData();
  download.resolve(payload(data([plan('remote-one')]), T1));
  assert.equal(await sync, false);
  assert.deepEqual(h.db.plans, secondDB.plans);
  assert.deepEqual(h.saved(h.api.driveDataKey(SECOND_ACCOUNT)).plans, secondDB.plans);
  assert.equal(h.requests.filter(request => request.method === 'PUT').length, 0);
  assert.equal(h.storage.has('timetrack_last_sync'), false);
});

test('disconnect cancels a pending download and any operation queued for that account', async () => {
  const local = data([plan('kept-offline')]);
  const h = harness(local);
  const started = deferred(), download = deferred();
  h.use(async request => {
    if (request.url === '/api/google-logout') return { status: 204 };
    started.resolve();
    return { body: await download.promise };
  });
  const first = h.api.syncNow(false);
  await started.promise;
  const queued = h.api.pushCloudData(false);
  await h.api.signOutGoogleDrive();
  download.resolve(payload(data([plan('remote')]), T1));
  assert.equal(await first, false);
  assert.equal(await queued, false);
  assert.equal(h.requests.filter(request => request.url === '/api/drive-data').length, 1);
  assert.deepEqual(h.db, local);
  assert.equal(h.state, 'Cục bộ');
});

test('an upload finishing after account switch cannot mark the new account synchronized', async () => {
  const h = harness(data([plan('first')]));
  const started = deferred(), upload = deferred();
  h.use(async request => {
    if (request.method === 'GET') return { body: null };
    started.resolve();
    await upload.promise;
    return { body: { ok: true } };
  });
  const sync = h.api.pushCloudData(false);
  await started.promise;
  const nextDB = data([plan('second')]);
  h.api.setAccount(SECOND_ACCOUNT);
  h.api.setDB(nextDB);
  h.api.saveData();
  upload.resolve();
  assert.equal(await sync, false);
  assert.deepEqual(h.db.plans, nextDB.plans);
  assert.equal(h.storage.has('timetrack_last_sync'), false);
  assert.equal(h.state, 'Chờ đồng bộ…');
});

test('foreign-account payloads and network failures leave local plans usable and queue retryable', async () => {
  const local = data([plan('local')]);
  const h = harness(local);
  h.use(async () => ({ body: payload(data([plan('foreign')]), T1, SECOND_ACCOUNT) }));
  assert.equal(await h.api.syncNow(true), false);
  assert.deepEqual(h.db, local);
  assert.match(h.alerts[0], /tài khoản khác/);
  h.use(async () => { throw new Error('Synthetic offline failure'); });
  assert.equal(await h.api.syncNow(false), false);
  assert.deepEqual(h.db, local);
  const edited = core.updateTask(h.db.plans[0], { title: 'Sửa cục bộ sau lỗi' }, T2);
  h.api.setDB(data([edited]));
  h.api.saveData();
  assert.equal(h.saved().plans[0].title, edited.title);
  h.use(async request => ({ body: request.method === 'GET' ? payload(local, T0) : { ok: true } }));
  assert.equal(await h.api.syncNow(false), true);
  assert.equal(h.db.plans[0].title, edited.title);
});

test('failed upload keeps merged plans in local storage and can be retried', async () => {
  const h = harness(data([plan('local')]));
  const remote = payload(data([plan('remote')]), T1);
  h.use(async request => ({ status: request.method === 'PUT' ? 503 : 200, body: request.method === 'GET' ? remote : { error: 'Synthetic upload failure' } }));
  assert.equal(await h.api.syncNow(false), false);
  assert.deepEqual(new Set(h.saved().plans.map(item => item.id)), new Set(['local', 'remote']));
  assert.equal(h.state, 'Lỗi Drive');
  h.use(async request => ({ body: request.method === 'GET' ? remote : { ok: true } }));
  assert.equal(await h.api.syncNow(false), true);
  assert.equal(h.requests.filter(request => request.method === 'PUT').length, 2);
});

test('offline sync avoids requests while backup import preserves plans omitted by legacy backups', async () => {
  const existing = plan('existing');
  const h = harness(data([existing]), { online: false });
  assert.equal(await h.api.syncNow(false), false);
  assert.equal(h.requests.length, 0);
  assert.equal(h.state, 'Ngoại tuyến');
  h.import({ categories: { 'Làm việc': ['Mới'] }, logs: [{ id: 'restored-log' }] });
  assert.deepEqual(h.db.plans, [existing]);
  assert.deepEqual(h.db.logs, [{ id: 'restored-log' }]);
  assert.deepEqual(h.saved().plans, [existing]);
  const before = h.db;
  h.import({ categories: [], logs: 'invalid', plans: [] });
  assert.deepEqual(h.db, before);
  assert.match(h.alerts.at(-1), /không hợp lệ/);
  h.import('{invalid json');
  assert.deepEqual(h.db, before);
});
