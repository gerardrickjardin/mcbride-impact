const crypto = require('crypto');

const SECRET =
  process.env.MCBRIDE_BOT_SECRET ||
  process.env.VERCEL_PROJECT_ID ||
  'mcb-impact-shield-2026-v1-9f8a7c6e5d4b3a21';

const CRM_WEBHOOK_URL =
  process.env.MCBRIDE_CRM_WEBHOOK_URL ||
  'https://services.leadconnectorhq.com/hooks/HC14vh8egp2zHS3mEplC/webhook-trigger/e9bf60b9-1bf6-4f66-9677-545c871e2e0e';

const CHALLENGE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const MIN_HUMAN_SOLVE_MS = 800; // Minimum elapsed time between challenge issue & submit
const DEFAULT_DIFFICULTY = 3; // SHA-256 hex digest must start with "000" (~4,096 hashes)

// Warm-instance replay & rate-limit stores
const usedNonces = new Map();
const ipBuckets = new Map();

function cleanupStores() {
  const now = Date.now();
  for (const [nonce, exp] of usedNonces.entries()) {
    if (exp <= now) usedNonces.delete(nonce);
  }
  for (const [ipKey, entry] of ipBuckets.entries()) {
    if (entry.resetAt <= now) ipBuckets.delete(ipKey);
  }
}

function getClientIp(req) {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.length > 0) {
    return xff.split(',')[0].trim();
  }
  const realIp = req.headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp.length > 0) {
    return realIp.trim();
  }
  return (req.socket && req.socket.remoteAddress) || '0.0.0.0';
}

function hashIp(ip) {
  return crypto
    .createHmac('sha256', SECRET)
    .update(`ip:${ip}`)
    .digest('hex')
    .slice(0, 16);
}

function isBotUserAgent(ua) {
  if (!ua || typeof ua !== 'string' || ua.trim().length < 12) {
    return true;
  }
  const lower = ua.toLowerCase();
  const botSignatures = [
    'headlesschrome',
    'phantomjs',
    'puppeteer',
    'playwright',
    'selenium',
    'webdriver',
    'curl/',
    'wget/',
    'python-requests',
    'python-urllib',
    'aiohttp',
    'httpx/',
    'scrapy',
    'go-http-client',
    'libwww-perl',
    'java/',
    'axios/',
    'node-fetch',
    'undici',
    'postmanruntime',
    'insomnia/'
  ];
  return botSignatures.some((sig) => lower.includes(sig));
}

function isAllowedOrigin(req) {
  const origin = String(req.headers.origin || '').toLowerCase();
  const referer = String(req.headers.referer || '').toLowerCase();
  const source = origin || referer;
  if (!source) return false;

  const allowedHosts = [
    'mcbrideimpact.org',
    'www.mcbrideimpact.org',
    '.vercel.app',
    'localhost',
    '127.0.0.1'
  ];

  try {
    const parsed = new URL(source);
    const host = parsed.hostname.toLowerCase();
    return allowedHosts.some((allowed) =>
      allowed.startsWith('.') ? host.endsWith(allowed) : host === allowed
    );
  } catch {
    return false;
  }
}

function checkRateLimit(ip, maxRequests = 12, windowMs = 10 * 60 * 1000) {
  cleanupStores();
  const key = hashIp(ip);
  const now = Date.now();
  const current = ipBuckets.get(key);

  if (!current || current.resetAt <= now) {
    ipBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }

  if (current.count >= maxRequests) {
    return false;
  }

  current.count += 1;
  return true;
}

function createChallenge(ip) {
  const issuedAt = Date.now();
  const nonce = crypto.randomBytes(12).toString('hex');
  const difficulty = DEFAULT_DIFFICULTY;
  const ipTag = hashIp(ip);
  const challenge = `${issuedAt}.${nonce}.${difficulty}.${ipTag}`;
  const signature = crypto
    .createHmac('sha256', SECRET)
    .update(challenge)
    .digest('hex');

  return { challenge, signature, difficulty };
}

function verifyChallengeToken({ challenge, signature, powNonce, ip }) {
  if (
    typeof challenge !== 'string' ||
    typeof signature !== 'string' ||
    (typeof powNonce !== 'string' && typeof powNonce !== 'number')
  ) {
    return { ok: false, reason: 'Missing verification token.' };
  }

  const expectedSig = crypto
    .createHmac('sha256', SECRET)
    .update(challenge)
    .digest('hex');

  const sigBuf = Buffer.from(signature, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { ok: false, reason: 'Invalid verification signature.' };
  }

  const parts = challenge.split('.');
  if (parts.length !== 4) {
    return { ok: false, reason: 'Malformed challenge.' };
  }

  const [issuedAtStr, nonce, diffStr, ipTag] = parts;
  const issuedAt = Number(issuedAtStr);
  const difficulty = Number(diffStr);

  if (!Number.isFinite(issuedAt) || !Number.isFinite(difficulty) || difficulty < 2 || difficulty > 6) {
    return { ok: false, reason: 'Invalid challenge parameters.' };
  }

  if (ipTag !== hashIp(ip)) {
    return { ok: false, reason: 'Session network changed. Please re-verify.' };
  }

  const age = Date.now() - issuedAt;
  if (age < MIN_HUMAN_SOLVE_MS) {
    return { ok: false, reason: 'Automated submission speed detected.' };
  }
  if (age > CHALLENGE_TTL_MS) {
    return { ok: false, reason: 'Verification expired. Please check the box again.' };
  }

  cleanupStores();
  if (usedNonces.has(nonce)) {
    return { ok: false, reason: 'Verification token already used. Please verify again.' };
  }

  const powHash = crypto
    .createHash('sha256')
    .update(`${challenge}:${powNonce}`)
    .digest('hex');

  const requiredPrefix = '0'.repeat(difficulty);
  if (!powHash.startsWith(requiredPrefix)) {
    return { ok: false, reason: 'Invalid proof-of-work solution.' };
  }

  usedNonces.set(nonce, Date.now() + CHALLENGE_TTL_MS);
  return { ok: true };
}

function hasSpamPatterns(payload = {}) {
  const shortTextKeys = ['name', 'full_name', 'first_name', 'last_name', 'company', 'organization', 'position'];
  const urlPattern = /(https?:\/\/|www\.|<script|<a\s|\[url=)/i;

  for (const key of shortTextKeys) {
    const val = payload[key];
    if (typeof val === 'string') {
      if (val.length > 180 || urlPattern.test(val)) {
        return true;
      }
    }
  }

  if (typeof payload.email === 'string' && payload.email.length > 0) {
    const emailRx = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    if (!emailRx.test(payload.email.trim()) || payload.email.length > 254) {
      return true;
    }
  }

  return false;
}

module.exports = {
  CRM_WEBHOOK_URL,
  getClientIp,
  isBotUserAgent,
  isAllowedOrigin,
  checkRateLimit,
  createChallenge,
  verifyChallengeToken,
  hasSpamPatterns
};
