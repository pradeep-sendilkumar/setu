// One place that tells a person something: SMS, the website chat, and WhatsApp.
const { sendSms } = require('./sms');
const { message } = require('./messages');
const chatStore = require('./chatStore');
const whatsapp = require('./whatsapp');
const config = require('../config');

/**
 * @param user  needs _id, phone, lang
 * @param key   a message from messages.js
 * @param buttons  chat buttons, e.g. [{ id: 'accept:<alertId>', label: 'I can donate' }]
 * @param waTemplateParams  for a business-started WhatsApp alert (needs an approved template)
 */
async function notifyUser(user, key, data = {}, { buttons = [], sms = true, waTemplateParams, real } = {}) {
  const text = message(key, user.lang, data);
  // Real mode (chosen by staff for this request): also send to the linked phone on Telegram
  if ((real ?? data.r?.alertMode === 'real') && config.telegram.enabled) {
    const loc = ['accepted', 'promoted'].includes(key) ? data.bank?.location?.coordinates : null;
    require('./telegram').notify(user, text, buttons, { directions: loc ? [loc[1], loc[0]] : null }).catch((e) => console.error('Telegram notify:', e.message));
  }
  if (sms) sendSms(user.phone, text);
  chatStore.push(user._id, 'web', [{ from: 'bot', text, buttons }]).catch((e) => console.error('chat push:', e.message));
  if (config.whatsapp.enabled) {
    try {
      if (await chatStore.inWhatsAppWindow(user._id)) await chatStore.push(user._id, 'whatsapp', [{ from: 'bot', text, buttons }], { phone: user.phone });
      else if (waTemplateParams) await whatsapp.sendAlertTemplate(user.phone, user.lang, waTemplateParams);
    } catch (e) {
      console.error('WhatsApp notify:', e.message);
    }
  }
  return text;
}

module.exports = { notifyUser };
