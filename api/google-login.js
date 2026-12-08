const { cookie, config, randomState, noStore } = require('./_helpers');

// Keep this list fixed. TimeTrack does not need YouTube or full-Drive access.
const TIMETRACK_SCOPES = Object.freeze([
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/drive.file',
]);

module.exports = async function handler(req, res) {
  noStore(res);
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const { clientId, redirectUri } = config(req);
    const state = randomState();
    const isSwitch = String(req.query?.switch || '') === '1';
    const cookies = [cookie('g_oauth_state', state, { maxAge: 600 })];
    if (isSwitch) {
      // Switching accounts ends this local session only. Revoking a combined
      // Google grant could also sign the user out of other apps in the project.
      cookies.push(cookie('g_access', '', { maxAge: 0 }));
      cookies.push(cookie('g_refresh', '', { maxAge: 0 }));
      cookies.push(cookie('g_email', '', { maxAge: 0 }));
    }
    res.setHeader('Set-Cookie', cookies);
    const p = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: TIMETRACK_SCOPES.join(' '),
      access_type: 'offline',
      // Do not merge historical grants (for example youtube.readonly) from
      // another app/client that shares this Google Cloud project.
      include_granted_scopes: 'false',
      prompt: 'consent select_account',
      state,
    });
    res.writeHead(302, { Location: `https://accounts.google.com/o/oauth2/v2/auth?${p.toString()}` });
    res.end();
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
};
