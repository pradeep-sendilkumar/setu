// OTP providers, with Twilio / MSG91 replies simulated (shapes from their official docs).
process.env.JWT_SECRET = 'test-secret';
process.env.TWILIO_SID = 'ACtest';
process.env.TWILIO_TOKEN = 'token';
process.env.TWILIO_VERIFY_SID = 'VAtest';
process.env.MSG91_AUTHKEY = 'authkey-test';
process.env.MSG91_OTP_TEMPLATE_ID = 'tmpl-test';
const test = require('node:test');
const assert = require('node:assert');
require('mongoose').set('bufferCommands', false); // message log can't save here; that's fine
const config = require('../src/config');
const { PROVIDERS, otpOptions } = require('../src/services/otp');
const provider = () => PROVIDERS[config.otp.provider];
const sendOtp = (phone, lang) => provider().send(phone, lang);
const checkOtp = (phone, code) => provider().check(phone, code);

const calls = [];
function mockFetch(handler) {
  global.fetch = async (url, opts = {}) => {
    calls.push({ url: String(url), opts });
    const { status = 200, json } = handler(String(url), opts);
    return { ok: status >= 200 && status < 300, status, json: async () => json, text: async () => JSON.stringify(json) };
  };
}

test('Twilio Verify: sends with To + Channel=sms, approves only status "approved"', async () => {
  config.otp.provider = 'twilio_verify';
  calls.length = 0;
  mockFetch((url, opts) => {
    if (url.endsWith('/Verifications')) return { status: 201, json: { status: 'pending' } };
    const code = new URLSearchParams(opts.body).get('Code');
    return { json: { status: code === '123456' ? 'approved' : 'pending' } };
  });
  const sent = await sendOtp('+919876543210', 'en');
  assert.strictEqual(sent.code, null, 'the code is never returned with a real provider');
  assert.strictEqual(calls[0].url, 'https://verify.twilio.com/v2/Services/VAtest/Verifications');
  const body = new URLSearchParams(calls[0].opts.body);
  assert.strictEqual(body.get('To'), '+919876543210');
  assert.strictEqual(body.get('Channel'), 'sms');
  assert.match(calls[0].opts.headers.Authorization, /^Basic /);
  assert.deepStrictEqual(await checkOtp('+919876543210', '123456'), { ok: true });
  assert.strictEqual((await checkOtp('+919876543210', '000000')).ok, false);
  assert.ok(calls[1].url.endsWith('/VerificationCheck'));
});

test('Twilio Verify: 404 means expired or already used; other errors are reported', async () => {
  config.otp.provider = 'twilio_verify';
  mockFetch(() => ({ status: 404, json: { message: 'not found' } }));
  assert.match((await checkOtp('+919876543210', '123456')).reason, /expired/);
  mockFetch(() => ({ status: 500, json: {} }));
  await assert.rejects(sendOtp('+919876543210'), (e) => e.status === 502);
});

test('MSG91: send with template_id + mobile (no +) + authkey header; type decides', async () => {
  config.otp.provider = 'msg91';
  calls.length = 0;
  mockFetch((url) => {
    if (url.includes('/otp/verify')) return { json: new URL(url).searchParams.get('otp') === '654321' ? { type: 'success', message: 'OTP verified success' } : { type: 'error', message: 'OTP not match' } };
    return { json: { type: 'success', request_id: 'abc' } };
  });
  const sent = await sendOtp('+919876543210', 'kn');
  assert.strictEqual(sent.code, null);
  const u = new URL(calls[0].url);
  assert.strictEqual(u.origin + u.pathname, 'https://control.msg91.com/api/v5/otp');
  assert.strictEqual(u.searchParams.get('mobile'), '919876543210');
  assert.strictEqual(u.searchParams.get('template_id'), 'tmpl-test');
  assert.strictEqual(u.searchParams.get('otp_length'), '6');
  assert.strictEqual(u.searchParams.get('unicode'), '1', 'Kannada template');
  assert.strictEqual(calls[0].opts.headers.authkey, 'authkey-test');
  assert.deepStrictEqual(await checkOtp('+919876543210', '654321'), { ok: true });
  assert.deepStrictEqual(await checkOtp('+919876543210', '111111'), { ok: false, reason: 'Wrong OTP.' });
});

test('MSG91: expired OTP and failed send', async () => {
  config.otp.provider = 'msg91';
  mockFetch(() => ({ json: { type: 'error', message: 'OTP expired' } }));
  assert.match((await checkOtp('+919876543210', '111111')).reason, /expired/);
  await assert.rejects(sendOtp('+919876543210'), (e) => e.status === 502);
});

test('Options: demo and real offered together in demo mode; only real when demo is off', () => {
  config.otp.provider = 'twilio_verify';
  config.otpDemo = true;
  assert.deepStrictEqual(otpOptions(), { demo: true, real: true, realProvider: 'twilio_verify' });
  config.otpDemo = false;
  assert.deepStrictEqual(otpOptions(), { demo: false, real: true, realProvider: 'twilio_verify' });
  config.otp.provider = 'local';
  assert.deepStrictEqual(otpOptions(), { demo: true, real: false, realProvider: null });
});
