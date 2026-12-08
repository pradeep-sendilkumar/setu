const router = require('express').Router();
const { limiter } = require('../middleware/rateLimit');
const { z } = require('zod');
const config = require('../config');
const { User } = require('../models');
const { sendOtp, checkOtp, otpOptions } = require('../services/otp');
const { message } = require('../services/messages');
const { signToken } = require('../middleware/auth');
const { wrap } = require('../middleware/errors');
const { phoneSchema } = require('../util');
const serialize = require('../serialize');

// OTP limits: per phone number (stops SMS flooding of one person) and per network address
// (stops one attacker trying many numbers). Demo mode is more relaxed for testing.
const { normalizePhone } = require('../util');
const TEN_MIN = 10 * 60 * 1000;
const phoneKey = (req) => normalizePhone(req.body?.phone) || 'invalid';
const otpPerPhone = limiter('otp-send-phone', {
  windowMs: TEN_MIN,
  limit: config.otpDemo ? 20 : 5,
  keyGenerator: phoneKey,
  message: { error: 'Too many OTP requests for this number. Try again in 10 minutes.' },
});
const otpPerIp = limiter('otp-send-ip', { windowMs: TEN_MIN, limit: config.otpDemo ? 200 : 30, message: { error: 'Too many OTP requests. Try again in 10 minutes.' } });
const otpLimiter = [otpPerIp, otpPerPhone];

// Which OTP options the login screen should offer (free demo code and/or real SMS)
router.get('/otp/options', (req, res) => res.json(otpOptions()));

router.post(
  '/otp/send',
  otpLimiter,
  wrap(async (req, res) => {
    const { phone, lang, mode } = z.object({ phone: phoneSchema, lang: z.enum(['en', 'kn']).optional(), mode: z.enum(['demo', 'real']).optional() }).parse(req.body);
    const existing = await User.findOne({ phone }).select('lang');
    const { code, mode: used } = await sendOtp(phone, existing?.lang || lang || 'en', mode);
    // Demo mode with the local provider only: show the OTP on screen (no real SMS needed).
    // With a real SMS provider the code only goes to the phone.
    res.json({ sent: true, phone, mode: used, ...(config.otpDemo && code ? { demoCode: code } : {}) });
  })
);

router.post(
  '/otp/verify',
  limiter('otp-verify', { windowMs: 10 * 60 * 1000, limit: config.otpDemo ? 200 : 30 }),
  wrap(async (req, res) => {
    const { phone, code, lang } = z
      .object({ phone: phoneSchema, code: z.string().regex(/^\d{6}$/, 'OTP has 6 digits'), lang: z.enum(['en', 'kn']).optional() })
      .parse(req.body);
    const result = await checkOtp(phone, code);
    if (!result.ok) return res.status(400).json({ error: result.reason });

    let user = await User.findOne({ phone });
    const isNew = !user;
    if (!user) user = await User.create({ phone, lang: lang || 'kn' });
    if (user.suspended) return res.status(403).json({ error: 'This account is suspended. Please contact the blood bank.' });
    res.json({ token: signToken(user), user: serialize.me(user), isNew });
  })
);

module.exports = router;
