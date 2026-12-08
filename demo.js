// Demo helper, only mounted when OTP_DEMO=true: recent SMS / calls / WhatsApp messages.
const router = require('express').Router();
const { MessageLog } = require('../models');
const { maskPhone } = require('../util');
const { wrap } = require('../middleware/errors');

router.get(
  '/sms',
  wrap(async (req, res) => {
    const rows = await MessageLog.find().sort({ at: -1 }).limit(50);
    res.json(rows.map((m) => ({ channel: m.channel, to: maskPhone(m.to), text: m.text.replace(/^\d{6} is your RaktSetu OTP.*$|^\d{6} ನಿಮ್ಮ ರಕ್ತಸೇತು OTP.*$/, '(OTP message)'), at: m.at, ok: m.ok })));
  })
);

module.exports = router;
