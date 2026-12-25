'use strict';

// Run with: node --test tests/auth.test.cjs
// All credentials and Google responses below are synthetic. No network is used.
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const login = require('../api/google-login');
const callback = require('../api/google-callback');
const logout = require('../api/google-logout');
const session = require('../api/google-session');
const driveData = require('../api/drive-data');
const { refreshAccessToken } = require('../api/_helpers');

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const EXPECTED_SCOPES = ['openid', 'email', 'profile', DRIVE_SCOPE].sort();
const envKeys = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI'];
const originalEnv = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
const originalFetch = global.fetch;
let networkCalls;

function request({ method = 'GET', query = {}, cookies = {}, body } = {}) {
  return {
    method,
    query,
    body,
    headers: {
      cookie: Object.entries(cookies).map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join('; '),
    },
  };
}

function response() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    ended: false,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; return this; },
    getHeader(name) { return this.headers[name.toLowerCase()]; },
    writeHead(code, headers = {}) {
      this.statusCode = code;
      for (const [name, value] of Object.entries(headers)) this.setHeader(name, value);
      return this;
    },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; this.ended = true; return this; },
    send(body) { this.body = body; this.ended = true; return this; },
    end() { this.ended = true; return this; },
  };
}

function setCookies(res) {
  const value = res.getHeader('Set-Cookie') || [];
  return Array.isArray(value) ? value : [value];
}

function cookieByName(res, name) {
  return setCookies(res).find(item => item.startsWith(`${name}=`));
}

function cookieValue(res, name) {
  const cookie = cookieByName(res, name);
  return cookie ? decodeURIComponent(cookie.split(';', 1)[0].slice(name.length + 1)) : undefined;
}

function assertExpired(res, name) {
  assert.equal(cookieValue(res, name), '', `${name} must be cleared`);
  assert.match(cookieByName(res, name), /(?:^|; )Max-Age=0(?:;|$)/);
}

function assertNoStore(res) {
  assert.match(res.getHeader('Cache-Control') || '', /(?:^|[,\s])no-store(?:[,\s]|$)/);
}

function mockGoogleResponses(responses) {
  global.fetch = async (url, options = {}) => {
    networkCalls.push({ url: String(url), options });
    const next = responses.shift();
    assert.ok(next, 'Unexpected Google request');
    if (next.url) assert.equal(String(url), next.url);
    const status = next.status || 200;
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => next.body,
      text: async () => typeof next.body === 'string' ? next.body : JSON.stringify(next.body),
    };
  };
}

function authorizeRequest(overrides = {}) {
  return request({
    query: { code: 'fake-auth-code', state: 'fake-login-state', ...overrides.query },
    cookies: { g_oauth_state: 'fake-login-state', ...overrides.cookies },
  });
}

function tokenResponse(overrides = {}) {
  return {
    url: 'https://oauth2.googleapis.com/token',
    body: {
      access_token: 'fresh-access-token',
      refresh_token: 'fresh-refresh-token',
      expires_in: 3600,
      scope: `openid email profile ${DRIVE_SCOPE}`,
      ...overrides,
    },
  };
}

function userInfoResponse() {
  return {
    url: 'https://openidconnect.googleapis.com/v1/userinfo',
    body: { email: 'new-account@example.test', email_verified: true },
  };
}

beforeEach(() => {
  process.env.GOOGLE_CLIENT_ID = 'fake-test-client.apps.googleusercontent.com';
  process.env.GOOGLE_CLIENT_SECRET = 'fake-test-client-secret';
  process.env.GOOGLE_REDIRECT_URI = 'https://timetrack.example.test/api/google-callback';
  networkCalls = [];
  global.fetch = async (...args) => {
    networkCalls.push(args);
    throw new Error('Network is disabled in auth regression tests');
  };
});

afterEach(() => {
  global.fetch = originalFetch;
  for (const key of envKeys) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
});

test('normal sign-in requests only TimeTrack scopes and does not merge historical grants', async () => {
  const res = response();
  await login(request(), res);
  assert.equal(res.statusCode, 302);
  assertNoStore(res);
  const url = new URL(res.getHeader('Location'));
  assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.deepEqual(url.searchParams.get('scope').split(/\s+/).sort(), EXPECTED_SCOPES);
  assert.equal(url.searchParams.get('include_granted_scopes'), 'false');
  assert.equal(url.searchParams.get('access_type'), 'offline');
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('redirect_uri'), process.env.GOOGLE_REDIRECT_URI);
  assert.equal(url.searchParams.get('client_id'), process.env.GOOGLE_CLIENT_ID);
  assert.equal(url.searchParams.get('prompt'), 'consent select_account');
  assert.ok(!url.searchParams.has('client_secret'));
  assert.ok(!url.toString().includes('youtube'));
  assert.ok(!url.toString().includes(process.env.GOOGLE_CLIENT_SECRET));
  assert.ok(url.searchParams.get('state').length >= 32);
  assert.equal(cookieValue(res, 'g_oauth_state'), url.searchParams.get('state'));
  for (const flag of ['HttpOnly', 'Secure', 'SameSite=Lax']) {
    assert.ok(cookieByName(res, 'g_oauth_state').includes(flag));
  }
  assert.equal(networkCalls.length, 0);
});

test('query parameters cannot inject YouTube scope or re-enable grant merging', async () => {
  const res = response();
  await login(request({ query: {
    scope: 'https://www.googleapis.com/auth/youtube.readonly',
    include_granted_scopes: 'true',
    redirect_uri: 'https://untrusted.example.test/callback',
  } }), res);
  const url = new URL(res.getHeader('Location'));
  assert.deepEqual(url.searchParams.get('scope').split(/\s+/).sort(), EXPECTED_SCOPES);
  assert.equal(url.searchParams.get('include_granted_scopes'), 'false');
  assert.equal(url.searchParams.get('redirect_uri'), process.env.GOOGLE_REDIRECT_URI);
  assert.equal(networkCalls.length, 0);
});

test('account switching clears only local session cookies without revoking Google grants', async () => {
  const res = response();
  await login(request({ query: { switch: '1' }, cookies: {
    g_access: 'previous-access', g_refresh: 'previous-refresh', g_email: 'previous@example.test',
  } }), res);
  assert.equal(res.statusCode, 302);
  assertNoStore(res);
  for (const name of ['g_access', 'g_refresh', 'g_email']) assertExpired(res, name);
  const url = new URL(res.getHeader('Location'));
  assert.deepEqual(url.searchParams.get('scope').split(/\s+/).sort(), EXPECTED_SCOPES);
  assert.equal(url.searchParams.get('include_granted_scopes'), 'false');
  assert.equal(cookieValue(res, 'g_oauth_state'), url.searchParams.get('state'));
  assert.equal(networkCalls.length, 0, 'Switching must not revoke a shared project grant');
});

test('each sign-in generates a new state rather than reusing a cached redirect', async () => {
  const first = response();
  const second = response();
  await login(request(), first);
  await login(request(), second);
  assert.notEqual(cookieValue(first, 'g_oauth_state'), cookieValue(second, 'g_oauth_state'));
  assertNoStore(first);
  assertNoStore(second);
});

test('missing server credentials fails locally without redirecting to Google', async () => {
  delete process.env.GOOGLE_CLIENT_SECRET;
  const res = response();
  await login(request(), res);
  assert.equal(res.statusCode, 500);
  assert.match(res.body.error, /GOOGLE_CLIENT_SECRET/);
  assert.equal(res.getHeader('Location'), undefined);
  assert.equal(networkCalls.length, 0);
  assertNoStore(res);
});

test('callback rejects invalid OAuth state before contacting Google', async () => {
  const res = response();
  await callback(authorizeRequest({ query: { state: 'different-state' } }), res);
  assert.equal(res.statusCode, 302);
  assert.match(res.getHeader('Location'), /^\/\?drive_auth_error=/);
  assert.match(decodeURIComponent(res.getHeader('Location')), /state/);
  assert.equal(networkCalls.length, 0);
  assert.equal(cookieValue(res, 'g_access'), undefined);
  assertNoStore(res);
});

test('successful callback establishes fresh access and refresh cookies for chosen account', async () => {
  mockGoogleResponses([tokenResponse(), userInfoResponse()]);
  const res = response();
  await callback(authorizeRequest({ cookies: { g_refresh: 'previous-account-refresh' } }), res);
  assert.equal(res.getHeader('Location'), '/?drive_auth=1');
  assert.equal(cookieValue(res, 'g_access'), 'fresh-access-token');
  assert.equal(cookieValue(res, 'g_refresh'), 'fresh-refresh-token');
  assert.equal(cookieValue(res, 'g_email'), 'new-account@example.test');
  assertExpired(res, 'g_oauth_state');
  for (const name of ['g_access', 'g_refresh', 'g_email']) {
    for (const flag of ['HttpOnly', 'Secure', 'SameSite=Lax']) {
      assert.ok(cookieByName(res, name).includes(flag));
    }
  }
  assert.equal(networkCalls.length, 2);
  const exchange = networkCalls[0].options;
  assert.equal(exchange.method, 'POST');
  assert.equal(exchange.body.get('grant_type'), 'authorization_code');
  assert.equal(exchange.body.get('code'), 'fake-auth-code');
  assert.equal(exchange.body.get('redirect_uri'), process.env.GOOGLE_REDIRECT_URI);
  assert.equal(networkCalls[1].options.headers.Authorization, 'Bearer fresh-access-token');
  assertNoStore(res);
});

test('callback explicitly clears previous refresh token if Google returns no new refresh token', async () => {
  mockGoogleResponses([tokenResponse({ refresh_token: undefined }), userInfoResponse()]);
  const res = response();
  await callback(authorizeRequest({ cookies: {
    g_email: 'previous-account@example.test',
    g_refresh: 'must-not-reuse-previous-account-refresh',
  } }), res);
  assert.equal(res.getHeader('Location'), '/?drive_auth=1');
  assert.equal(cookieValue(res, 'g_email'), 'new-account@example.test');
  assert.equal(cookieValue(res, 'g_access'), 'fresh-access-token');
  assertExpired(res, 'g_refresh');
});

test('callback refuses to mark Drive connected when the Drive scope was not granted', async () => {
  mockGoogleResponses([tokenResponse({ scope: 'openid email profile' })]);
  const res = response();
  await callback(authorizeRequest(), res);
  assert.match(res.getHeader('Location'), /^\/\?drive_auth_error=/);
  assert.notEqual(cookieValue(res, 'g_access'), 'fresh-access-token');
  assert.notEqual(cookieValue(res, 'g_refresh'), 'fresh-refresh-token');
  assert.equal(networkCalls.length, 1, 'Do not finish sign-in after the required grant was declined');
  assertNoStore(res);
});

test('callback keeps compatibility when token scope is omitted from an otherwise valid response', async () => {
  mockGoogleResponses([tokenResponse({ scope: undefined }), userInfoResponse()]);
  const res = response();
  await callback(authorizeRequest(), res);
  assert.equal(res.getHeader('Location'), '/?drive_auth=1');
  assert.equal(cookieValue(res, 'g_access'), 'fresh-access-token');
});

test('Google authorization denial returns a local error without token exchange', async () => {
  const res = response();
  await callback(authorizeRequest({ query: { error: 'access_denied' } }), res);
  assert.match(res.getHeader('Location'), /^\/\?drive_auth_error=/);
  assert.equal(networkCalls.length, 0);
  assertNoStore(res);
});

test('logout expires all local auth cookies without contacting or revoking Google', async () => {
  const res = response();
  await logout(request({ method: 'POST', cookies: {
    g_access: 'old-access', g_refresh: 'old-refresh', g_email: 'old@example.test',
  } }), res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { ok: true });
  for (const name of ['g_access', 'g_refresh', 'g_email', 'g_oauth_state']) assertExpired(res, name);
  assert.equal(networkCalls.length, 0);
  assertNoStore(res);
});

test('logout GET is rejected without clearing the active session', async () => {
  const res = response();
  await logout(request(), res);
  assert.equal(res.statusCode, 405);
  assert.match(res.getHeader('Allow'), /POST/);
  assert.equal(cookieValue(res, 'g_access'), undefined);
  assert.equal(networkCalls.length, 0);
  assertNoStore(res);
});

test('session response is uncached and does not disclose tokens', async () => {
  const res = response();
  await session(request({ cookies: {
    g_email: 'connected@example.test', g_refresh: 'private-refresh-token',
  } }), res);
  assert.deepEqual(res.body, { connected: true, email: 'connected@example.test' });
  assertNoStore(res);
  assert.ok(!JSON.stringify(res.body).includes('private-refresh-token'));
});

test('unauthenticated Drive request returns an uncached 401 without contacting Google', async () => {
  const res = response();
  await driveData(request(), res);
  assert.equal(res.statusCode, 401);
  assertNoStore(res);
  assert.equal(networkCalls.length, 0);
});

test('refresh-token flow still renews an expired access token without interactive sign-in', async () => {
  mockGoogleResponses([{
    url: 'https://oauth2.googleapis.com/token',
    body: { access_token: 'renewed-access', expires_in: 3600 },
  }]);
  const res = response();
  const token = await refreshAccessToken(request({ cookies: { g_refresh: 'existing-refresh' } }), res);
  assert.equal(token, 'renewed-access');
  assert.equal(cookieValue(res, 'g_access'), 'renewed-access');
  assert.equal(networkCalls.length, 1);
  assert.equal(networkCalls[0].options.body.get('grant_type'), 'refresh_token');
  assert.equal(networkCalls[0].options.body.get('refresh_token'), 'existing-refresh');
  assert.ok(!networkCalls[0].options.body.has('scope'));
});

test('a still-valid access cookie is reused without an unnecessary token request', async () => {
  const res = response();
  const token = await refreshAccessToken(request({ cookies: {
    g_access: 'current-access', g_refresh: 'existing-refresh',
  } }), res);
  assert.equal(token, 'current-access');
  assert.equal(networkCalls.length, 0);
});
