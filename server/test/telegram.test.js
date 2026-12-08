// Real alerts on Telegram: buttons, texts and which numbers count as real.
process.env.JWT_SECRET = 'test-secret';
process.env.TELEGRAM_BOT_TOKEN = 'test-token';
process.env.TELEGRAM_REAL_NUMBERS = '98450 12345, +91-9900011122, 9123456789, 9123456789, 12345';
const test = require('node:test');
const assert = require('node:assert');
require('mongoose').set('bufferCommands', false);
const config = require('../src/config');
const telegram = require('../src/services/telegram');

test('every listed number is kept (no limit), in +91 form; duplicates and bad numbers dropped', () => {
  assert.deepStrictEqual(config.telegram.realNumbers, ['+919845012345', '+919900011122', '+919123456789']);
  assert.ok(telegram.isReal('+919123456789'));
  assert.ok(!telegram.isReal('+919000000000'));
});

test('alert buttons become Yes / No buttons; other buttons are dropped', () => {
  const id = 'a'.repeat(24);
  const kb = telegram.keyboard([{ id: `accept:${id}`, label: 'I can donate' }, { id: `decline:${id}`, label: 'Not this time' }, { id: 'menu', label: 'Menu' }]);
  assert.deepStrictEqual(kb.inline_keyboard, [[{ text: '✅ I can donate', callback_data: `b:accept:${id}` }], [{ text: '❌ Not this time', callback_data: `b:decline:${id}` }]]);
  assert.ok(kb.inline_keyboard.every(([b]) => b.callback_data.length <= 64), 'Telegram limit');
  assert.strictEqual(telegram.keyboard([{ id: 'menu', label: 'Menu' }]), undefined);
});

test('website links are removed from the Telegram text (buttons replace them)', () => {
  const t = 'RaktSetu: B+ packed red cells needed at MIMS by 8 Dec. Can you donate? Answer here: http://localhost:5173/r/abc RaktSetu never asks for money.';
  assert.strictEqual(telegram.stripLinks(t), 'RaktSetu: B+ packed red cells needed at MIMS by 8 Dec. Can you donate? RaktSetu never asks for money.');
});

test('demo requests never go to Telegram', async () => {
  const notify = require('../src/services/notify');
  let called = false;
  const orig = telegram.notify;
  require.cache[require.resolve('../src/services/telegram')].exports.notify = async () => { called = true; };
  const sms = require('../src/services/sms');
  const origSms = sms.sendSms;
  // notifyUser also writes to the web chat (database); that error is caught and logged
  const quiet = console.error; console.error = () => {};
  await notify.notifyUser({ _id: 'x', phone: '+919845012345', lang: 'en' }, 'reqVerified', { r: { code: 'RS-1', alertMode: 'demo' } }, { sms: false });
  assert.strictEqual(called, false);
  await notify.notifyUser({ _id: 'x', phone: '+919845012345', lang: 'en' }, 'reqVerified', { r: { code: 'RS-1', alertMode: 'real' } }, { sms: false });
  await new Promise((r) => setTimeout(r, 10));
  console.error = quiet;
  assert.strictEqual(called, true);
  require.cache[require.resolve('../src/services/telegram')].exports.notify = orig;
  sms.sendSms = origSms;
});
