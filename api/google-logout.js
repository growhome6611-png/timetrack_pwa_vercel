const { clearAuthCookies, noStore } = require('./_helpers');
module.exports = async function handler(req, res) {
  noStore(res);
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  // Sign out on this device without revoking project-wide Google grants.
  clearAuthCookies(res);
  res.status(200).json({ ok: true });
};
