const router = require('express').Router();
const { z } = require('zod');
const { Request, Alert, BloodBank, BLOOD_GROUPS, COMPONENTS, nextSeq } = require('../models');
const { auth } = require('../middleware/auth');
const { wrap, httpError } = require('../middleware/errors');
const matcher = require('../services/matcher');
const realtime = require('../services/realtime');
const config = require('../config');
const serialize = require('../serialize');

router.use(auth);

// ---- Read a requisition slip photo with AI (fills the form; nothing is saved) ----
const requisition = require('../services/requisition');
const { limiter } = require('../middleware/rateLimit');
router.get('/scan', (req, res) => res.json({ enabled: requisition.enabled() }));
router.post(
  '/scan',
  limiter('scan', { windowMs: 3600 * 1000, limit: 15, keyGenerator: (req) => `u:${req.user._id}`, message: { error: 'Too many photos this hour. Please fill the form by hand.' } }),
  wrap(async (req, res) => {
    if (!requisition.enabled()) throw httpError(503, 'Photo reading is not set up on this server (no GEMINI_API_KEY).');
    const image = requisition.imageSchema.parse(req.body);
    try {
      res.json(await requisition.readSlip(image));
    } catch (err) {
      console.error('Slip reading:', err.message);
      throw httpError(502, err.reason === 'quota' ? 'AI free limit reached. Please fill the form by hand.' : 'Could not read the photo right now. Please fill the form by hand.');
    }
  })
);

const MAX_OPEN_REQUESTS = 3; // anti-fraud: one person can't flood the system

const createSchema = z.object({
  patient: z.object({
    name: z.string().trim().min(2).max(80),
    age: z.number().int().min(0).max(120),
    sex: z.enum(['M', 'F', 'O']),
    ward: z.string().trim().max(60).optional().default(''),
  }),
  relation: z.string().trim().max(40).default('self'),
  bloodBank: z.string().regex(/^[a-f0-9]{24}$/, 'Choose a registered hospital'),
  bloodGroup: z.enum(BLOOD_GROUPS),
  component: z.enum(COMPONENTS),
  units: z.number().int().min(1).max(10),
  deadline: z.coerce.date(),
  emergency: z.boolean().default(false),
  reason: z.string().trim().max(120).optional().default(''),
  requisitionNo: z.string().trim().max(40).optional(),
});

router.post(
  '/',
  wrap(async (req, res) => {
    const b = createSchema.parse(req.body);
    const now = Date.now();
    if (b.deadline.getTime() < now + 30 * 60 * 1000) throw httpError(400, 'Deadline must be at least 30 minutes from now');
    if (b.deadline.getTime() > now + 30 * 24 * 3600 * 1000) throw httpError(400, 'Deadline must be within 30 days');

    const bank = await BloodBank.findOne({ _id: b.bloodBank, active: true });
    if (!bank) throw httpError(400, 'Hospital is not registered on RaktSetu');

    const open = await Request.countDocuments({ raisedBy: req.user._id, status: { $in: ['pending_verification', 'searching', 'fulfilled'] } });
    if (open >= MAX_OPEN_REQUESTS) throw httpError(429, `You already have ${open} open requests`);

    const seq = await nextSeq('request');
    const request = await Request.create({
      ...b,
      code: `RS-MDY-${String(seq).padStart(4, '0')}`,
      raisedBy: req.user._id,
      backups: config.search.defaultBackups,
      verification: { otpAt: new Date() }, // the user logged in with OTP
      timeline: [
        { text: 'Request raised' },
        { text: 'Mobile number verified with OTP' },
      ],
    });
    realtime.requestChanged(request);
    res.status(201).json(serialize.request(await request.populate('bloodBank')));
  })
);

router.get(
  '/mine',
  wrap(async (req, res) => {
    const rows = await Request.find({ raisedBy: req.user._id }).sort({ createdAt: -1 }).limit(50).populate('bloodBank');
    res.json(rows.map((r) => serialize.request(r)));
  })
);

async function loadForViewer(id, user) {
  const r = await Request.findById(id).populate('bloodBank').populate('raisedBy', 'name phone');
  if (!r) throw httpError(404, 'Request not found');
  const isOwner = String(r.raisedBy._id) === String(user._id);
  const isStaff = user.role === 'admin' || (user.role === 'staff' && String(user.bloodBank) === String(r.bloodBank._id));
  if (!isOwner && !isStaff) throw httpError(403, 'Not your request');
  return { r, isStaff };
}

router.get(
  '/:id',
  wrap(async (req, res) => {
    const { r, isStaff } = await loadForViewer(req.params.id, req.user);
    const alerts = await Alert.find({ request: r._id }).sort({ createdAt: 1 }).populate('donor', 'name phone donor.code donor.bloodGroup');
    res.json(serialize.request(r, alerts, { staff: isStaff }));
  })
);

router.post(
  '/:id/cancel',
  wrap(async (req, res) => {
    const { r } = await loadForViewer(req.params.id, req.user);
    if (String(r.raisedBy._id) !== String(req.user._id)) throw httpError(403, 'Only the person who raised it can cancel');
    if (!['pending_verification', 'searching', 'fulfilled'].includes(r.status)) throw httpError(400, 'This request is already closed');
    r.status = 'cancelled';
    r.search.nextBatchAt = null;
    r.timeline.push({ text: 'Cancelled by requester' });
    await matcher.closeOpenAlerts(r);
    await r.save();
    realtime.requestChanged(r);
    res.json(serialize.request(r));
  })
);

module.exports = router;
