const config = require('../config');
const { MessageLog } = require('../models');

// Seeded demo donors use +91 5xxxxxxxxx numbers, which no Indian mobile uses:
// never send those to a real provider.
const isRealIndianMobile = (to) => /^\+91[6-9]\d{9}$/.test(to);

/** Save a sent message in the shared log (all servers see it). Never throws. */
async function logMessage(entry) {
  try {
    await MessageLog.create(entry);
  } catch (err) {
    console.error('Message log failed:', err.message);
  }
}

async function sendSms(to, text) {
  const entry = { channel: 'sms', to, text, provider: config.sms.provider };
  try {
    if (config.sms.provider === 'twilio' && isRealIndianMobile(to)) {
      const { twilioSid: sid, twilioToken: token, twilioFrom: from } = config.sms;
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
        method: 'POST',
        headers: { Authorization: 'Basic ' + Buffer.from(`${sid}:${token}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ To: to, From: from, Body: text }),
      });
      if (!res.ok) throw new Error(`Twilio ${res.status}: ${await res.text()}`);
    } else {
      console.log(`📱 SMS → ${to}\n   ${text.replace(/\n/g, '\n   ')}`);
    }
    entry.ok = true;
  } catch (err) {
    // An SMS failure must never break the donor search
    console.error(`SMS to ${to} failed: ${err.message}`);
    entry.ok = false;
    entry.error = err.message;
  }
  logMessage(entry);
  return entry;
}

module.exports = { sendSms, logMessage, isRealIndianMobile };
