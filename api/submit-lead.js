const {
  CRM_WEBHOOK_URL,
  getClientIp,
  isBotUserAgent,
  isAllowedOrigin,
  checkRateLimit,
  verifyChallengeToken,
  hasSpamPatterns
} = require('./_bot-security');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json');

  if (req.method !== 'POST') {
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
  if (!checkRateLimit(ip, 10, 10 * 60 * 1000)) {
    return res.status(429).json({ ok: false, error: 'Too many submissions. Please try again shortly.' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({ ok: false, error: 'Invalid JSON payload' });
    }
  }

  if (!body || typeof body !== 'object') {
    return res.status(400).json({ ok: false, error: 'Empty request payload' });
  }

  const { verification, honeypot, mode, payload } = body;

  // 1. Honeypot trap check
  if (honeypot && String(honeypot).trim().length > 0) {
    return res.status(403).json({ ok: false, error: 'Bot submission blocked' });
  }

  // 2. Behavioral & WebDriver flags check
  if (
    !verification ||
    verification.webdriver === true ||
    verification.interacted !== true ||
    Number(verification.dwellMs || 0) < 900
  ) {
    return res.status(403).json({ ok: false, error: 'Human interaction verification failed' });
  }

  // 3. Cryptographic HMAC + Proof-of-Work token verification
  const tokenCheck = verifyChallengeToken({
    challenge: verification.challenge,
    signature: verification.signature,
    powNonce: verification.powNonce,
    ip
  });

  if (!tokenCheck.ok) {
    return res.status(403).json({ ok: false, error: tokenCheck.reason });
  }

  // 4. Content spam pattern check
  if (payload && hasSpamPatterns(payload)) {
    return res.status(400).json({ ok: false, error: 'Invalid or suspicious field content' });
  }

  // Mode A: Verify-only (used for mailto forms, newsletter forms, and unlocking embedded contact form)
  if (mode === 'verify_only') {
    return res.status(200).json({ ok: true, verified: true });
  }

  // Mode B: Forward verified lead/vote payload server-to-server to CRM Webhook
  if (mode === 'submit_crm' && payload && typeof payload === 'object') {
    try {
      const crmRes = await fetch(CRM_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...payload,
          human_verified: true,
          verified_at: new Date().toISOString()
        })
      });

      return res.status(200).json({
        ok: true,
        verified: true,
        forwarded: crmRes.ok
      });
    } catch (err) {
      // Human was verified; avoid breaking UI if downstream CRM has transient network hiccup
      return res.status(200).json({
        ok: true,
        verified: true,
        forwarded: false
      });
    }
  }

  return res.status(400).json({ ok: false, error: 'Invalid submission mode' });
};
