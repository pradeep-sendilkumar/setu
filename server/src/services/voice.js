// Automatic voice call: "Press 1 if you can donate, press 2 if you can't."
// Providers: "console" (prints the call; demo donors answer by themselves) or "twilio".
// Kannada speech needs a recorded prompt (CALL_AUDIO_KN_URL); otherwise the call is read in English.
const config = require('../config');
const { logMessage, isRealIndianMobile } = require('./sms');
const { COMPONENT, fmt } = require('./messages');

const groupWord = (g) => (g === 'Oh' ? 'Bombay' : g.replace('+', ' positive').replace('-', ' negative'));

function callScript(r, bank) {
  return `This is RaktSetu. ${groupWord(r.bloodGroup)} ${COMPONENT.en[r.component]} needed at ${bank.hospitalName} before ${fmt(r.deadline)}. The request is verified by the blood bank. Press 1 if you can donate. Press 2 if you cannot.`;
}

const escapeXml = (s) => s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]);

/** Place a call. Returns { ok, providerId }. Never throws. */
async function placeCall({ to, lang, request, bank, token }) {
  const text = callScript(request, bank);
  const entry = { channel: 'call', to, text: `📞 ${text}`, provider: config.calls.provider };
  try {
    if (config.calls.provider === 'twilio' && isRealIndianMobile(to)) {
      const { twilioSid: sid, twilioToken: auth, twilioFrom: from } = config.sms;
      if (!config.calls.publicApiUrl) throw new Error('PUBLIC_API_URL is not set, so Twilio cannot send the key press back');
      const action = `${config.calls.publicApiUrl}/api/v1/voice/twilio/${token}`;
      const audioKn = process.env.CALL_AUDIO_KN_URL;
      const prompt = lang === 'kn' && audioKn ? `<Play>${escapeXml(audioKn)}</Play>` : `<Say language="en-IN">${escapeXml(text)}</Say>`;
      const twiml = `<Response><Gather numDigits="1" timeout="8" action="${escapeXml(action)}" method="POST">${prompt}</Gather><Say language="en-IN">We did not get an answer. Goodbye.</Say></Response>`;
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Calls.json`, {
        method: 'POST',
        headers: { Authorization: 'Basic ' + Buffer.from(`${sid}:${auth}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ To: to, From: from, Twiml: twiml }),
      });
      if (!res.ok) throw new Error(`Twilio call ${res.status}: ${await res.text()}`);
      const json = await res.json();
      entry.ok = true;
      logMessage(entry);
      return { ok: true, providerId: json.sid };
    }
    console.log(`📞 CALL → ${to}\n   ${text}`);
    entry.ok = true;
    logMessage(entry);
    return { ok: true, providerId: `console-${Date.now()}` };
  } catch (err) {
    console.error(`Call to ${to} failed: ${err.message}`);
    entry.ok = false;
    entry.error = err.message;
    logMessage(entry);
    return { ok: false };
  }
}

module.exports = { placeCall, callScript };
