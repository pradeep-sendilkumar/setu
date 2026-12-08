// Real AI (Gemini): the request format, the tool loop and its safety rules, with Gemini's replies simulated.
process.env.JWT_SECRET = 'test-secret';
const test = require('node:test');
const assert = require('node:assert');
require('mongoose').set('bufferCommands', false);
const assistant = require('../src/services/assistant');
const gemini = require('../src/services/gemini');

/** A fake generate() that returns the given responses in order and records request bodies. */
function fakeGemini(responses) {
  const requests = [];
  const generate = async (body) => {
    requests.push(JSON.parse(JSON.stringify(body)));
    const r = responses.shift();
    if (r instanceof Error) throw r;
    return r;
  };
  return { requests, generate };
}
const text = (t) => ({ candidates: [{ content: { role: 'model', parts: [{ text: t }] }, finishReason: 'STOP' }] });
const call = (name, args, sig = 'sig1') => ({ candidates: [{ content: { role: 'model', parts: [{ functionCall: { name, args }, thoughtSignature: sig }] }, finishReason: 'STOP' }] });

test('history becomes alternating user/model contents that start with the person', () => {
  const c = assistant.toGeminiContents([
    { from: 'bot', text: 'Welcome!' },
    { from: 'user', text: 'hi' },
    { from: 'user', text: 'is O+ available?' },
    { from: 'bot', text: 'Yes, MIMS has 12 units.' },
    { from: 'bot', text: '' },
    { from: 'user', text: 'ok' },
  ]);
  assert.deepStrictEqual(c.map((m) => m.role), ['user', 'model', 'user']);
  assert.match(c[0].parts[0].text, /hi\n\nis O\+ available\?/);
  assert.strictEqual(c[1].parts[0].text, 'Yes, MIMS has 12 units.');
});

test('tools are sent as Gemini functionDeclarations without unsupported fields', () => {
  const decl = assistant.geminiTools()[0].functionDeclarations;
  assert.ok(decl.length >= 10);
  assert.ok(!JSON.stringify(decl).includes('additionalProperties'));
  assert.strictEqual(decl.find((d) => d.name === 'my_status').parameters, undefined, 'no empty parameter objects');
  assert.deepStrictEqual(decl.find((d) => d.name === 'blood_stock').parameters.required, ['blood_group']);
  assert.ok(!decl.some((d) => d.name === 'handoff_to_staff'), 'no staff hand-over');
});

test('a simple question: one request with system instruction, tools and who is asking', async () => {
  const g = fakeGemini([text('RaktSetu connects blood requests with verified donors in Mandya.')]);
  const out = await assistant.reply({ user: null, history: [{ from: 'user', text: 'What is RaktSetu?' }] }, g);
  assert.strictEqual(out.text, 'RaktSetu connects blood requests with verified donors in Mandya.');
  const req = g.requests[0];
  assert.match(req.systemInstruction.parts[0].text, /RaktSetu assistant/);
  assert.match(req.systemInstruction.parts[0].text, /visitor and is not logged in/);
  assert.deepStrictEqual(req.contents, [{ role: 'user', parts: [{ text: 'What is RaktSetu?' }] }]);
  assert.ok(req.tools[0].functionDeclarations.length >= 10);
});

test('tools need login: the model turn is passed back unchanged, then the function response', async () => {
  const g = fakeGemini([call('my_status', {}), text('Please log in at /login to see your status.')]);
  const out = await assistant.reply({ user: null, history: [{ from: 'user', text: 'am I verified?' }] }, g);
  assert.match(out.text, /log in/);
  const second = g.requests[1].contents;
  assert.deepStrictEqual(second.map((m) => m.role), ['user', 'model', 'user']);
  assert.strictEqual(second[1].parts[0].thoughtSignature, 'sig1', 'thought signature kept');
  const fr = second[2].parts[0].functionResponse;
  assert.strictEqual(fr.name, 'my_status');
  assert.strictEqual(fr.response.error, 'login_required');
});



test("actions on alerts reject ids that are not the person's (checked before any database lookup)", async () => {
  const r = await assistant.runTool('answer_alert', { alert_id: 'not-an-id', answer: 'accept' }, { user: { _id: 'u1' } });
  assert.deepStrictEqual(r, { error: 'unknown_alert' });
  const r2 = await assistant.runTool('answer_alert', { alert_id: 'x', answer: 'maybe' }, { user: { _id: 'u1' } });
  assert.strictEqual(r2.error, 'failed');
});

test('blocked prompts, errors, free-limit and endless tool loops end with a safe reply', async () => {
  let g = fakeGemini([{ promptFeedback: { blockReason: 'SAFETY' } }]);
  let out = await assistant.reply({ user: null, history: [{ from: 'user', text: 'hello' }] }, g);
  assert.match(out.text, /Sorry/);
  g = fakeGemini([new Error('network down')]);
  out = await assistant.reply({ user: null, history: [{ from: 'user', text: 'hello' }], lang: 'kn' }, g);
  assert.match(out.text, /ಕ್ಷಮಿಸಿ/);
  assert.strictEqual(out.failed, true);
  g = fakeGemini([new gemini.GeminiError(429, 'quota', 'quota')]);
  out = await assistant.reply({ user: null, history: [{ from: 'user', text: 'hello' }] }, g);
  assert.match(out.text, /free limit/);
  g = fakeGemini(Array.from({ length: 6 }, () => call('my_status', {})));
  out = await assistant.reply({ user: null, history: [{ from: 'user', text: 'loop' }] }, g);
  assert.strictEqual(g.requests.length, 5, 'stops after 5 tool rounds');
  assert.match(out.text, /Sorry/);
});

test('gemini.generate sends the AI Studio request format and maps errors', async () => {
  let seen;
  const ok = async (url, opts) => {
    seen = { url, opts };
    return { ok: true, status: 200, json: async () => text('hi') };
  };
  const data = await gemini.generate({ contents: [] }, { fetchImpl: ok, apiKey: 'KEY', model: 'gemini-flash-latest' });
  assert.strictEqual(data.candidates[0].content.parts[0].text, 'hi');
  assert.strictEqual(seen.url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent');
  assert.strictEqual(seen.opts.method, 'POST');
  assert.strictEqual(seen.opts.headers['x-goog-api-key'], 'KEY');
  const fail = (status, message) => async () => ({ ok: false, status, json: async () => ({ error: { message } }) });
  await assert.rejects(gemini.generate({}, { fetchImpl: fail(429, 'Resource exhausted'), apiKey: 'K' }), (e) => e.reason === 'quota');
  await assert.rejects(gemini.generate({}, { fetchImpl: fail(400, 'API key not valid. Please pass a valid API key.'), apiKey: 'K' }), (e) => e.reason === 'bad_key');
  await assert.rejects(gemini.generate({}, { fetchImpl: ok, apiKey: '' }), (e) => e.reason === 'bad_key');
});

test('a busy main model falls back to the backup model once', async () => {
  const models = [];
  const fetchImpl = async (url) => {
    models.push(url.match(/models\/([^:]+):/)[1]);
    return models.length <= 2
      ? { ok: false, status: 503, json: async () => ({ error: { message: 'high demand' } }) }
      : { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: 'hi' }] } }] }) };
  };
  const data = await gemini.generateWithFallback({}, { fetchImpl, apiKey: 'K', model: 'main-model', fallbackModel: 'backup-model', noWait: true });
  assert.strictEqual(data.candidates[0].content.parts[0].text, 'hi');
  assert.deepStrictEqual(models, ['main-model', 'main-model', 'backup-model']);
});
