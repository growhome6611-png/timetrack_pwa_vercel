const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'service-worker.js'), 'utf8');
const ORIGIN = 'https://timetrack.example';
const CURRENT = 'timetrack-drive-v10-appearance';

function harness({ network, keys = [CURRENT], stored = {} } = {}) {
  const listeners = {};
  const records = { fetched: [], put: [], deleted: [], claimed: false, skipped: false };
  const normalize = key => new URL(typeof key === 'string' ? key : key.url, ORIGIN).href;
  const entries = new Map(Object.entries(stored).map(([key, response]) => [normalize(key), response]));
  const cache = {
    async match(key) { return entries.get(normalize(key))?.clone(); },
    async put(key, response) {
      records.put.push(normalize(key));
      entries.set(normalize(key), response.clone());
    },
  };
  let activeNetwork = network || (async () => new Response('<html>TimeTrack</html>', {
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  }));
  vm.runInNewContext(source, {
    URL, Response, Set,
    self: {
      location: { origin: ORIGIN },
      addEventListener(type, listener) { listeners[type] = listener; },
      async skipWaiting() { records.skipped = true; },
      clients: { async claim() { records.claimed = true; } },
    },
    caches: {
      async open(name) { assert.equal(name, CURRENT); return cache; },
      async keys() { return keys; },
      async delete(key) { records.deleted.push(key); return true; },
    },
    async fetch(request, options) {
      records.fetched.push({ url: normalize(request), options });
      return activeNetwork(request, options);
    },
  });
  return {
    records,
    network(fn) { activeNetwork = fn; },
    async fetch(url, { method = 'GET', destination = 'document' } = {}) {
      let promise;
      listeners.fetch({
        request: { url: new URL(url, ORIGIN).href, method, destination },
        respondWith(result) { assert.equal(promise, undefined); promise = result; },
      });
      return { intercepted: !!promise, response: promise ? await promise : undefined };
    },
    async lifecycle(type) {
      let completion;
      listeners[type]({ waitUntil(promise) { completion = promise; } });
      await completion;
    },
  };
}

test('all login, callback, session and Drive APIs bypass the worker, including legacy .js URLs', async () => {
  const h = harness({ network: async () => { throw new Error('API must use browser network directly'); } });
  for (const url of [
    '/api', '/api/google-login', '/api/google-login?switch=1',
    '/api/google-login.js', '/api/google-callback?code=test&state=test',
    '/api/google-callback.js?error=access_denied', '/api/google-session', '/api/drive-data',
  ]) {
    assert.equal((await h.fetch(url)).intercepted, false, url);
  }
  assert.equal((await h.fetch('/api/google-logout', { method: 'POST' })).intercepted, false);
  assert.equal((await h.fetch('/api/drive-data', { method: 'PUT' })).intercepted, false);
  assert.equal(h.records.fetched.length, 0);
  assert.equal(h.records.put.length, 0);
});

test('OAuth result pages and any app query page are never cached or replaced with offline HTML', async () => {
  const h = harness();
  for (const url of [
    '/?drive_auth=1', '/?drive_auth_error=invalid_request',
    '/index.html?code=code-value&state=state-value', '/?access_token=secret', '/?error=access_denied',
  ]) {
    assert.equal((await h.fetch(url)).intercepted, false, url);
  }
  assert.equal(h.records.fetched.length, 0);
  assert.equal(h.records.put.length, 0);
});

test('Google endpoints and unrelated resources bypass the worker', async () => {
  const h = harness();
  for (const url of [
    'https://accounts.google.com/o/oauth2/v2/auth?state=test',
    'https://oauth2.googleapis.com/token',
    'https://www.googleapis.com/drive/v3/files',
    'https://unrelated.example/script.js', '/private-data.json', '/service-worker.js',
  ]) {
    assert.equal((await h.fetch(url, { destination: 'script' })).intercepted, false, url);
  }
});

test('clean app shell stays fresh online and can be opened offline at both original entry URLs', async () => {
  const h = harness();
  const online = await h.fetch('/');
  assert.equal(online.intercepted, true);
  assert.match(await online.response.text(), /TimeTrack/);
  assert.deepEqual(h.records.put, [ORIGIN + '/index.html']);
  assert.equal(h.records.fetched[0].options.cache, 'no-store');
  h.network(async () => { throw new Error('Offline'); });
  for (const url of ['/', '/index.html']) {
    const offline = await h.fetch(url);
    assert.equal(offline.response.status, 200);
    assert.match(await offline.response.text(), /TimeTrack/);
  }
});

test('redirects, failed responses, private responses and JSON cannot replace the cached app shell', async () => {
  const redirect = new Response('<html>Google consent</html>', { headers: { 'Content-Type': 'text/html' } });
  Object.defineProperty(redirect, 'redirected', { value: true });
  const candidates = [
    redirect,
    new Response('Server error', { status: 500, headers: { 'Content-Type': 'text/html' } }),
    new Response('Private', { headers: { 'Content-Type': 'text/html', 'Cache-Control': 'private' } }),
    new Response('No store', { headers: { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' } }),
    new Response('{}', { headers: { 'Content-Type': 'application/json' } }),
  ];
  for (const response of candidates) {
    const h = harness({ network: async () => response });
    await h.fetch('/');
    assert.equal(h.records.put.length, 0);
  }
});

test('known app icons can be reused offline while arbitrary files are not cached', async () => {
  const h = harness({ network: async () => new Response('png', { headers: { 'Content-Type': 'image/png' } }) });
  await h.fetch('/icon-192.png', { destination: 'image' });
  h.network(async () => { throw new Error('Offline'); });
  const cached = await h.fetch('/icon-192.png', { destination: 'image' });
  assert.equal(await cached.response.text(), 'png');
  assert.equal(h.records.fetched.length, 1);
  assert.equal((await h.fetch('/not-an-app-icon.png', { destination: 'image' })).intercepted, false);
});

test('known public CDN assets can be cached, including opaque bodies, but CDN navigations bypass caching', async () => {
  const url = 'https://cdn.jsdelivr.net/npm/chart.js';
  const h = harness({ network: async () => new Response('chart code') });
  await h.fetch(url, { destination: 'script' });
  assert.deepEqual(h.records.put, [url]);
  assert.equal(h.records.fetched[0].options.mode, 'cors');
  assert.equal(h.records.fetched[0].options.credentials, 'omit');
  assert.equal((await h.fetch(url, { destination: 'document' })).intercepted, false);

  const opaque = { ok: false, type: 'opaque', redirected: false, headers: new Headers(), clone() { return this; } };
  const opaqueHarness = harness({ network: async () => opaque });
  const result = await opaqueHarness.fetch(url, { destination: 'script' });
  assert.equal(result.response, opaque);
  assert.deepEqual(opaqueHarness.records.put, [url]);
});

test('a CDN without CORS still loads with no credentials and remains available offline', async () => {
  const opaque = { ok: false, type: 'opaque', redirected: false, headers: new Headers(), clone() { return this; } };
  const h = harness({ network: async (request, options) => {
    if (options?.mode === 'cors') throw new Error('CDN does not allow CORS');
    return opaque;
  } });
  const result = await h.fetch('https://cdn.tailwindcss.com', { destination: 'script' });
  assert.equal(result.response, opaque);
  assert.equal(h.records.fetched.length, 2);
  assert.equal(h.records.fetched[1].options.credentials, 'omit');
  assert.deepEqual(h.records.put, ['https://cdn.tailwindcss.com/']);
  h.network(async () => { throw new Error('Offline'); });
  const cached = await h.fetch('https://cdn.tailwindcss.com', { destination: 'script' });
  assert.equal(cached.response, opaque);
  assert.equal(h.records.fetched.length, 2);
  assert.equal((await h.fetch('https://accounts.google.com/o/oauth2/v2/auth', { destination: 'script' })).intercepted, false);
});

test('activation deletes only old TimeTrack caches and keeps unrelated applications intact', async () => {
  const h = harness({ keys: [CURRENT, 'timetrack-drive-v6-analytics', 'timetrack-drive-v5-auto-duration', 'other-app-cache'] });
  await h.lifecycle('activate');
  assert.deepEqual(h.records.deleted, ['timetrack-drive-v6-analytics', 'timetrack-drive-v5-auto-duration']);
  assert.equal(h.records.claimed, true);
});

test('installation precaches clean core assets without storing a redirected HTML response', async () => {
  const h = harness({ network: async request => {
    const response = new Response('<html>TimeTrack</html>', { headers: { 'Content-Type': 'text/html' } });
    if (request === '/index.html') Object.defineProperty(response, 'redirected', { value: true });
    return response;
  } });
  await h.lifecycle('install');
  assert.equal(h.records.skipped, true);
  assert.equal(h.records.put.includes(ORIGIN + '/'), true);
  assert.equal(h.records.put.includes(ORIGIN + '/index.html'), false);
  assert.equal(h.records.fetched.length, 10);
  for (const path of ['/planner-core.js', '/planner-ui.js', '/planner.css', '/appearance.js', '/appearance.css']) {
    assert.equal(h.records.put.includes(ORIGIN + path), true, `${path} must be available offline`);
  }
});

test('an uncached offline app request returns an explicit 503 rather than an invalid response', async () => {
  const h = harness({ network: async () => { throw new Error('Offline'); } });
  const { response } = await h.fetch('/');
  assert.equal(response.status, 503);
  assert.match(await response.text(), /ngoại tuyến/);
});
