// Pure rule tests: no database needed.
const test = require('node:test');
const assert = require('node:assert');
const { compatibleDonorGroups } = require('../src/services/compat');
const { nextEligibleDate, isEligibleNow } = require('../src/services/eligibility');
const { normalizePhone } = require('../src/util');
const { message } = require('../src/services/messages');
const { ringsFor, ringBounds, ringLabel, DISTRICT } = require('../src/services/matcher');

const DAY = 86400000;

test('Bombay patients only match Bombay donors, for every component', () => {
  for (const c of ['whole_blood', 'packed_red_cells', 'platelets', 'plasma']) {
    assert.deepStrictEqual(compatibleDonorGroups('Oh', c), ['Oh']);
  }
});

test('O− donors can give red cells to anyone (but are never Bombay-compatible)', () => {
  for (const g of ['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-']) {
    assert.ok(compatibleDonorGroups(g, 'packed_red_cells').includes('O-'), g);
  }
});

test('Rh-negative patients never get Rh-positive red cells or platelets', () => {
  for (const g of ['A-', 'B-', 'O-', 'AB-']) {
    for (const c of ['packed_red_cells', 'whole_blood', 'platelets']) {
      assert.ok(compatibleDonorGroups(g, c).every((d) => d.endsWith('-')), `${g} ${c}`);
    }
  }
});

test('Plasma is reversed: AB plasma suits everyone, O plasma only O', () => {
  assert.ok(compatibleDonorGroups('O+', 'plasma').includes('AB+'));
  assert.deepStrictEqual(compatibleDonorGroups('AB+', 'plasma'), ['AB-', 'AB+']);
});

test('Whole blood keeps the same ABO group', () => {
  assert.deepStrictEqual(compatibleDonorGroups('B+', 'whole_blood'), ['B+', 'B-']);
});

test('90-day gap for men, 120 for women after whole blood', () => {
  const last = new Date('2026-09-01T00:00:00Z');
  const man = { sex: 'M', donor: { lastDonationAt: last, lastDonationComponent: 'whole_blood' } };
  const woman = { sex: 'F', donor: { lastDonationAt: last, lastDonationComponent: 'whole_blood' } };
  assert.strictEqual(nextEligibleDate(man).getTime(), last.getTime() + 90 * DAY);
  assert.strictEqual(nextEligibleDate(woman).getTime(), last.getTime() + 120 * DAY);
  assert.ok(!isEligibleNow(man, 'whole_blood', new Date(last.getTime() + 89 * DAY)));
  assert.ok(isEligibleNow(man, 'whole_blood', new Date(last.getTime() + 90 * DAY)));
});

test('Never donated means eligible now', () => {
  assert.strictEqual(nextEligibleDate({ sex: 'F', donor: {} }), null);
});

test('Platelet donors can give platelets sooner than whole blood', () => {
  const last = new Date('2026-11-01T00:00:00Z');
  const u = { sex: 'M', donor: { lastDonationAt: last, lastDonationComponent: 'platelets', plateletDonor: true } };
  assert.ok(nextEligibleDate(u, 'platelets') < nextEligibleDate({ ...u, donor: { ...u.donor, lastDonationComponent: 'whole_blood' } }, 'whole_blood'));
});

test('Rings: normal groups widen 3 → 8 → 15 km → district; rare groups go to the district at once', () => {
  assert.deepStrictEqual(ringsFor({ bloodGroup: 'B+' }), [3, 8, 15, DISTRICT]);
  assert.deepStrictEqual(ringsFor({ bloodGroup: 'O-' }), [DISTRICT]);
  assert.deepStrictEqual(ringsFor({ bloodGroup: 'Oh' }), [DISTRICT]);
  const rings = ringsFor({ bloodGroup: 'A+' });
  assert.deepStrictEqual(ringBounds(rings, 1), { minKm: 3, maxKm: 8 });
  assert.deepStrictEqual(ringBounds(rings, 3), { minKm: 15, maxKm: null });
  assert.strictEqual(ringLabel(rings, 0), '0–3 km');
});

test('Indian mobile numbers are normalised; others rejected', () => {
  assert.strictEqual(normalizePhone('98450 12345'), '+919845012345');
  assert.strictEqual(normalizePhone('+91 98450-12345'), '+919845012345');
  assert.strictEqual(normalizePhone('09845012345'), '+919845012345');
  assert.strictEqual(normalizePhone('12345'), null);
  assert.strictEqual(normalizePhone('5550000001'), null); // not a mobile series
});

test('Alert SMS in Kannada fits in 3 Unicode SMS parts and mentions no money', () => {
  const r = { bloodGroup: 'B+', component: 'platelets', deadline: new Date('2026-12-04T04:30:00Z') };
  const bank = { hospitalName: 'MIMS Hospital, Mandya', name: 'MIMS Blood Centre' };
  const kn = message('alert', 'kn', { r, bank, token: 'abc123def456' });
  const en = message('alert', 'en', { r, bank, token: 'abc123def456' });
  assert.ok(kn.length <= 3 * 67, `Kannada alert is ${kn.length} chars`);
  assert.match(en, /never asks for money/);
  assert.match(kn, /ಹಣ ಕೇಳುವುದಿಲ್ಲ/);
});

test('Service area: all Mandya taluks are inside; Bengaluru, Mysuru city and Hassan are outside', () => {
  const { inServiceArea, nearestTaluk, TALUK_CENTRES } = require('../src/util');
  for (const [t, [lng, lat]] of Object.entries(TALUK_CENTRES)) assert.ok(inServiceArea(lng, lat), t);
  assert.ok(!inServiceArea(77.5946, 12.9716), 'Bengaluru');
  assert.ok(!inServiceArea(76.6394, 12.2958), 'Mysuru city');
  assert.ok(!inServiceArea(76.1004, 13.0072), 'Hassan');
  assert.strictEqual(nearestTaluk(77.05, 12.58).taluk, 'Maddur');
});

test('Calls: emergency and rare groups are called sooner than normal requests', () => {
  const { callDelaySec } = require('../src/services/matcher');
  const normal = callDelaySec({ bloodGroup: 'B+', emergency: false });
  const rare = callDelaySec({ bloodGroup: 'O-', emergency: false });
  const emergency = callDelaySec({ bloodGroup: 'B+', emergency: true });
  assert.ok(emergency < rare && rare < normal, `${emergency} < ${rare} < ${normal}`);
  assert.strictEqual(normal, 300);
});

test('Calls: no calls between 22:00 and 06:00 India time', () => {
  const { isNight } = require('../src/services/matcher');
  assert.ok(isNight(new Date('2026-12-04T17:30:00Z'))); // 23:00 IST
  assert.ok(isNight(new Date('2026-12-04T23:30:00Z'))); // 05:00 IST
  assert.ok(!isNight(new Date('2026-12-04T04:30:00Z'))); // 10:00 IST
  assert.ok(!isNight(new Date('2026-12-04T15:30:00Z'))); // 21:00 IST
});

test('Chatbot rules understand English, Kannada and mixed messages', () => {
  const { parseText } = require('../src/services/intents');
  const cases = {
    yes: 'accept', 1: 'accept', 'I will come': 'accept', ಹೌದು: 'accept', 'ನಾನು ಬರುತ್ತೇನೆ': 'accept',
    no: 'decline', 2: 'decline', ಇಲ್ಲ: 'decline', "I can't come anymore": 'cant_come',
    'when can I donate again?': 'eligibility', 'I am travelling this week': 'availability_off', "I'm back": 'availability_on',
    'book a check-up': 'book_checkup', 'is O+ available near Maddur': 'stock', 'I need blood urgently': 'need_blood',
    'I have fever, can I donate?': 'medical', 'talk to staff': 'human', hi: 'greet', 'thank you': 'thanks',
  };
  for (const [text, intent] of Object.entries(cases)) assert.strictEqual(parseText(String(text)).intent, intent, String(text));
  const s = parseText('is O+ available near Maddur');
  assert.strictEqual(s.group, 'O+');
  assert.strictEqual(s.taluk, 'Maddur');
  assert.strictEqual(parseText('b negative in stock?').group, 'B-');
  assert.strictEqual(parseText('blah blah').confident, false);
});

test('Chat buttons carry their action and arguments', () => {
  const { parseButton } = require('../src/services/intents');
  assert.deepStrictEqual(parseButton('accept:abc123'), { action: 'accept', args: ['abc123'] });
  assert.deepStrictEqual(parseButton('slot:bank1|2026-12-05T04:30:00.000Z'), { action: 'slot', args: ['bank1', '2026-12-05T04:30:00.000Z'] });
});

test('Check-up slots run every 30 minutes in India time and the dates are YYYY-MM-DD', () => {
  const { daySlots, nextDays } = require('../src/services/checkups');
  const slots = daySlots({ checkupHours: { from: 9, to: 11 } }, '2026-12-05');
  assert.strictEqual(slots.length, 4);
  assert.strictEqual(slots[0].toISOString(), '2026-12-05T03:30:00.000Z'); // 09:00 IST
  const days = nextDays(3, new Date('2026-12-04T20:00:00Z')); // 01:30 IST on 5 Dec
  assert.deepStrictEqual(days, ['2026-12-05', '2026-12-06', '2026-12-07']);
});
