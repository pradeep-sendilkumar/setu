const router = require('express').Router();
const { z } = require('zod');
const { BloodBank, User, Request, BLOOD_GROUPS, COMPONENTS, TALUKS } = require('../models');
const { wrap } = require('../middleware/errors');
const serialize = require('../serialize');

const STALE_MS = 24 * 60 * 60 * 1000;

function distanceKm([lng1, lat1], [lng2, lat2]) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(a)) * 10) / 10;
}

const near = z.object({ lat: z.coerce.number().optional(), lng: z.coerce.number().optional() });

// Blood bank directory (public)
router.get(
  '/',
  wrap(async (req, res) => {
    const q = near.extend({ taluk: z.enum(TALUKS).optional() }).parse(req.query);
    const banks = await BloodBank.find({ active: true, ...(q.taluk ? { taluk: q.taluk } : {}) }).sort({ name: 1 });
    const from = q.lat && q.lng ? [q.lng, q.lat] : null;
    const rows = banks.map((b) => ({ ...serialize.bank(b), distanceKm: from ? distanceKm(from, b.location.coordinates) : null }));
    if (from) rows.sort((a, b) => a.distanceKm - b.distanceKm);
    res.json(rows);
  })
);

// Blood availability search (public): filter strip -> table -> pagination
router.get(
  '/stock',
  wrap(async (req, res) => {
    const q = near
      .extend({
        group: z.enum(BLOOD_GROUPS).optional(),
        component: z.enum(COMPONENTS).optional(),
        taluk: z.enum(TALUKS).optional(),
        km: z.coerce.number().positive().optional(),
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(50).default(10),
      })
      .parse(req.query);
    const banks = await BloodBank.find({ active: true, ...(q.taluk ? { taluk: q.taluk } : {}) });
    const from = q.lat && q.lng ? [q.lng, q.lat] : null;
    let rows = banks.map((b) => {
      const matching = b.stock.filter((s) => (!q.group || s.group === q.group) && (!q.component || s.component === q.component));
      return {
        ...serialize.bank(b),
        units: matching.reduce((n, s) => n + s.units, 0),
        stock: b.stock,
        stale: !b.stockUpdatedAt || Date.now() - b.stockUpdatedAt.getTime() > STALE_MS,
        distanceKm: from ? distanceKm(from, b.location.coordinates) : null,
      };
    });
    if (from && q.km) rows = rows.filter((r) => r.distanceKm <= q.km);
    rows.sort((a, b) => (from ? a.distanceKm - b.distanceKm : b.units - a.units));
    const total = rows.length;
    const start = (q.page - 1) * q.pageSize;
    res.json({ total, page: q.page, pageSize: q.pageSize, rows: rows.slice(start, start + q.pageSize) });
  })
);

// Shortage alerts for the home page
router.get(
  '/low-stock',
  wrap(async (req, res) => {
    const banks = await BloodBank.find({ active: true });
    const rows = [];
    for (const b of banks) {
      for (const s of b.stock) {
        if (s.units <= b.lowStockThreshold) rows.push({ bankId: b._id, bank: b.name, group: s.group, component: s.component, units: s.units });
      }
    }
    rows.sort((a, b) => a.units - b.units);
    res.json(rows.slice(0, 8));
  })
);

// The area RaktSetu serves: Mandya district, taluk by taluk (verified donors and blood banks)
router.get(
  '/area',
  wrap(async (req, res) => {
    const [donors, banks] = await Promise.all([
      User.aggregate([
        { $match: { donor: { $exists: true }, suspended: { $ne: true } } },
        { $group: { _id: '$donor.taluk', donors: { $sum: { $cond: [{ $eq: ['$donor.verification.status', 'verified'] }, 1, 0] } }, available: { $sum: { $cond: [{ $and: ['$donor.available', { $eq: ['$donor.verification.status', 'verified'] }] }, 1, 0] } } } },
      ]),
      BloodBank.aggregate([{ $match: { active: true } }, { $group: { _id: '$taluk', banks: { $sum: 1 } } }]),
    ]);
    const d = new Map(donors.map((x) => [x._id, x]));
    const b = new Map(banks.map((x) => [x._id, x.banks]));
    res.json({
      district: 'Mandya',
      taluks: TALUKS.map((t) => ({ taluk: t, donors: d.get(t)?.donors || 0, available: d.get(t)?.available || 0, banks: b.get(t) || 0 })),
    });
  })
);

// Headline numbers for the home page
router.get(
  '/stats',
  wrap(async (req, res) => {
    const [donors, fulfilled, banks] = await Promise.all([
      User.countDocuments({ donor: { $exists: true }, 'donor.verification.status': 'verified' }),
      Request.countDocuments({ status: { $in: ['fulfilled', 'completed'] } }),
      BloodBank.countDocuments({ active: true }),
    ]);
    res.json({ donors, fulfilled, banks });
  })
);

module.exports = router;
module.exports.distanceKm = distanceKm;
