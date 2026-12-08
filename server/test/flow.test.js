// End-to-end tests of the whole flow against a real MongoDB.
// They run only when MONGO_TEST_URI is set, e.g.
//   MONGO_TEST_URI=mongodb://127.0.0.1:27017/raktsetu_test npm test
// They wipe that test database, so never point it at your real one.
process.env.OTP_DEMO = 'true';
process.env.DEMO_AUTORESPOND = 'false';
process.env.BATCH_WAIT_SEC = '3600';
process.env.CALLS_ENABLED = 'true';
process.env.CALL_AFTER_SEC = '3600';
process.env.AI_ENABLED = 'false';
process.env.JWT_SECRET = 'test-secret';

const test = require('node:test');
const assert = require('node:assert');
const uri = process.env.MONGO_TEST_URI;
const skip = !uri && 'set MONGO_TEST_URI to run';

async function setup(t) {
  const mongoose = require('mongoose');
  const http = require('http');
  const createApp = require('../src/app');
  const models = require('../src/models');
  assert.ok(/test/i.test(uri), 'MONGO_TEST_URI must contain "test" so it is never your real database');
  if (mongoose.connection.readyState !== 1) await mongoose.connect(uri);
  const { User, BloodBank, Request, Alert, Donation, Otp, Counter, Chat, MessageLog, Lock } = models;
  await Promise.all([User, BloodBank, Request, Alert, Donation, Otp, Counter, Chat, MessageLog, Lock].map((m) => m.deleteMany({})));
  await Promise.all([User, BloodBank, Alert, Chat].map((m) => m.syncIndexes()));

  const server = http.createServer(createApp()).listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  t.after(() => server.close());

  const call = async (method, path, body, token) => {
    const res = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json();
    if (!res.ok) throw Object.assign(new Error(`${method} ${path} → ${res.status} ${JSON.stringify(json)}`), { status: res.status, body: json });
    return json;
  };
  const login = async (phone) => {
    const { demoCode } = await call('POST', '/auth/otp/send', { phone });
    return (await call('POST', '/auth/otp/verify', { phone, code: demoCode })).token;
  };

  const bank = await BloodBank.create({ name: 'Test Blood Centre', hospitalName: 'Test Hospital', type: 'Government', taluk: 'Mandya', location: { type: 'Point', coordinates: [76.8955, 12.5205] } });
  const otherBank = await BloodBank.create({ name: 'Other Centre', hospitalName: 'Other Hospital', taluk: 'Maddur', location: { type: 'Point', coordinates: [77.043, 12.5843] } });
  await User.create({ phone: '+919000000001', name: 'Staff', role: 'staff', bloodBank: bank._id });
  await User.create({ phone: '+919000000002', name: 'Other staff', role: 'staff', bloodBank: otherBank._id });
  return { ...models, call, login, bank, otherBank };
}

const at = (km) => [76.8955 + km / 108.5, 12.5205]; // ~km east of the hospital
const mk = (i, km, group = 'B+', extra = {}, verification = { status: 'verified' }) => ({
  phone: `+91555000${String(i).padStart(4, '0')}`, name: `Donor ${i}`, sex: 'M', demo: true,
  donor: { code: `T${i}`, bloodGroup: group, taluk: 'Mandya', location: { type: 'Point', coordinates: at(km) }, available: true, consentAt: new Date(), verification, ...extra },
});

test('request → verify → rings → accept → fulfil → no-show → backup → donate', { skip }, async (t) => {
  const { call, login, bank, User, Alert, Request, Donation } = await setup(t);
  const matcher = require('../src/services/matcher');

  await User.insertMany([
    ...[1, 2, 3, 4, 5, 6].map((i) => mk(i, 0.5 + i * 0.3)), // 6 verified in ring 1
    mk(7, 5), mk(8, 6), // ring 2
    mk(9, 1, 'A+'), // wrong group
    mk(10, 1, 'B+', { available: false }), // unavailable
    mk(11, 1, 'B+', { lastDonationAt: new Date(Date.now() - 10 * 86400000), lastDonationComponent: 'whole_blood' }), // too recent
    mk(12, 0.4, 'B+', {}, { status: 'pending' }), // not verified yet: never alerted for a normal group
  ]);

  const patient = await login('9876500001');
  const deadline = new Date(Date.now() + 6 * 3600 * 1000).toISOString();
  const created = await call('POST', '/requests', { patient: { name: 'Test Patient', age: 30, sex: 'F' }, bloodBank: String(bank._id), bloodGroup: 'B+', component: 'packed_red_cells', units: 2, deadline, requisitionNo: 'IP-1' }, patient);
  assert.strictEqual(created.status, 'pending_verification');

  const staff = await login('9000000001');
  await call('POST', `/staff/requests/${created.id}/verify`, { checks: ['Requisition form', 'Ward'] }, staff);
  let alerts = await Alert.find({ request: created.id }).populate('donor');
  assert.strictEqual(alerts.length, 5, 'first batch is 5 donors');
  const alertedCodes = alerts.map((a) => a.donor.donor.code);
  for (const bad of ['T9', 'T10', 'T11', 'T12']) assert.ok(!alertedCodes.includes(bad), `${bad} must not be alerted`);
  assert.ok(alerts.every((a) => a.call.status === 'scheduled'), 'an automatic call is scheduled for every alert');

  await Request.updateOne({ _id: created.id }, { 'search.nextBatchAt': new Date() });
  await matcher.runBatch(created.id);
  await Request.updateOne({ _id: created.id }, { 'search.nextBatchAt': new Date() });
  await matcher.runBatch(created.id);
  alerts = await Alert.find({ request: created.id }).sort({ createdAt: 1 });
  assert.strictEqual(alerts.length, 8);

  // Donor 1 answers in the app; donor 3 doesn't answer, gets the call and presses 1
  assert.strictEqual((await call('POST', `/r/${alerts[0].token}`, { action: 'accept' })).outcome, 'accepted');
  assert.strictEqual((await Alert.findById(alerts[0]._id)).call.status, 'cancelled', 'answering cancels the call');
  await call('POST', `/r/${alerts[1].token}`, { action: 'decline' });
  await Alert.updateOne({ _id: alerts[2]._id }, { 'call.dueAt': new Date(Date.now() - 1000) });
  await Request.updateOne({ _id: created.id }, { emergency: true }); // so the night rule never skips it during the test
  await matcher.processCalls();
  assert.strictEqual((await Alert.findById(alerts[2]._id)).call.status, 'calling');
  assert.strictEqual((await matcher.handleCallKey(alerts[2].token, '1')).outcome, 'accepted');
  const a2 = await Alert.findById(alerts[2]._id);
  assert.strictEqual(a2.call.status, 'yes');
  assert.strictEqual(a2.respondedVia, 'call');

  assert.strictEqual((await call('POST', `/r/${alerts[3].token}`, { action: 'accept' })).outcome, 'backup');
  let req = await Request.findById(created.id);
  assert.strictEqual(req.status, 'fulfilled');
  assert.strictEqual((await call('POST', `/r/${alerts[4].token}`, { action: 'accept' })).outcome, 'not_needed');

  const view = await call('GET', `/requests/${created.id}`, null, patient);
  assert.ok(!JSON.stringify(view).includes('+91555'), 'patient never sees donor numbers');

  const { rows: arrivals } = await call('GET', '/staff/arrivals', null, staff);
  assert.ok(arrivals.every((a) => a.eta === null || a.eta.minutes > 0), 'travel time estimate for each donor');
  const primary = arrivals.find((a) => a.role === 'primary');
  await call('POST', `/staff/alerts/${primary.id}/release`, { arrival: 'no_show' }, staff);
  assert.strictEqual((await Alert.findById(alerts[3]._id)).role, 'primary', 'backup promoted');
  req = await Request.findById(created.id);
  assert.strictEqual(req.status, 'searching');

  const expected = await Alert.find({ request: created.id, role: 'primary', arrival: 'expected' });
  assert.strictEqual(expected.length, 2);
  for (const a of expected) await call('POST', `/staff/alerts/${a._id}/confirm`, { method: 'whole_blood' }, staff);
  req = await Request.findById(created.id);
  assert.strictEqual(req.status, 'completed');
  assert.strictEqual(await Donation.countDocuments(), 2);
});

test('rare group uses unverified donors only as a last resort', { skip }, async (t) => {
  const { call, login, bank, User, Alert, Request } = await setup(t);
  const matcher = require('../src/services/matcher');
  await User.insertMany([mk(21, 2, 'O-'), mk(22, 3, 'O-', {}, { status: 'pending' })]);
  const patient = await login('9876500011');
  const staff = await login('9000000001');
  const r = await call('POST', '/requests', { patient: { name: 'P', age: 40, sex: 'M' }, bloodBank: String(bank._id), bloodGroup: 'O-', component: 'packed_red_cells', units: 1, deadline: new Date(Date.now() + 5 * 3600 * 1000).toISOString(), requisitionNo: 'IP-2' }, patient);
  await call('POST', `/staff/requests/${r.id}/verify`, { checks: ['Requisition form', 'Ward'] }, staff);
  let alerts = await Alert.find({ request: r.id }).populate('donor');
  assert.deepStrictEqual(alerts.map((a) => a.donor.donor.code), ['T21'], 'verified donor first');
  await Request.updateOne({ _id: r.id }, { 'search.nextBatchAt': new Date() });
  await matcher.runBatch(r.id);
  alerts = await Alert.find({ request: r.id }).sort({ createdAt: 1 }).populate('donor');
  assert.strictEqual(alerts.length, 2);
  assert.strictEqual(alerts[1].donor.donor.code, 'T22');
  assert.strictEqual(alerts[1].unverifiedDonor, true);
});

test('donor registers → books check-up → staff verify with tested group → chatbot', { skip }, async (t) => {
  const { call, login, bank, User } = await setup(t);

  // Outside Mandya is refused
  const donor = await login('9876500021');
  await assert.rejects(
    call('PUT', '/me/donor', { name: 'Asha K', sex: 'F', bloodGroup: 'A+', taluk: 'Mandya', location: { lat: 12.2958, lng: 76.6394 }, preScreenOk: true, consent: true }, donor),
    (e) => e.status === 400
  );
  let me = await call('PUT', '/me/donor', { name: 'Asha K', sex: 'F', bloodGroup: 'A+', taluk: 'Mandya', preScreenOk: true, consent: true }, donor);
  assert.strictEqual(me.donor.verification.status, 'pending');

  // Book the first free slot tomorrow
  const days = await call('GET', '/me/checkup/days', null, donor);
  const slots = await call('GET', `/me/checkup/slots?bank=${bank._id}&date=${days[1]}`, null, donor);
  assert.ok(slots.length > 0);
  me = await call('POST', '/me/donor/checkup', { bloodBank: String(bank._id), at: slots[0] }, donor);
  assert.strictEqual(me.donor.verification.status, 'scheduled');

  // Staff of another blood bank can't verify; their own can, and the tested group replaces A+
  const other = await login('9000000002');
  await assert.rejects(call('POST', `/staff/donors/${me.id}/verify`, { testedGroup: 'B+', fit: true }, other), (e) => e.status === 403);
  const staff = await login('9000000001');
  const list = await call('GET', `/staff/checkups?date=${days[1]}`, null, staff);
  assert.ok(list.rows.some((d) => String(d.id) === String(me.id)));
  const v = await call('POST', `/staff/donors/${me.id}/verify`, { testedGroup: 'B+', fit: true }, staff);
  assert.deepStrictEqual(v.changedGroup, { from: 'A+', to: 'B+' });
  const saved = await User.findById(me.id);
  assert.strictEqual(saved.donor.bloodGroup, 'B+');
  assert.strictEqual(saved.donor.verification.status, 'verified');

  // Not eligible needs a reason and a re-check date
  await assert.rejects(call('POST', `/staff/donors/${me.id}/verify`, { testedGroup: 'B+', fit: false }, staff), (e) => e.status === 400);

  // Chatbot (English replies for this check)
  await call('PATCH', '/me', { lang: 'en' }, donor);
  let chat = await call('GET', '/assistant', null, donor);
  assert.ok(chat.messages.length >= 1, 'welcome message');
  chat = await call('POST', '/assistant', { text: 'am I verified?', mode: 'demo' }, donor);
  assert.match(chat.messages.at(-1).text, /verified donor/);
  chat = await call('POST', '/assistant', { text: 'I am travelling this week', mode: 'demo' }, donor);
  assert.strictEqual((await User.findById(me.id)).donor.available, false);
  chat = await call('POST', '/assistant', { text: 'I have fever', mode: 'demo' }, donor);
  assert.match(chat.messages.at(-1).text, /can't give medical advice/);
  // The bot keeps answering: there is no staff hand-over
  chat = await call('POST', '/assistant', { text: 'am I verified?', mode: 'demo' }, donor);
  assert.match(chat.messages.at(-1).text, /verified donor/);
});

test('walk-in donor registered and verified at the counter', { skip }, async (t) => {
  const { call, login, User } = await setup(t);
  const staff = await login('9000000001');
  const { demoCode } = await call('POST', '/staff/donors/walkin/otp', { phone: '9876500031' }, staff);
  const r = await call('POST', '/staff/donors/walkin', { phone: '9876500031', code: demoCode, name: 'Ravi K', sex: 'M', taluk: 'Maddur', testedGroup: 'O+', fit: true, consent: true }, staff);
  assert.strictEqual(r.donor.verification.status, 'verified');
  const u = await User.findOne({ phone: '+919876500031' });
  assert.strictEqual(u.donor.joinedVia, 'blood_bank_counter');
  assert.strictEqual(u.donor.bloodGroup, 'O+');
});

test.after(async () => {
  if (uri) await require('mongoose').disconnect();
});
