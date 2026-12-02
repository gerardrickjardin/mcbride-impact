const {
  getClientIp,
  isBotUserAgent,
  isAllowedOrigin,
  checkRateLimit,
  createChallenge
} = require('./_bot-security');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Content-Type', 'application/json');

  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  const ua = req.headers['user-agent'] || '';
  if (isBotUserAgent(ua)) {
    return res.status(403).json({ ok: false, error: 'Automated client blocked' });
  }

  if (!isAllowedOrigin(req)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }

  const ip = getClientIp(req);
  if (!checkRateLimit(ip, 30, 10 * 60 * 1000)) {
    return res.status(429).json({ ok: false, error: 'Too many verification requests. Please wait a few minutes.' });
  }

  const challengeData = createChallenge(ip);
  return res.status(200).json({
    ok: true,
    ...challengeData
  });
};
