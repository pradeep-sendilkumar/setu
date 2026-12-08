// WhatsApp Business Platform webhook: Meta sends incoming messages here.
const router = require('express').Router();
const config = require('../config');
const { User } = require('../models');
const bot = require('../services/bot');
const whatsapp = require('../services/whatsapp');

// Meta checks the webhook address once, when you connect it in the Meta app dashboard
router.get('/webhook', (req, res) => {
  const { 'hub.mode': mode, 'hub.verify_token': token, 'hub.challenge': challenge } = req.query;
  if (config.whatsapp.enabled && mode === 'subscribe' && token && token === config.whatsapp.verifyToken) return res.status(200).send(String(challenge));
  res.sendStatus(403);
});

router.post('/webhook', async (req, res) => {
  if (!config.whatsapp.enabled) return res.sendStatus(404);
  if (!whatsapp.validSignature(req.rawBody, req.get('x-hub-signature-256'))) return res.sendStatus(401);
  res.sendStatus(200); // answer Meta at once; handle the messages after
  for (const m of whatsapp.parseIncoming(req.body)) {
    try {
      const user = await User.findOne({ phone: m.phone });
      if (!user) {
        await whatsapp.sendBotMessage(
          m.phone,
          `Namaskara! Please register on RaktSetu first, then message us here: ${config.clientUrl}\nನಮಸ್ಕಾರ! ಮೊದಲು ರಕ್ತಸೇತುವಿನಲ್ಲಿ ನೋಂದಾಯಿಸಿ: ${config.clientUrl}`
        );
        continue;
      }
      await bot.handle(user, { text: m.text, buttonId: m.buttonId, buttonLabel: m.text }, 'whatsapp');
    } catch (err) {
      console.error('WhatsApp message failed:', err.message);
    }
  }
});

module.exports = router;
