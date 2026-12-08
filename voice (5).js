// Results of the automatic voice calls: which key the donor pressed.
const router = require('express').Router();
const crypto = require('crypto');
const config = require('../config');
const { wrap } = require('../middleware/errors');
const matcher = require('../services/matcher');

const say = (text) => `<?xml version="1.0" encoding="UTF-8"?><Response><Say language="en-IN">${text}</Say></Response>`;
const REPLY = {
  accepted: 'Thank you. You are confirmed. You will get the details by message.',
  backup: 'Thank you. You are a backup donor. We will message you only if needed.',
  declined: 'Thank you for telling us. We will ask other donors.',
  not_needed: 'Thank you. Enough donors have already come forward.',
  already_answered: 'Thank you. You have already answered.',
  no_answer: 'We did not get an answer. Goodbye.',
  unknown: 'Thank you. Goodbye.',
};

// Twilio: the <Gather> on the call posts the pressed key here. The alert token in the
// address is unguessable and only works for that one donor and request.
router.post(
  '/twilio/:token',
  wrap(async (req, res) => {
    const digit = String(req.body?.Digits || '');
    const { outcome } = await matcher.handleCallKey(req.params.token, digit);
    res.type('text/xml').send(say(REPLY[outcome] || REPLY.unknown));
  })
);

// Other providers (Exotel, Knowlarity…): POST { token, digit } with the shared secret header
router.post(
  '/result',
  wrap(async (req, res) => {
    const secret = String(req.get('x-voice-secret') || '');
    const expected = config.calls.webhookSecret;
    if (!expected || secret.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(secret), Buffer.from(expected))) {
      return res.status(401).json({ error: 'Not allowed' });
    }
    const token = String(req.body?.token || '');
    const digit = String(req.body?.digit || '');
    const { outcome } = await matcher.handleCallKey(token, digit);
    res.json({ outcome });
  })
);

module.exports = router;
