// Travel time for accepted donors: the free estimate, the road route (simulated) and the fallback.
process.env.JWT_SECRET = 'test-secret';
process.env.ORS_API_KEY = 'test-key';
const test = require('node:test');
const assert = require('node:assert');
const gemini = require('../src/services/gemini');
let reply;
const calls = [];
gemini.httpsFetch = async (url, opts) => { calls.push({ url, opts }); return reply(); };
const routing = require('../src/services/routing');

const maddur = [77.0441, 12.5847], mims = [76.8955, 12.5205];

test('estimate: straight line × 1.4 at 30 km/h', async () => {
  const e = await routing.eta(maddur, mims, 'estimate');
  assert.strictEqual(e.source, 'estimate');
  assert.ok(e.km > 20 && e.km < 26, `~22 km, got ${e.km}`);
  assert.ok(e.minutes > 40 && e.minutes < 52);
  assert.strictEqual(calls.length, 0, 'no API call');
});

test('road: OpenRouteService request format, result and cache', async () => {
  reply = () => ({ ok: true, status: 200, json: async () => ({ features: [{ properties: { summary: { distance: 19840, duration: 1710 } }, geometry: { coordinates: [maddur, [76.97, 12.55], mims] } }] }) });
  const r = await routing.eta(maddur, mims, 'road');
  assert.deepStrictEqual({ km: r.km, minutes: r.minutes, source: r.source }, { km: 19.8, minutes: 29, source: 'road' });
  assert.deepStrictEqual(r.line[0], [12.5847, 77.0441], 'map points are [lat, lng]');
  assert.strictEqual(calls[0].url, 'https://api.openrouteservice.org/v2/directions/driving-car/geojson');
  assert.strictEqual(calls[0].opts.headers.Authorization, 'test-key');
  assert.deepStrictEqual(JSON.parse(calls[0].opts.body), { coordinates: [maddur, mims] });
  await routing.eta(maddur, mims, 'road');
  assert.strictEqual(calls.length, 1, 'second time comes from the cache');
});

test('road failure falls back to the estimate; missing locations give null', async () => {
  reply = () => ({ ok: false, status: 429, json: async () => ({ error: { message: 'Rate limit' } }) });
  const quiet = console.error; console.error = () => {};
  const r = await routing.eta([76.7, 12.4], mims, 'road');
  console.error = quiet;
  assert.strictEqual(r.source, 'estimate');
  assert.strictEqual(r.fallback, true);
  assert.strictEqual(await routing.eta(undefined, mims, 'road'), null);
});
