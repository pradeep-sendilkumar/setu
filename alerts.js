// Donor side: my alerts, accept / decline, and the no-login SMS link.
const router = require('express').Router();
const { z } = require('zod');
const { Alert, Donation } = require('../models');
const { auth } = require('../middleware/auth');
const { wrap, httpError } = require('../middleware/errors');
const matcher = require('../services/matcher');

function alertView(a) {
  const r = a.request;
  return {
    id: a._id,
    status: a.status,
    role: a.role,
    arrival: a.arrival,
    ring: a.ring,
    batch: a.batch,
    distanceKm: a.distanceKm,
    createdAt: a.createdAt,
    respondedAt: a.respondedAt,
    request: r && {
      code: r.code,
      status: r.status,
      bloodGroup: r.bloodGroup,
      component: r.component,
      units: r.units,
      deadline: r.deadline,
      emergency: r.emergency,
      nextBatchAt: r.search?.nextBatchAt,
      hospital: r.bloodBank?.hospitalName,
      bank: r.bloodBank && { name: r.bloodBank.name, address: r.bloodBank.address, phone: r.bloodBank.phone, location: r.bloodBank.location?.coordinates },
    },
  };
}

const populateRequest = { path: 'request', select: 'code status bloodGroup component units deadline emergency search bloodBank', populate: { path: 'bloodBank', select: 'name hospitalName address phone location' } };

// ---- logged-in donor ----
router.get(
  '/donor/alerts',
  auth,
  wrap(async (req, res) => {
    const rows = await Alert.find({ donor: req.user._id }).sort({ createdAt: -1 }).limit(30).populate(populateRequest);
    res.json(rows.map(alertView));
  })
);

router.get(
  '/donor/history',
  auth,
  wrap(async (req, res) => {
    const rows = await Donation.find({ donor: req.user._id }).sort({ donatedAt: -1 }).populate('bloodBank', 'name');
    res.json(rows.map((d) => ({ id: d._id, donatedAt: d.donatedAt, bank: d.bloodBank?.name, component: d.component, used: d.used, usedFor: d.usedFor })));
  })
);

const actionSchema = z.object({ action: z.enum(['accept', 'decline', 'cancel']) });

async function act(alert, action, via) {
  if (action === 'cancel') {
    await matcher.releaseDonor(alert._id, 'cancelled_by_donor');
    return { outcome: 'cancelled' };
  }
  const { outcome } = await matcher.respond(alert._id, action, via);
  return { outcome };
}

router.post(
  '/alerts/:id/respond',
  auth,
  wrap(async (req, res) => {
    const { action } = actionSchema.parse(req.body);
    const alert = await Alert.findById(req.params.id);
    if (!alert || String(alert.donor) !== String(req.user._id)) throw httpError(404, 'Alert not found');
    const result = await act(alert, action, 'app');
    const fresh = await Alert.findById(alert._id).populate(populateRequest);
    res.json({ ...result, alert: alertView(fresh) });
  })
);

// ---- SMS link: /r/:token, no login (the token itself is the secret) ----
router.get(
  '/r/:token',
  wrap(async (req, res) => {
    const alert = await Alert.findOne({ token: req.params.token }).populate(populateRequest);
    if (!alert) throw httpError(404, 'This link is not valid');
    res.json(alertView(alert));
  })
);

router.post(
  '/r/:token',
  wrap(async (req, res) => {
    const { action } = actionSchema.parse(req.body);
    const alert = await Alert.findOne({ token: req.params.token });
    if (!alert) throw httpError(404, 'This link is not valid');
    const result = await act(alert, action, 'link');
    const fresh = await Alert.findById(alert._id).populate(populateRequest);
    res.json({ ...result, alert: alertView(fresh) });
  })
);

module.exports = router;
