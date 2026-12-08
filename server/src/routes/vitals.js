// Quick pulse check (general wellness only, never used for donor eligibility).
// Demo mode runs entirely in the browser. Real mode uses the VitalLens API: the browser
// talks to this proxy, which adds the secret API key, so the key never reaches the browser.
// Nothing is stored: frames pass straight through to VitalLens and results go back.
const router = require('express').Router();
const jwt = require('jsonwebtoken');
const { ipKeyGenerator } = require('express-rate-limit');
const config = require('../config');
const { optionalAuth } = require('../middleware/auth');
const { wrap, httpError } = require('../middleware/errors');
const { limiter } = require('../middleware/rateLimit');
const { httpsFetch } = require('../services/gemini');

const ip = (req) => `ip:${ipKeyGenerator(req.ip)}`;

router.get('/options', (req, res) => res.json({ real: config.vitals.enabled }));

// A scan session: a short-lived token that goes in the proxy address (the scanner can't send our login header)
router.post(
  '/session',
  optionalAuth,
  limiter('vitals-session', { windowMs: 3600 * 1000, limit: 20, keyGenerator: (req) => (req.user ? `u:${req.user._id}` : ip(req)), message: { error: 'Too many scans this hour. Please try again later.' } }),
  wrap(async (req, res) => {
    if (!config.vitals.enabled) throw httpError(503, 'Real API pulse check is not set up (no VITALLENS_API_KEY in server .env).');
    const token = jwt.sign({ v: 1, u: req.user ? String(req.user._id) : null }, config.jwtSecret, { expiresIn: '5m' });
    res.json({ proxyUrl: `/api/v1/vitals/proxy/${token}` });
  })
);

function checkToken(req, res, next) {
  try {
    const p = jwt.verify(req.params.token, config.jwtSecret);
    if (p.v !== 1) throw new Error('bad');
    next();
  } catch {
    res.status(401).json({ error: 'Scan session expired. Please start the pulse check again.' });
  }
}

// One scan sends a few hundred small requests; cap each session and each network address
const perSession = limiter('vitals-proxy', { windowMs: 10 * 60 * 1000, limit: 900, keyGenerator: (req) => `t:${req.params.token.slice(-24)}`, message: { error: 'Scan limit reached' } });
const perIp = limiter('vitals-proxy-ip', { windowMs: 10 * 60 * 1000, limit: 3000, keyGenerator: ip, message: { error: 'Scan limit reached' } });

const PASS_HEADERS = ['content-type', 'x-encoding', 'x-state'];

async function forward(req, res, path) {
  const url = new URL(`${config.vitals.apiBase.replace(/\/$/, '')}/${path}`);
  if (req.method === 'GET' && req.query.model) url.searchParams.set('model', String(req.query.model).slice(0, 40));
  const headers = { 'x-api-key': config.vitals.apiKey };
  for (const h of PASS_HEADERS) if (req.headers[h]) headers[h] = req.headers[h];
  for (const [k, v] of Object.entries(req.headers)) if (k.startsWith('x-') && k !== 'x-api-key' && !k.startsWith('x-forwarded') && !headers[k]) headers[k] = v;
  const body = req.method === 'POST' && Buffer.isBuffer(req.body) ? req.body : undefined;
  if (body) headers['content-length'] = String(body.length);
  try {
    const r = await httpsFetch(url.toString(), { method: req.method, headers, body, timeoutMs: 30_000, raw: true });
    if (r.status >= 400) console.error(`Pulse check proxy: VitalLens answered ${r.status} for ${path}: ${r.buffer.toString('utf8').slice(0, 200)}`);
    for (const [k, v] of Object.entries(r.headers || {})) if (k.startsWith('x-') || k === 'content-type') res.setHeader(k, v);
    res.status(r.status).send(r.buffer);
  } catch (err) {
    console.error('Pulse check proxy:', err.message);
    res.status(502).json({ error: 'Could not reach the VitalLens service. Please try again.' });
  }
}

router.get('/proxy/:token/resolve-model', checkToken, perSession, perIp, (req, res) => forward(req, res, 'resolve-model'));
router.post('/proxy/:token/file', checkToken, perSession, perIp, (req, res) => forward(req, res, 'file'));
router.post('/proxy/:token/stream', checkToken, perSession, perIp, (req, res) => forward(req, res, 'stream'));

module.exports = router;
