// Real alerts on the phone through a free Telegram bot (made with @BotFather).
// - A person opens the bot, taps Start, then "Share my number": that links their Telegram
//   to the RaktSetu account with the same mobile number (only the numbers listed in .env).
// - Alerts arrive as a phone notification with ✅ Yes / ❌ No buttons; a tap answers the alert.
// Replies are fetched by polling (getUpdates), so it works from a laptop without a public URL.
const os = require('os');
const config = require('../config');
const { User, Alert, Lock } = require('../models');
const { httpsFetch } = require('./gemini');

const INSTANCE = `${os.hostname()}-${process.pid}`;
const isReal = (phone) => config.telegram.realNumbers.includes(phone);

/** Call a Telegram Bot API method. Returns `result`, throws on error. */
async function api(method, body = {}, timeoutMs = 20_000) {
  const res = await httpsFetch(`https://api.telegram.org/bot${config.telegram.token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    timeoutMs,
  });
  const data = await res.json().catch(() => ({}));
  if (!data.ok) throw Object.assign(new Error(`Telegram ${method}: ${data.description || res.status}`), { status: res.status });
  return data.result;
}

/** Website chat buttons → Telegram buttons (one per row). Only answer buttons are carried over. */
function keyboard(buttons) {
  const rows = (buttons || [])
    .filter((b) => /^(accept|decline|cancel):[a-f0-9]{24}$/.test(b.id))
    .map((b) => [{ text: (b.id.startsWith('accept') ? '✅ ' : b.id.startsWith('decline') ? '❌ ' : '') + b.label, callback_data: `b:${b.id}` }]);
  return rows.length ? { inline_keyboard: rows } : undefined;
}

// The SMS texts carry website links; on Telegram the buttons replace them.
const stripLinks = (text) => text.replace(/\s*(Answer here|If you can't come|ಉತ್ತರಿಸಿ|ಬರಲಾಗದಿದ್ದರೆ):\s*\S+/g, '').trim();

/** Send a RaktSetu message to this person's phone, if they are one of the real numbers and linked. */
async function notify(user, text, buttons = [], { directions } = {}) {
  if (!config.telegram.enabled) return false;
  const u = user.telegram?.chatId && user.phone ? user : await User.findById(user._id).select('phone telegram');
  if (!u?.telegram?.chatId || !isReal(u.phone)) return false;
  const kb = keyboard(buttons) || (directions ? { inline_keyboard: [] } : undefined);
  // A free directions link (opens Google Maps navigation): no API key needed
  if (directions) kb.inline_keyboard.push([{ text: '🧭 Directions to the blood bank', url: `https://www.google.com/maps/dir/?api=1&destination=${directions[0]},${directions[1]}` }]);
  await api('sendMessage', { chat_id: u.telegram.chatId, text: `🩸 ${stripLinks(text)}`, reply_markup: kb });
  console.log(`📲 Telegram → ${u.phone.slice(0, 5)}XXXXX${u.phone.slice(-2)}`);
  return true;
}

const TEXT = {
  start: "Namaskara! This is RaktSetu, Mandya's verified blood donor network.\n\nTap \"📱 Share my number\" below to link this phone to your RaktSetu donor account. You'll then get blood requests here with ✅ Yes / ❌ No buttons.",
  share: '📱 Share my number',
  notOwn: 'Please share your own number with the button below.',
  noAccount: 'No RaktSetu account uses this number yet. Register as a donor on the website first, then tap Share again.',
  notListed: 'This number is not one of the phones set up for real alerts on this RaktSetu server.',
  linked: (name) => `Linked ✓ ${name ? `Namaskara ${name}! ` : ''}You'll get RaktSetu blood requests on this phone. Answer with the buttons.`,
  answered: { accepted: '✅ You said YES. Thank you!', backup: '✅ You said YES (backup donor). Thank you!', declined: '❌ You said NO. Thanks for telling us; we will ask other donors.', not_needed: 'Enough donors have already come forward. Thank you for being ready!', already_answered: 'You have already answered this request.', cancelled: 'Noted: you can’t come. A backup donor has been alerted.' },
  notYours: 'This request is not for this account.',
};

async function onContact(msg) {
  const chatId = msg.chat.id;
  if (msg.contact.user_id !== msg.from.id) return api('sendMessage', { chat_id: chatId, text: TEXT.notOwn });
  const digits = String(msg.contact.phone_number).replace(/\D/g, '').slice(-10);
  const phone = `+91${digits}`;
  const remove = { remove_keyboard: true };
  if (!isReal(phone)) return api('sendMessage', { chat_id: chatId, text: TEXT.notListed, reply_markup: remove });
  const user = await User.findOne({ phone });
  if (!user) return api('sendMessage', { chat_id: chatId, text: TEXT.noAccount, reply_markup: remove });
  await User.updateMany({ 'telegram.chatId': chatId, _id: { $ne: user._id } }, { $unset: { telegram: 1 } });
  user.telegram = { chatId, linkedAt: new Date() };
  await user.save();
  console.log(`📲 Telegram linked for ${phone.slice(0, 5)}XXXXX${phone.slice(-2)}`);
  return api('sendMessage', { chat_id: chatId, text: TEXT.linked(user.name?.split(' ')[0]), reply_markup: remove });
}

async function onButton(cb) {
  const matcher = require('./matcher');
  const [, action, alertId] = String(cb.data || '').split(':');
  let reply = TEXT.notYours;
  const user = await User.findOne({ 'telegram.chatId': cb.from.id });
  const alert = user && /^[a-f0-9]{24}$/.test(alertId || '') ? await Alert.findById(alertId) : null;
  if (alert && String(alert.donor) === String(user._id)) {
    if (action === 'accept' || action === 'decline') {
      const { outcome } = await matcher.respond(alert._id, action, 'telegram');
      reply = TEXT.answered[outcome] || TEXT.answered.already_answered;
    } else if (action === 'cancel') {
      try {
        await matcher.releaseDonor(alert._id, 'cancelled_by_donor');
        reply = TEXT.answered.cancelled;
      } catch {
        reply = TEXT.answered.already_answered;
      }
    }
  }
  await api('answerCallbackQuery', { callback_query_id: cb.id, text: reply.slice(0, 190) }).catch(() => {});
  // Remove the buttons from the message and add the answer under it
  if (cb.message) {
    await api('editMessageText', { chat_id: cb.message.chat.id, message_id: cb.message.message_id, text: `${cb.message.text}\n\n${reply}` }).catch(() => {});
  }
}

async function handleUpdate(u) {
  if (u.callback_query) return onButton(u.callback_query);
  const msg = u.message;
  if (!msg || msg.chat?.type !== 'private') return;
  if (msg.contact) return onContact(msg);
  // /start or anything else: offer to link the number
  return api('sendMessage', { chat_id: msg.chat.id, text: TEXT.start, reply_markup: { keyboard: [[{ text: TEXT.share, request_contact: true }]], resize_keyboard: true, one_time_keyboard: true } });
}

/** With several servers, only one reads the bot's updates (Telegram allows one reader). */
async function holdLock() {
  const now = new Date();
  try {
    const lock = await Lock.findOneAndUpdate(
      { _id: 'telegram', $or: [{ owner: INSTANCE }, { until: { $lt: now } }] },
      { $set: { owner: INSTANCE, until: new Date(now.getTime() + 60_000) } },
      { upsert: true, new: true }
    );
    return lock.owner === INSTANCE;
  } catch (err) {
    if (err.code === 11000) return false;
    throw err;
  }
}

let running = false;
let bot = { ok: false, error: 'not started' };
async function startPolling() {
  if (!config.telegram.enabled || running) return;
  running = true;
  try {
    const me = await api('getMe');
    bot = { ok: true, username: me.username };
    console.log(`📲 Telegram bot @${me.username} ready · real alerts for ${config.telegram.realNumbers.length} number(s)`);
    await api('deleteWebhook').catch(() => {});
  } catch (err) {
    bot = { ok: false, error: err.message };
    console.error(`⚠  Telegram bot not reachable (${err.message}). Check TELEGRAM_BOT_TOKEN. Real alerts are off until it works.`);
  }
  let offset = 0;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  while (running) {
    try {
      if (!(await holdLock())) {
        await wait(15_000);
        continue;
      }
      const updates = await api('getUpdates', { offset, timeout: 25, allowed_updates: ['message', 'callback_query'] }, 40_000);
      for (const u of updates) {
        offset = u.update_id + 1;
        await handleUpdate(u).catch((e) => console.error('Telegram update:', e.message));
      }
    } catch (err) {
      if (err.status === 409) console.error('Telegram: another program is reading this bot. Stop it, or use a different bot.');
      else if (!/timed out/.test(err.message)) console.error('Telegram:', err.message);
      await wait(5000);
    }
  }
}
function stopPolling() {
  running = false;
}

/** For the staff page: is real mode available, and how many of the listed phones are linked? */
async function status() {
  if (!config.telegram.enabled) return { enabled: false, numbers: 0, linked: 0 };
  const linked = await User.countDocuments({ phone: { $in: config.telegram.realNumbers }, 'telegram.chatId': { $exists: true } });
  return { enabled: true, numbers: config.telegram.realNumbers.length, linked };
}

/**
 * For the staff "Real alert phones" check: for every listed number, can it get a real alert, and if not, why?
 */
async function check() {
  const { nextEligibleDate } = require('./eligibility');
  const out = { enabled: config.telegram.enabled, bot, numbers: [] };
  if (!config.telegram.enabled) return out;
  if (!bot.ok) {
    try {
      const me = await api('getMe');
      bot = { ok: true, username: me.username };
    } catch (err) {
      bot = { ok: false, error: err.message };
    }
    out.bot = bot;
  }
  const users = await User.find({ phone: { $in: config.telegram.realNumbers } });
  const byPhone = new Map(users.map((u) => [u.phone, u]));
  for (const phone of config.telegram.realNumbers) {
    const u = byPhone.get(phone);
    const d = u?.donor;
    const next = d ? nextEligibleDate(u, 'whole_blood') : null;
    const problems = [];
    if (!u) problems.push('no_account');
    else if (!d) problems.push('not_donor');
    else {
      if (d.verification?.status !== 'verified') problems.push('not_verified');
      if (!d.available) problems.push('alerts_paused');
      if (next && next > new Date()) problems.push('recently_donated');
    }
    if (u && !u.telegram?.chatId) problems.push('not_linked');
    out.numbers.push({
      phone: `${phone.slice(0, 5)}XXX${phone.slice(-4)}`,
      name: u?.name || null,
      bloodGroup: d?.bloodGroup || null,
      verified: d?.verification?.status === 'verified',
      linked: !!u?.telegram?.chatId,
      available: !!d?.available,
      nextEligible: next && next > new Date() ? next : null,
      ready: problems.length === 0,
      problems,
    });
  }
  return out;
}

/** Send a test message to every linked listed phone. Returns per-number results. */
async function sendTest() {
  const users = await User.find({ phone: { $in: config.telegram.realNumbers }, 'telegram.chatId': { $exists: true } }).select('phone name telegram');
  const results = [];
  for (const u of users) {
    try {
      await api('sendMessage', { chat_id: u.telegram.chatId, text: `🩸 RaktSetu test message ✓\nThis phone will get real blood requests with Yes / No buttons.` });
      results.push({ phone: `${u.phone.slice(0, 5)}XXX${u.phone.slice(-4)}`, ok: true });
    } catch (err) {
      results.push({ phone: `${u.phone.slice(0, 5)}XXX${u.phone.slice(-4)}`, ok: false, error: err.message });
    }
  }
  return results;
}

module.exports = { notify, startPolling, stopPolling, status, check, sendTest, handleUpdate, keyboard, stripLinks, isReal };
