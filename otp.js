// One-time passwords for login and for registering donors at the counter.
//
// OTP_PROVIDER decides who creates, sends and checks the code:
//   local          RaktSetu makes the code and sends it with SMS_PROVIDER (console = printed
//                  in the server terminal; in demo mode it's also shown on screen)
//   twilio_verify  Twilio Verify sends a real SMS and checks the code
//                  (needs TWILIO_SID, TWILIO_TOKEN, TWILIO_VERIFY_SID)
//   msg91          MSG91 OTP API sends a real SMS and checks the code; India-focused, needs a
//                  DLT-approved OTP template (needs MSG91_AUTHKEY, MSG91_OTP_TEMPLATE_ID)
const crypto = require('crypto');
const { Otp } = require('../models');
const config = require('../config');
const { sendSms, logMessage } = require('./sms');
const { message } = require('./messages');

const TTL_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const hash = (phone, code) => crypto.createHmac('sha256', config.jwtSecret).update(`${phone}:${code}`).digest('hex');
const providerError = (msg) => Object.assign(new Error(msg), { status: 502 });

// ---------------------------------------------------------------- local (default)
const local = {
  async send(phone, lang) {
    const code = String(crypto.randomInt(100000, 1000000));
    await Otp.deleteMany({ phone });
    await Otp.create({ phone, provider: 'local', codeHash: hash(phone, code), expiresAt: new Date(Date.now() + TTL_MS) });
    await sendSms(phone, message('otp', lang, { code }));
    return { code };
  },
  async check(phone, code) {
    const otp = await Otp.findOne({ phone, provider: 'local', expiresAt: { $gt: new Date() } });
    if (!otp) return { ok: false, reason: 'OTP expired. Please request a new one.' };
    if (otp.attempts >= MAX_ATTEMPTS) return { ok: false, reason: 'Too many wrong attempts. Please request a new OTP.' };
    const a = Buffer.from(otp.codeHash);
    const b = Buffer.from(hash(phone, String(code)));
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      otp.attempts += 1;
      await otp.save();
      return { ok: false, reason: 'Wrong OTP.' };
    }
    await otp.deleteOne();
    return { ok: true };
  },
};

// ---------------------------------------------------------------- Twilio Verify
// POST /v2/Services/{ServiceSid}/Verifications      To, Channel=sms
// POST /v2/Services/{ServiceSid}/VerificationCheck  To, Code  → status "approved" when correct;
// 404 once the verification has expired (10 min), been approved, or hit max attempts.
const twilioVerify = {
  async call(path, body) {
    const { twilioSid: sid, twilioToken: token } = config.sms;
    return fetch(`https://verify.twilio.com/v2/Services/${config.otp.twilioVerifySid}/${path}`, {
      method: 'POST',
      headers: { Authorization: 'Basic ' + Buffer.from(`${sid}:${token}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body),
    });
  },
  async send(phone, lang) {
    // Only To and Channel: a Twilio trial accepts no other parameters (fixed message template)
    const res = await this.call('Verifications', { To: phone, Channel: 'sms' });
    const ok = res.ok;
    const detail = ok ? '' : await res.text();
    logMessage({ channel: 'sms', to: phone, text: '(OTP message via Twilio Verify)', provider: 'twilio_verify', ok, error: ok ? undefined : detail.slice(0, 300) });
    if (!ok) {
      console.error(`Twilio Verify send failed (${res.status}): ${detail}`);
      throw providerError('Could not send the OTP. Please try again in a minute.');
    }
    return { code: null };
  },
  async check(phone, code) {
    const res = await this.call('VerificationCheck', { To: phone, Code: String(code) });
    if (res.status === 404) return { ok: false, reason: 'OTP expired or already used. Please request a new one.' };
    if (!res.ok) {
      console.error(`Twilio Verify check failed (${res.status}): ${await res.text()}`);
      throw providerError('Could not check the OTP. Please try again.');
    }
    const json = await res.json();
    if (json.status === 'approved') return { ok: true };
    if (json.status === 'max_attempts_reached') return { ok: false, reason: 'Too many wrong attempts. Please request a new OTP.' };
    return { ok: false, reason: 'Wrong OTP.' };
  },
};

// ---------------------------------------------------------------- MSG91 OTP API (v5)
// POST https://control.msg91.com/api/v5/otp?template_id&mobile&otp_length&otp_expiry  (header authkey)
// GET  https://control.msg91.com/api/v5/otp/verify?otp&mobile                          (header authkey)
// Both answer { type: "success" | "error", message }; a wrong OTP is still HTTP 200 with type "error".
const msg91 = {
  mobile: (phone) => phone.replace(/^\+/, ''), // +919876543210 → 919876543210
  async send(phone, lang) {
    const q = new URLSearchParams({ template_id: config.otp.msg91TemplateId, mobile: this.mobile(phone), otp_length: '6', otp_expiry: '5' });
    if (lang === 'kn') q.set('unicode', '1');
    const res = await fetch(`https://control.msg91.com/api/v5/otp?${q}`, { method: 'POST', headers: { authkey: config.otp.msg91AuthKey, 'Content-Type': 'application/json' }, body: '{}' });
    const json = await res.json().catch(() => ({}));
    const ok = res.ok && json.type === 'success';
    logMessage({ channel: 'sms', to: phone, text: '(OTP message via MSG91)', provider: 'msg91', ok, error: ok ? undefined : JSON.stringify(json).slice(0, 300) });
    if (!ok) {
      console.error(`MSG91 send failed (${res.status}): ${JSON.stringify(json)}`);
      throw providerError('Could not send the OTP. Please try again in a minute.');
    }
    return { code: null };
  },
  async check(phone, code) {
    const q = new URLSearchParams({ otp: String(code), mobile: this.mobile(phone) });
    const res = await fetch(`https://control.msg91.com/api/v5/otp/verify?${q}`, { headers: { authkey: config.otp.msg91AuthKey } });
    const json = await res.json().catch(() => ({}));
    if (res.status === 401) {
      console.error('MSG91: invalid authkey');
      throw providerError('Could not check the OTP. Please try again.');
    }
    if (json.type === 'success') return { ok: true };
    const msg = String(json.message || '');
    if (/expired/i.test(msg)) return { ok: false, reason: 'OTP expired. Please request a new one.' };
    return { ok: false, reason: 'Wrong OTP.' };
  },
};

const PROVIDERS = { local, twilio_verify: twilioVerify, msg91 };
const REAL_TTL_MS = 10 * 60 * 1000; // Twilio Verify and MSG91 codes live up to ~10 minutes

/** Which OTP options this server offers: the free demo code, real SMS, or both. */
function otpOptions() {
  const real = config.otp.provider !== 'local';
  return { demo: config.otpDemo || !real, real, realProvider: real ? config.otp.provider : null };
}

/**
 * Send an OTP. mode "demo" = free code made here (shown on screen in demo mode);
 * mode "real" = the configured SMS provider (uses credits). Without a mode: demo when
 * allowed, else real. Returns { code, mode } (code only for demo codes).
 */
async function sendOtp(phone, lang = 'en', mode) {
  const opts = otpOptions();
  const useReal = opts.real && (mode === 'real' || !opts.demo);
  if (!useReal) {
    const { code } = await local.send(phone, lang);
    return { code, mode: 'demo' };
  }
  const name = config.otp.provider;
  await PROVIDERS[name].send(phone, lang);
  await Otp.deleteMany({ phone });
  await Otp.create({ phone, provider: name, expiresAt: new Date(Date.now() + REAL_TTL_MS) });
  return { code: null, mode: 'real' };
}

/** Check an OTP with whoever sent it. Returns { ok } or { ok: false, reason }. */
async function checkOtp(phone, code) {
  const pending = await Otp.findOne({ phone, expiresAt: { $gt: new Date() } }).sort({ _id: -1 });
  if (!pending) return { ok: false, reason: 'OTP expired. Please request a new one.' };
  const p = PROVIDERS[pending.provider] || local;
  const result = await p.check(phone, code);
  if (result.ok && p !== local) await Otp.deleteMany({ phone });
  return result;
}

module.exports = { sendOtp, checkOtp, otpOptions, PROVIDERS };
