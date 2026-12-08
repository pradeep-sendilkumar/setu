const { z } = require('zod');

// Accepts 98XXXXXXXX, 098..., +9198..., 91 98... and returns +91XXXXXXXXXX
function normalizePhone(input) {
  const digits = String(input || '').replace(/\D/g, '');
  const ten = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits.length === 11 && digits.startsWith('0') ? digits.slice(1) : digits;
  if (!/^[6-9]\d{9}$/.test(ten)) return null;
  return `+91${ten}`;
}

const phoneSchema = z.string().transform((v, ctx) => {
  const p = normalizePhone(v);
  if (!p) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Enter a valid 10-digit Indian mobile number' });
  return p;
});

// Approximate taluk centres, used when a donor doesn't share an exact location.
const TALUK_CENTRES = {
  Mandya: [76.897, 12.5223],
  Maddur: [77.043, 12.5843],
  Srirangapatna: [76.693, 12.4216],
  Pandavapura: [76.673, 12.495],
  Nagamangala: [76.755, 12.819],
  Malavalli: [77.0583, 12.3858],
  'K.R. Pet': [76.49, 12.655],
};

// RaktSetu serves Mandya district only. This is a simplified outline of the district
// ([lng, lat] points, clockwise from the north). It keeps Mysuru city, Bengaluru and
// Hassan out; near the border it is approximate, so tune it with the official map.
const MANDYA_OUTLINE = [
  [76.68, 13.07], [76.85, 13.02], [77.0, 12.86], [77.13, 12.72], [77.22, 12.62], [77.3, 12.45],
  [77.26, 12.26], [77.15, 12.15], [77.0, 12.2], [76.9, 12.32], [76.76, 12.36], [76.62, 12.37],
  [76.45, 12.45], [76.35, 12.62], [76.42, 12.8], [76.55, 12.96],
];
const SERVICE_AREA = { district: 'Mandya', outline: MANDYA_OUTLINE };

/** Ray-casting point-in-polygon test. */
function inPolygon(lng, lat, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function kmBetween([lng1, lat1], [lng2, lat2]) {
  const toRad = (d) => (d * Math.PI) / 180;
  const a = Math.sin(toRad(lat2 - lat1) / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(toRad(lng2 - lng1) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a));
}

/** Nearest taluk to a point, with its distance in km. */
function nearestTaluk(lng, lat) {
  let best = null;
  for (const [taluk, centre] of Object.entries(TALUK_CENTRES)) {
    const km = kmBetween([lng, lat], centre);
    if (!best || km < best.km) best = { taluk, km };
  }
  return best;
}

/** True when a point lies inside Mandya district (approximately). */
function inServiceArea(lng, lat) {
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return false;
  return inPolygon(lng, lat, MANDYA_OUTLINE);
}

/** Hour of the day in India (0-23), whatever the server's own time zone. */
function istHour(date = new Date()) {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hour12: false }).format(date)) % 24;
}

/** Stable pseudo-random bearing for a donor on a request, so maps never show real homes. */
function bearingFor(id) {
  let h = 0;
  for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % 360;
}

function maskPhone(p) {
  return p ? p.replace(/^(\+91)(\d{2})\d{5}(\d{3})$/, '$1 $2XXX XX$3') : p;
}

module.exports = { normalizePhone, phoneSchema, TALUK_CENTRES, SERVICE_AREA, inServiceArea, nearestTaluk, kmBetween, istHour, bearingFor, maskPhone };
