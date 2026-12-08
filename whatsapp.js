// Official WhatsApp Business Platform (Meta Cloud API). Off unless WHATSAPP_ENABLED=true.
// Personal WhatsApp accounts cannot be automated: use a dedicated business number.
const crypto = require('crypto');
const config = require('../config');
const { logMessage } = require('./sms');

const wa = () => config.whatsapp;
const toWaId = (phone) => phone.replace(/^\+/, ''); //   +919876543210 → 919876543210
const fromWaId = (id) => `+${String(id).replace(/\D/g, '')}`;

async function graph(body) {
  const res = await fetch(`https://graph.facebook.com/${wa().apiVersion}/${wa().phoneNumberId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${wa().token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', ...body }),
  });
  if (!res.ok) throw new Error(`WhatsApp ${res.status}: ${await res.text()}`);
  return res.json();
}

/**
 * Send a bot message. Buttons: up to 3 become reply buttons, more become a list.
 * Only works inside the 24-hour window after the person last wrote to us.
 */
async function sendBotMessage(phone, text, buttons = []) {
  if (!wa().enabled) return { ok: false, skipped: true };
  const to = toWaId(phone);
  let body;
  if (!buttons.length) body = { to, type: 'text', text: { body: text.slice(0, 4096) } };
  else if (buttons.length <= 3)
    body = { to, type: 'interactive', interactive: { type: 'button', body: { text: text.slice(0, 1024) }, action: { buttons: buttons.map((b) => ({ type: 'reply', reply: { id: b.id.slice(0, 256), title: b.label.slice(0, 20) } })) } } };
  else
    body = { to, type: 'interactive', interactive: { type: 'list', body: { text: text.slice(0, 1024) }, action: { button: 'Choose', sections: [{ title: 'Options', rows: buttons.slice(0, 10).map((b) => ({ id: b.id.slice(0, 200), title: b.label.slice(0, 24) })) }] } } };
  try {
    await graph(body);
    logMessage({ channel: 'whatsapp', to: phone, text, provider: 'meta', ok: true });
    return { ok: true };
  } catch (err) {
    logMessage({ channel: 'whatsapp', to: phone, text, provider: 'meta', ok: false, error: err.message });
    return { ok: false, error: err.message };
  }
}

/** Business-started alert: needs a template Meta approved in advance. */
async function sendAlertTemplate(phone, lang, params) {
  if (!wa().enabled || !wa().alertTemplate) return { ok: false, skipped: true };
  try {
    await graph({
      to: toWaId(phone),
      type: 'template',
      template: { name: wa().alertTemplate, language: { code: lang === 'kn' ? 'kn' : 'en' }, components: [{ type: 'body', parameters: params.map((text) => ({ type: 'text', text: String(text) })) }] },
    });
    logMessage({ channel: 'whatsapp', to: phone, text: `[template ${wa().alertTemplate}] ${params.join(' | ')}`, provider: 'meta', ok: true });
    return { ok: true };
  } catch (err) {
    logMessage({ channel: 'whatsapp', to: phone, text: `[template] ${params.join(' | ')}`, provider: 'meta', ok: false, error: err.message });
    return { ok: false, error: err.message };
  }
}

/** Check Meta's signature on an incoming webhook (X-Hub-Signature-256). */
function validSignature(rawBody, header) {
  if (!wa().appSecret) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', wa().appSecret).update(rawBody || '').digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(String(header || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Pull the messages we understand out of a webhook payload. */
function parseIncoming(payload) {
  const out = [];
  for (const entry of payload?.entry || []) {
    for (const change of entry.changes || []) {
      for (const m of change.value?.messages || []) {
        const phone = fromWaId(m.from);
        if (m.type === 'text') out.push({ phone, text: m.text?.body || '' });
        else if (m.type === 'interactive') {
          const r = m.interactive?.button_reply || m.interactive?.list_reply;
          if (r) out.push({ phone, buttonId: r.id, text: r.title });
        } else if (m.type === 'button') out.push({ phone, text: m.button?.text || '' }); // template quick reply
      }
    }
  }
  return out;
}

module.exports = { sendBotMessage, sendAlertTemplate, validSignature, parseIncoming, toWaId, fromWaId };
