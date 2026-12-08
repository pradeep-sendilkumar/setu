// Requisition slip reading: the Gemini request and the safety checks on what comes back.
process.env.JWT_SECRET = 'test-secret';
const test = require('node:test');
const assert = require('node:assert');
require('mongoose').set('bufferCommands', false);
const requisition = require('../src/services/requisition');

const banks = [{ id: 'a'.repeat(24), name: 'MIMS Blood Centre', hospitalName: 'MIMS Hospital, Mandya', taluk: 'Mandya' }];
const reply = (obj) => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] });
const tomorrow9 = () => {
  const d = new Date(Date.now() + 5.5 * 3600e3 + 86400e3);
  return `${d.toISOString().slice(0, 10)}T09:00`;
};

test('sends the photo with a JSON schema and returns only valid fields', async () => {
  let sent;
  const generate = async (body) => {
    sent = body;
    return reply({ is_requisition: true, patient_name: 'Lakshmamma R', age: 58, sex: 'F', blood_bank_id: 'a'.repeat(24), blood_group: 'B+', component: 'packed_red_cells', units: 2, needed_by: tomorrow9(), emergency: false, reason: 'Surgery' });
  };
  const out = await requisition.readSlip({ mimeType: 'image/jpeg', data: 'x'.repeat(200) }, { generate, banks });
  assert.deepStrictEqual(sent.contents[0].parts[0], { inlineData: { mimeType: 'image/jpeg', data: 'x'.repeat(200) } });
  assert.strictEqual(sent.generationConfig.responseMimeType, 'application/json');
  assert.deepStrictEqual(sent.generationConfig.responseSchema.properties.blood_bank_id.enum, ['a'.repeat(24)]);
  assert.strictEqual(out.isRequisition, true);
  assert.strictEqual(out.fields.bloodGroup, 'B+');
  assert.strictEqual(out.fields.units, 2);
  assert.strictEqual(out.fields.bloodBank, 'a'.repeat(24));
  assert.match(out.fields.deadline, /T03:30:00.000Z$/, '9:00 India time');
  assert.deepStrictEqual(out.warnings, []);
});

test('drops impossible values and warns instead of guessing', () => {
  const out = requisition.clean({ is_requisition: true, age: 400, blood_group: 'Z+', units: 50, blood_bank_id: 'not-listed', hospital_name: 'Some Other Hospital', needed_by: '2020-01-01T09:00' }, banks);
  assert.deepStrictEqual(out.fields, {});
  assert.deepStrictEqual(out.warnings.sort(), ['deadline_past', 'hospital_not_listed', 'no_group']);
});

test('a photo that is not a slip, or an unreadable answer, fills nothing', async () => {
  let out = await requisition.readSlip({ mimeType: 'image/png', data: 'x'.repeat(200) }, { banks, generate: async () => reply({ is_requisition: false, emergency: false }) });
  assert.strictEqual(out.isRequisition, false);
  out = await requisition.readSlip({ mimeType: 'image/png', data: 'x'.repeat(200) }, { banks, generate: async () => ({ candidates: [{ content: { parts: [{ text: 'not json' }] } }] }) });
  assert.deepStrictEqual(out.fields, {});
});

test('only small jpeg/png/webp images are accepted', () => {
  assert.throws(() => requisition.imageSchema.parse({ mimeType: 'application/pdf', data: 'x'.repeat(200) }));
  assert.throws(() => requisition.imageSchema.parse({ mimeType: 'image/jpeg', data: '<script>'.repeat(30) }));
  assert.ok(requisition.imageSchema.parse({ mimeType: 'image/jpeg', data: 'QUJD'.repeat(50) }));
});
