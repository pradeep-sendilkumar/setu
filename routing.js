// Travel time from a donor's registered location to the blood bank.
// Estimate (free, no key): straight line × 1.4 (roads wind) at 30 km/h average.
// Road (OpenRouteService, free key): the real driving route, distance and duration.
// Used only for donors who already accepted, never for searching, so the free limit lasts.
const config = require('../config');
const { httpsFetch } = require('./gemini');

const toRad = (d) => (d * Math.PI) / 180;
/** Straight-line km between [lng, lat] points. */
function straightKm([lng1, lat1], [lng2, lat2]) {
  const a = Math.sin(toRad(lat2 - lat1) / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(toRad(lng2 - lng1) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}

function estimate(from, to) {
  const km = straightKm(from, to) * 1.4;
  return { km: Math.round(km * 10) / 10, minutes: Math.max(2, Math.round((km / 30) * 60)), source: 'estimate', line: null };
}

const cache = new Map(); // "lng,lat>lng,lat" → { at, value }
const key = (from, to) => `${from.map((x) => x.toFixed(4)).join(',')}>${to.map((x) => x.toFixed(4)).join(',')}`;

/** Road route by OpenRouteService. Throws on error. */
async function road(from, to) {
  const k = key(from, to);
  const hit = cache.get(k);
  if (hit && Date.now() - hit.at < 6 * 3600 * 1000) return hit.value;
  const res = await httpsFetch('https://api.openrouteservice.org/v2/directions/driving-car/geojson', {
    method: 'POST',
    headers: { Authorization: config.routing.orsKey, 'Content-Type': 'application/json', Accept: 'application/geo+json, application/json' },
    body: JSON.stringify({ coordinates: [from, to] }),
    timeoutMs: 15_000,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`OpenRouteService ${res.status}: ${data?.error?.message || data?.error || 'error'}`);
  const f = data.features?.[0];
  const sum = f?.properties?.summary;
  if (!sum) throw new Error('OpenRouteService: no route');
  const value = {
    km: Math.round((sum.distance / 1000) * 10) / 10,
    minutes: Math.max(1, Math.round(sum.duration / 60)),
    source: 'road',
    // [lat, lng] points for the map, thinned to keep the reply small
    line: (f.geometry?.coordinates || []).filter((_, i, a) => i % Math.max(1, Math.floor(a.length / 150)) === 0 || i === a.length - 1).map(([lng, lat]) => [lat, lng]),
  };
  cache.set(k, { at: Date.now(), value });
  if (cache.size > 2000) cache.delete(cache.keys().next().value);
  return value;
}

/**
 * @param from, to  [lng, lat]
 * @param mode 'estimate' | 'road'   Road falls back to the estimate if the key is missing or the call fails.
 */
async function eta(from, to, mode = 'estimate') {
  if (!Array.isArray(from) || !Array.isArray(to)) return null;
  if (mode === 'road' && config.routing.enabled) {
    try {
      return await road(from, to);
    } catch (err) {
      console.error('Routing:', err.message);
      return { ...estimate(from, to), fallback: true };
    }
  }
  return estimate(from, to);
}

module.exports = { eta, estimate, straightKm };
