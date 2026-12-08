// Hidden staff page: verify requests, run the search, confirm donations, update stock.
const router = require('express').Router();
const { z } = require('zod');
const { Request, Alert, BloodBank, Donation, User, BLOOD_GROUPS, COMPONENTS } = require('../models');
const { auth, staffOnly } = require('../middleware/auth');
const { wrap, httpError } = require('../middleware/errors');
const matcher = require('../services/matcher');
const config = require('../config');
const realtime = require('../services/realtime');
const { notifyUser } = require('../services/notify');
const { sendOtp, checkOtp } = require('../services/otp');
const { sendSms } = require('../services/sms');
const { message } = require('../services/messages');
const { limiter } = require('../middleware/rateLimit');
const routing = require('../services/routing');
const { phoneSchema, TALUK_CENTRES, maskPhone } = require('../util');
const { MessageLog, TALUKS, nextSeq } = require('../models');
const { nextEligibleDate } = require('../services/eligibility');
const serialize = require('../serialize');

router.use(auth, staffOnly);

const bankFilter = (req) => (req.user.role === 'admin' && req.query.bank ? { bloodBank: req.query.bank } : { bloodBank: req.user.bloodBank });

const VIEWS = {
  pending: ['pending_verification'],
  active: ['searching', 'fulfilled'],
  closed: ['completed', 'rejected', 'cancelled', 'expired'],
};
// Donations done but "blood given to the patient" not confirmed yet: keep it in Active
const AWAITING = { status: 'completed', 'transfusion.awaiting': true, 'transfusion.given': { $ne: true } };
const viewFilter = (view) =>
  view === 'active' ? { $or: [{ status: { $in: VIEWS.active } }, AWAITING] }
  : view === 'closed' ? { status: { $in: VIEWS.closed }, $nor: [AWAITING] }
  : { status: { $in: VIEWS[view] } };

router.get(
  '/bank',
  wrap(async (req, res) => {
    const bank = await BloodBank.findById(req.user.bloodBank);
    res.json(serialize.bank(bank, true));
  })
);

router.get(
  '/requests',
  wrap(async (req, res) => {
    const view = z.enum(['pending', 'active', 'closed']).default('pending').parse(req.query.view);
    const rows = await Request.find({ ...bankFilter(req), ...viewFilter(view) })
      .sort(view === 'pending' ? { emergency: -1, deadline: 1 } : { updatedAt: -1 })
      .limit(100)
      .populate('bloodBank')
      .populate('raisedBy', 'name phone');
    const counts = {};
    for (const k of Object.keys(VIEWS)) counts[k] = await Request.countDocuments({ ...bankFilter(req), ...viewFilter(k) });
    res.json({ counts, rows: rows.map((r) => serialize.request(r, [], { staff: true })) });
  })
);

async function loadOwnRequest(req) {
  const r = await Request.findById(req.params.id);
  if (!r) throw httpError(404, 'Request not found');
  if (req.user.role !== 'admin' && String(r.bloodBank) !== String(req.user.bloodBank)) throw httpError(403, 'Not your blood bank');
  return r;
}

async function notifyRequester(r, key) {
  const u = await User.findById(r.raisedBy);
  if (u) notifyUser(u, key, { r });
}

router.post(
  '/requests/:id/verify',
  wrap(async (req, res) => {
    const { checks, alertMode } = z
      .object({ checks: z.array(z.string().max(80)).min(1, 'Tick at least one check'), alertMode: z.enum(['demo', 'real']).default('demo') })
      .parse(req.body);
    const r = await loadOwnRequest(req);
    if (r.status !== 'pending_verification') throw httpError(400, 'Request is not waiting for verification');
    if (alertMode === 'real' && !config.telegram.enabled) throw httpError(400, 'Real alerts are not set up (no TELEGRAM_BOT_TOKEN in .env)');
    r.alertMode = alertMode;
    r.verification.checks = checks;
    r.verification.verifiedBy = req.user._id;
    r.verification.verifiedAt = new Date();
    r.timeline.push({ text: `Verified by blood bank (${checks.join(', ')})${alertMode === 'real' ? ' · real alerts on linked phones' : ''}` });
    await r.save();
    notifyRequester(r, 'reqVerified');
    await matcher.startSearch(r);
    res.json({ ok: true });
  })
);

router.post(
  '/requests/:id/reject',
  wrap(async (req, res) => {
    const { reason } = z.object({ reason: z.string().trim().min(3).max(200) }).parse(req.body);
    const r = await loadOwnRequest(req);
    if (r.status !== 'pending_verification') throw httpError(400, 'Request is not waiting for verification');
    r.status = 'rejected';
    r.verification.rejectReason = reason;
    r.timeline.push({ text: `Rejected by blood bank: ${reason}` });
    await r.save();
    notifyRequester(r, 'reqRejected');
    realtime.requestChanged(r);
    res.json({ ok: true });
  })
);

// Real alerts (Telegram): available? how many of the 2 phones are linked?
router.get('/alert-options', wrap(async (req, res) => res.json(await require('../services/telegram').status())));
router.get('/telegram-check', wrap(async (req, res) => res.json(await require('../services/telegram').check())));
router.post(
  '/telegram-test',
  limiter('telegram-test', { windowMs: 60 * 1000, limit: 3, message: { error: 'Please wait a minute before sending another test.' } }),
  wrap(async (req, res) => {
    if (!config.telegram.enabled) throw httpError(400, 'Telegram is off: add TELEGRAM_BOT_TOKEN to server .env and restart');
    res.json({ results: await require('../services/telegram').sendTest() });
  })
);

// Final step: the blood bank confirms the patient received the blood
router.post(
  '/requests/:id/transfused',
  wrap(async (req, res) => {
    const { note } = z.object({ note: z.string().trim().max(200).optional() }).parse(req.body || {});
    const r = await loadOwnRequest(req);
    if (r.transfusion?.given) throw httpError(400, 'Already confirmed');
    const donations = await Donation.find({ request: r._id }).populate('donor', 'phone lang telegram');
    if (!donations.length) throw httpError(400, 'Confirm at least one donation first (Arrivals tab)');
    if (!['completed', 'fulfilled', 'searching'].includes(r.status)) throw httpError(400, 'This request is closed');
    r.transfusion = { given: true, at: new Date(), by: req.user._id, note };
    if (r.status !== 'completed') {
      r.status = 'completed';
      r.search.nextBatchAt = null;
      await matcher.closeOpenAlerts(r);
    }
    r.timeline.push({ text: 'Blood given to the patient ✓ (confirmed by blood bank). Request completed.' });
    await r.save();
    notifyRequester(r, 'transfused');
    const told = new Set();
    for (const d of donations) {
      if (!d.donor || told.has(String(d.donor._id))) continue;
      told.add(String(d.donor._id));
      notifyUser(d.donor, 'reachedPatient', { r });
    }
    realtime.requestChanged(r);
    res.json({ ok: true });
  })
);

router.post(
  '/requests/:id/close',
  wrap(async (req, res) => {
    const r = await loadOwnRequest(req);
    if (!VIEWS.active.includes(r.status) && r.status !== 'pending_verification') throw httpError(400, 'Request is already closed');
    r.status = 'completed';
    r.search.nextBatchAt = null;
    r.timeline.push({ text: 'Closed by blood bank' });
    await matcher.closeOpenAlerts(r);
    await r.save();
    realtime.requestChanged(r);
    res.json({ ok: true });
  })
);

// Send the next batch now instead of waiting
router.post(
  '/requests/:id/next-batch',
  wrap(async (req, res) => {
    const r = await loadOwnRequest(req);
    if (r.status !== 'searching') throw httpError(400, 'Request is not searching');
    r.search.nextBatchAt = new Date();
    await r.save();
    await matcher.runBatch(r._id);
    res.json({ ok: true });
  })
);

// Donors who accepted, for the "arriving today" list. Staff see names and phones
// so the blood bank can coordinate; patients never do.
router.get(
  '/arrivals',
  wrap(async (req, res) => {
    const mode = req.query.eta === 'road' ? 'road' : 'estimate';
    const reqs = await Request.find({ ...bankFilter(req), status: { $in: ['searching', 'fulfilled', 'completed'] } }).select('_id code component bloodGroup deadline status bloodBank');
    const byId = new Map(reqs.map((r) => [String(r._id), r]));
    const alerts = await Alert.find({ request: { $in: reqs.map((r) => r._id) }, status: 'accepted', arrival: { $in: ['expected', null] } })
      .sort({ respondedAt: 1 })
      .populate('donor', 'name phone sex donor.code donor.bloodGroup donor.plateletDonor donor.location');
    const banks = new Map((await BloodBank.find({ _id: { $in: [...new Set(reqs.map((r) => String(r.bloodBank)))] } }).select('location')).map((b) => [String(b._id), b]));
    const rows = await Promise.all(
      alerts.map(async (a) => {
        const r = byId.get(String(a.request));
        const bank = banks.get(String(r.bloodBank));
        const from = a.donor.donor?.location?.coordinates;
        const to = bank?.location?.coordinates;
        return {
          id: a._id,
          role: a.role,
          arrival: a.arrival,
          distanceKm: a.distanceKm,
          respondedAt: a.respondedAt,
          eta: await routing.eta(from, to, mode),
          from: from ? [from[1], from[0]] : null,
          to: to ? [to[1], to[0]] : null,
          donor: { code: a.donor.donor?.code, name: a.donor.name, phone: a.donor.phone, bloodGroup: a.donor.donor?.bloodGroup, plateletDonor: a.donor.donor?.plateletDonor },
          request: { id: r._id, code: r.code, component: r.component, bloodGroup: r.bloodGroup, deadline: r.deadline },
        };
      })
    );
    res.json({ road: config.routing.enabled, rows });
  })
);

async function loadOwnAlert(req) {
  const a = await Alert.findById(req.params.id).populate('request');
  if (!a) throw httpError(404, 'Not found');
  if (req.user.role !== 'admin' && String(a.request.bloodBank) !== String(req.user.bloodBank)) throw httpError(403, 'Not your blood bank');
  return a;
}

router.post(
  '/alerts/:id/confirm',
  wrap(async (req, res) => {
    const { method } = z.object({ method: z.enum(['whole_blood', 'apheresis']).default('whole_blood') }).parse(req.body);
    const a = await loadOwnAlert(req);
    if (a.status !== 'accepted' || a.role !== 'primary' || a.arrival !== 'expected') throw httpError(400, 'This donor is not expected for a donation');
    const r = a.request;

    a.arrival = 'donated';
    await a.save();

    const donor = await User.findById(a.donor);
    donor.donor.lastDonationAt = new Date();
    donor.donor.lastDonationComponent = method === 'apheresis' ? 'platelets' : 'whole_blood';
    await donor.save();
    await Donation.create({ donor: donor._id, request: r._id, bloodBank: r.bloodBank, component: method === 'apheresis' ? 'platelets' : r.component, confirmedBy: req.user._id });

    const bank = await BloodBank.findById(r.bloodBank);
    notifyUser(donor, 'donated', { bank, r, next: nextEligibleDate(donor, 'whole_blood') });

    const request = await Request.findById(r._id);
    request.timeline.push({ text: `Donation by #${donor.donor.code} confirmed by blood bank` });
    request.transfusion = { ...(request.transfusion?.toObject?.() || {}), awaiting: true };
    const donated = await Alert.countDocuments({ request: r._id, arrival: 'donated' });
    if (donated >= request.units) {
      request.status = 'completed';
      request.search.nextBatchAt = null;
      request.timeline.push({ text: 'All units donated. Waiting for the blood bank to confirm the patient received the blood.' });
      await matcher.closeOpenAlerts(request);
      // Backups weren't needed: thank them and free them for other requests
      const backups = await Alert.find({ request: r._id, status: 'accepted', role: 'backup', arrival: null }).populate('donor', 'phone lang');
      for (const b of backups) {
        b.status = 'closed';
        await b.save();
        notifyUser(b.donor, 'notNeeded', { r: request });
        realtime.donorAlertsChanged(b.donor._id);
      }
    }
    await request.save();
    realtime.requestChanged(request);
    realtime.donorAlertsChanged(donor._id);
    res.json({ ok: true, requestStatus: request.status });
  })
);

router.post(
  '/alerts/:id/release',
  wrap(async (req, res) => {
    const { arrival } = z.object({ arrival: z.enum(['no_show', 'deferred']) }).parse(req.body);
    const a = await loadOwnAlert(req);
    await matcher.releaseDonor(a._id, arrival);
    res.json({ ok: true });
  })
);

router.put(
  '/stock',
  wrap(async (req, res) => {
    const { stock } = z
      .object({ stock: z.array(z.object({ group: z.enum(BLOOD_GROUPS), component: z.enum(COMPONENTS), units: z.number().int().min(0).max(999) })) })
      .parse(req.body);
    const bank = await BloodBank.findById(req.user.bloodBank);
    if (!bank) throw httpError(400, 'No blood bank linked to this account');
    bank.stock = stock;
    bank.stockUpdatedAt = new Date();
    await bank.save();
    res.json(serialize.bank(bank, true));
  })
);

// Donor sign-ups by source (QR, camps, colleges...)
router.get(
  '/signups',
  wrap(async (req, res) => {
    const rows = await User.aggregate([
      { $match: { donor: { $exists: true } } },
      { $group: { _id: '$donor.joinedVia', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]);
    const byGroup = await User.aggregate([
      { $match: { donor: { $exists: true } } },
      { $group: { _id: '$donor.bloodGroup', count: { $sum: 1 }, available: { $sum: { $cond: ['$donor.available', 1, 0] } } } },
      { $sort: { _id: 1 } },
    ]);
    res.json({ bySource: rows.map((r) => ({ source: r._id, count: r.count })), byGroup: byGroup.map((r) => ({ group: r._id, count: r.count, available: r.available })) });
  })
);

// ================================================================ donor verification
const istDate = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);

function donorView(u, { fullPhone = false } = {}) {
  const d = u.donor || {};
  const v = d.verification || {};
  return {
    id: u._id, name: u.name, sex: u.sex, phone: fullPhone ? u.phone : maskPhone(u.phone), code: d.code, bloodGroup: d.bloodGroup, taluk: d.taluk,
    lastDonationAt: d.lastDonationAt, joinedVia: d.joinedVia,
    verification: { status: v.status || 'pending', bloodBank: v.bloodBank, appointmentAt: v.appointmentAt, selfReportedGroup: v.selfReportedGroup, testedGroup: v.testedGroup, verifiedAt: v.verifiedAt, reason: v.reason, recheckAt: v.recheckAt },
  };
}

// Check-ups booked at this blood bank on a day
router.get(
  '/checkups',
  wrap(async (req, res) => {
    // No date (or "upcoming"): every booked check-up from today onwards. A date: just that day.
    const q = z.string().regex(/^(\d{4}-\d{2}-\d{2}|upcoming)$/).default('upcoming').parse(req.query.date || 'upcoming');
    const date = q === 'upcoming' ? 'upcoming' : q;
    const from = new Date(`${q === 'upcoming' ? istDate() : q}T00:00:00+05:30`);
    const to = q === 'upcoming' ? new Date(from.getTime() + 60 * 86400000) : new Date(from.getTime() + 86400000);
    const rows = await User.find({ 'donor.verification.bloodBank': req.user.bloodBank, 'donor.verification.status': 'scheduled', 'donor.verification.appointmentAt': { $gte: from, $lt: to } }).sort({ 'donor.verification.appointmentAt': 1 });
    const pending = await User.countDocuments({ donor: { $exists: true }, 'donor.verification.status': 'pending' });
    res.json({ date, pending, rows: rows.map((u) => donorView(u, { fullPhone: true })) });
  })
);

// Find a donor by phone (someone who walks in without booking)
router.get(
  '/donors/lookup',
  wrap(async (req, res) => {
    const phone = phoneSchema.parse(req.query.phone);
    const u = await User.findOne({ phone });
    if (!u) return res.json({ found: false, phone });
    res.json({ found: true, isDonor: !!u.donor, donor: u.donor ? donorView(u, { fullPhone: true }) : { id: u._id, name: u.name, phone: u.phone } });
  })
);

const verifySchema = z
  .object({
    testedGroup: z.enum(['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-', 'Oh']),
    fit: z.boolean(),
    reason: z.string().trim().max(120).optional(),
    recheckAt: z.coerce.date().optional(),
  })
  .refine((b) => b.fit || (b.reason && b.reason.length >= 3), { message: 'Give the reason the donor is not eligible now', path: ['reason'] })
  .refine((b) => b.fit || (b.recheckAt && b.recheckAt > new Date()), { message: 'Choose a re-check date in the future', path: ['recheckAt'] });

/** Apply the check-up result to a donor (staff's own blood bank). */
async function applyCheckup(donor, staff, b) {
  const v = donor.donor.verification || {};
  if (v.status === 'scheduled' && v.bloodBank && String(v.bloodBank) !== String(staff.bloodBank)) {
    throw httpError(403, 'This donor booked the check-up at another blood bank. Only that blood bank can verify them.');
  }
  const selfReported = v.selfReportedGroup || donor.donor.bloodGroup;
  donor.donor.verification = {
    status: b.fit ? 'verified' : 'not_eligible',
    bloodBank: staff.bloodBank,
    selfReportedGroup: selfReported,
    testedGroup: b.testedGroup,
    verifiedBy: staff._id,
    verifiedAt: new Date(),
    reason: b.fit ? undefined : b.reason,
    recheckAt: b.fit ? undefined : b.recheckAt,
  };
  // The tested blood group replaces what the donor typed
  donor.donor.bloodGroup = b.testedGroup;
  await donor.save();
  if (b.fit) notifyUser(donor, 'verified', { group: b.testedGroup });
  else notifyUser(donor, 'notEligible', { reason: b.reason, recheck: b.recheckAt });
  realtime.profileChanged(donor._id);
  return { changedGroup: selfReported && selfReported !== b.testedGroup ? { from: selfReported, to: b.testedGroup } : null };
}

router.post(
  '/donors/:id/verify',
  wrap(async (req, res) => {
    const b = verifySchema.parse(req.body);
    const donor = await User.findById(req.params.id);
    if (!donor || !donor.donor) throw httpError(404, 'Donor not found');
    const result = await applyCheckup(donor, req.user, b);
    res.json({ ok: true, ...result, donor: donorView(donor, { fullPhone: true }) });
  })
);

// Register a donor at the counter: an OTP to the donor's phone confirms the number and consent
const walkinOtpLimiter = limiter('walkin-otp', { windowMs: 10 * 60 * 1000, limit: 20, message: { error: 'Too many OTPs. Try again shortly.' } });
router.post(
  '/donors/walkin/otp',
  walkinOtpLimiter,
  wrap(async (req, res) => {
    const phone = phoneSchema.parse(req.body.phone);
    const mode = z.enum(['demo', 'real']).optional().parse(req.body.mode);
    const existing = await User.findOne({ phone }).select('lang');
    const { code, mode: used } = await sendOtp(phone, existing?.lang || 'kn', mode);
    res.json({ sent: true, phone, mode: used, ...(config.otpDemo && code ? { demoCode: code } : {}) });
  })
);

router.post(
  '/donors/walkin',
  wrap(async (req, res) => {
    const b = z
      .object({
        phone: phoneSchema,
        code: z.string().regex(/^\d{6}$/, 'OTP has 6 digits'),
        name: z.string().trim().min(2).max(80),
        sex: z.enum(['M', 'F', 'O']),
        taluk: z.enum(TALUKS),
        lang: z.enum(['en', 'kn']).default('kn'),
        plateletDonor: z.boolean().default(false),
        lastDonationAt: z.coerce.date().max(new Date()).optional().nullable(),
        consent: z.literal(true, { errorMap: () => ({ message: 'The donor must agree to receive alerts' }) }),
      })
      .and(verifySchema)
      .parse(req.body);
    const otp = await checkOtp(b.phone, b.code);
    if (!otp.ok) throw httpError(400, otp.reason);

    let donor = await User.findOne({ phone: b.phone });
    if (donor && donor.role !== 'member') throw httpError(400, 'This number belongs to a staff account');
    if (!donor) donor = new User({ phone: b.phone, lang: b.lang });
    donor.name = b.name;
    donor.sex = b.sex;
    donor.activeRole = 'donor';
    if (!donor.donor) {
      donor.donor = {
        code: `D${String(await nextSeq('donor')).padStart(4, '0')}`,
        bloodGroup: b.testedGroup,
        taluk: b.taluk,
        location: { type: 'Point', coordinates: TALUK_CENTRES[b.taluk] },
        plateletDonor: b.plateletDonor,
        lastDonationAt: b.lastDonationAt || undefined,
        lastDonationComponent: b.lastDonationAt ? 'whole_blood' : undefined,
        preScreenOk: true,
        consentAt: new Date(),
        joinedVia: 'blood_bank_counter',
        verification: { status: 'pending', selfReportedGroup: b.testedGroup },
      };
    }
    const result = await applyCheckup(donor, req.user, b);
    res.json({ ok: true, ...result, donor: donorView(donor, { fullPhone: true }) });
  })
);

// Messages sent (SMS, calls, WhatsApp): shared by all servers
router.get(
  '/messages',
  wrap(async (req, res) => {
    const rows = await MessageLog.find().sort({ at: -1 }).limit(60);
    res.json(rows.map((m) => ({ channel: m.channel, to: maskPhone(m.to), text: m.text.replace(/^\d{6} is your RaktSetu OTP.*$|^\d{6} ನಿಮ್ಮ ರಕ್ತಸೇತು OTP.*$/, '(OTP message)'), at: m.at, ok: m.ok })));
  })
);

module.exports = router;
