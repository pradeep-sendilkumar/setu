// The chat assistant on the website: the floating chat button and the Chat page.
// Two modes, picked in the chat like the OTP choice:
//   demo = built-in rule bot (free, always on)    ai = Google Gemini ("Real AI")
// Logged-in people: the conversation is saved, so it continues on any device.
// Visitors: the page keeps the conversation and sends recent messages along.
const router = require('express').Router();
const { z } = require('zod');
const { ipKeyGenerator } = require('express-rate-limit');
const config = require('../config');
const { optionalAuth } = require('../middleware/auth');
const { wrap } = require('../middleware/errors');
const { limiter } = require('../middleware/rateLimit');
const { Chat } = require('../models');
const assistant = require('../services/assistant');
const bot = require('../services/bot');
const chatStore = require('../services/chatStore');
const { hasKannada } = require('../services/intents');

const who = (req) => (req.user ? `u:${req.user._id}` : `ip:${ipKeyGenerator(req.ip)}`);
const perMinute = limiter('assistant-min', { windowMs: 60 * 1000, limit: 20, keyGenerator: who, message: { error: 'Too many messages. Please wait a moment.' } });
const perDay = limiter('assistant-day', { windowMs: 24 * 3600 * 1000, limit: config.ai.dailyLimit, keyGenerator: who, message: { error: "You've reached today's chat limit. Please try again tomorrow, or call the blood bank." } });

const OFFLINE = {
  en: 'Real AI is not set up on this server (no GEMINI_API_KEY). Please use Demo bot.',
  kn: 'ಈ ಸರ್ವರ್‌ನಲ್ಲಿ Real AI ಸಿದ್ಧವಿಲ್ಲ. ದಯವಿಟ್ಟು ಡೆಮೊ ಬಾಟ್ ಬಳಸಿ.',
};
// The daily guard counts Real AI messages only; Demo bot is free
const aiOnly = (mw) => (req, res, next) => (req.body?.mode === 'ai' && !req.body?.buttonId ? mw(req, res, next) : next());

const view = (c) => ({
  messages: (c?.messages || []).filter((m) => m.from !== 'staff').map((m) => ({ id: m._id, from: m.from, ai: m.intent === 'ai' && m.from === 'bot', text: m.text, buttons: m.buttons, at: m.at })),
});

async function savedChat(userId) {
  return Chat.findOne({ user: userId, channel: 'web' }).slice('messages', -100);
}

router.use(optionalAuth);

router.get(
  '/',
  wrap(async (req, res) => {
    const base = { ai: config.ai.enabled, model: config.ai.enabled ? config.ai.model : null, loggedIn: !!req.user };
    if (!req.user) return res.json({ ...base, ...view(null) });
    await bot.welcome(req.user, 'web');
    res.json({ ...base, ...view(await savedChat(req.user._id)) });
  })
);

const bodySchema = z
  .object({
    mode: z.enum(['demo', 'ai']).default('demo'),
    text: z.string().trim().max(1000).optional(),
    buttonId: z.string().max(300).optional(),
    buttonLabel: z.string().max(100).optional(),
    // Visitors only: the recent conversation, kept by the page
    history: z.array(z.object({ from: z.enum(['user', 'bot']), text: z.string().max(2000) })).max(12).optional(),
  })
  .refine((b) => b.text || b.buttonId, { message: 'Type a message' });

router.post(
  '/',
  perMinute,
  aiOnly(perDay),
  wrap(async (req, res) => {
    const b = bodySchema.parse(req.body);
    const user = req.user;
    const lang = hasKannada(b.text) ? 'kn' : user?.lang === 'kn' ? 'kn' : 'en';

    const useAi = b.mode === 'ai' && config.ai.enabled;
    const base = { ai: config.ai.enabled, loggedIn: !!user, mode: useAi ? 'ai' : 'demo' };

    // ---- Visitors: nothing saved ----
    if (!user) {
      const said = b.text || b.buttonLabel || '';
      if (b.mode === 'ai' && !config.ai.enabled) return res.json({ ...base, reply: OFFLINE[lang] });
      if (!useAi) return res.json({ ...base, reply: await bot.guestReply(said, lang) });
      const history = [...(b.history || []), { from: 'user', text: said }];
      const { text, failed } = await assistant.reply({ user: null, history, lang });
      return res.json({ ...base, reply: text, failed: !!failed });
    }

    // ---- Logged-in people ----
    // Buttons on alerts and bookings (e.g. "I can donate") run the exact action directly.
    // Demo bot: the built-in rule-based assistant answers.
    if (b.buttonId || !useAi) {
      await bot.handle(user, { text: b.text, buttonId: b.buttonId, buttonLabel: b.buttonLabel }, 'web');
      const note = b.mode === 'ai' && !config.ai.enabled ? OFFLINE[lang] : undefined;
      return res.json({ ...base, note, ...view(await savedChat(user._id)) });
    }

    const chat = await chatStore.push(user._id, 'web', [{ from: 'user', text: b.text, intent: 'ai' }]);
    const saved = await Chat.findOne({ _id: chat._id }).slice('messages', -30);
    const { text, failed } = await assistant.reply({ user, history: saved.messages.filter((m) => m.from !== 'staff'), lang });
    await chatStore.push(user._id, 'web', [{ from: 'bot', text, intent: 'ai' }]);
    res.json({ ...base, failed: !!failed, ...view(await savedChat(user._id)) });
  })
);

module.exports = router;
