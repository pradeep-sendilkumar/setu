const router = require('express').Router();
const { z } = require('zod');
const { User, BLOOD_GROUPS, TALUKS, JOIN_SOURCES, nextSeq } = require('../models');
const { auth } = require('../middleware/auth');
const { wrap, httpError } = require('../middleware/errors');
const { TALUK_CENTRES, inServiceArea } = require('../util');
const checkups = require('../services/checkups');
const { sendSms } = require('../services/sms');
const { message } = require('../services/messages');
const { BloodBank } = require('../models');
const serialize = require('../serialize');

router.use(auth);

router.get('/', (req, res) => res.json(serialize.me(req.user)));

router.patch(
  '/',
  wrap(async (req, res) => {
    const body = z
      .object({
        name: z.string().trim().min(2).max(80).optional(),
        sex: z.enum(['M', 'F', 'O']).optional(),
        lang: z.enum(['en', 'kn']).optional(),
        activeRole: z.enum(['donor', 'patient']).optional(),
      })
      .parse(req.body);
    Object.assign(req.user, body);
    await req.user.save();
    res.json(serialize.me(req.user));
  })
);

// RaktSetu serves Mandya district only: locations outside it are refused
const coords = z
  .object({ lat: z.number(), lng: z.number() })
  .refine((c) => inServiceArea(c.lng, c.lat), { message: 'RaktSetu currently serves Mandya district only. This location is outside it.' });

// Register as a donor (or update the full profile)
router.put(
  '/donor',
  wrap(async (req, res) => {
    const b = z
      .object({
        name: z.string().trim().min(2).max(80),
        sex: z.enum(['M', 'F', 'O']),
        bloodGroup: z.enum(BLOOD_GROUPS),
        taluk: z.enum(TALUKS),
        location: coords.optional(),
        plateletDonor: z.boolean().default(false),
        dengueStandby: z.boolean().default(false),
        lastDonationAt: z.coerce.date().max(new Date(), 'Last donation cannot be in the future').optional().nullable(),
        preScreenOk: z.literal(true, { errorMap: () => ({ message: 'Please confirm the health questions' }) }),
        consent: z.literal(true, { errorMap: () => ({ message: 'Consent is needed to send you alerts' }) }),
        joinedVia: z.enum(JOIN_SOURCES).default('website'),
      })
      .parse(req.body);

    const u = req.user;
    const prev = u.donor;
    const prevV = prev?.verification;
    // A tested blood group can only be changed by blood bank staff
    if (prevV?.status === 'verified' && prev.bloodGroup !== b.bloodGroup) {
      throw httpError(400, 'Your blood group was tested at the blood bank. Please ask the blood bank staff to change it.');
    }
    u.name = b.name;
    u.sex = b.sex;
    u.activeRole = 'donor';
    u.donor = {
      code: prev?.code || `D${String(await nextSeq('donor')).padStart(4, '0')}`,
      bloodGroup: b.bloodGroup,
      taluk: b.taluk,
      location: { type: 'Point', coordinates: b.location ? [b.location.lng, b.location.lat] : TALUK_CENTRES[b.taluk] },
      available: prev ? prev.available : true,
      plateletDonor: b.plateletDonor,
      dengueStandby: b.dengueStandby,
      lastDonationAt: b.lastDonationAt || prev?.lastDonationAt,
      lastDonationComponent: prev?.lastDonationComponent || (b.lastDonationAt ? 'whole_blood' : undefined),
      preScreenOk: true,
      consentAt: prev?.consentAt || new Date(),
      joinedVia: prev?.joinedVia || b.joinedVia,
      alertsSent: prev?.alertsSent || 0,
      alertsAnswered: prev?.alertsAnswered || 0,
      noShows: prev?.noShows || 0,
      // New donors wait for a blood bank check-up before they are alerted
      verification: prevV ? (prevV.toObject ? prevV.toObject() : prevV) : { status: 'pending', selfReportedGroup: b.bloodGroup },
    };
    await u.save();
    res.json(serialize.me(u));
  })
);

// Quick switches on the donor dashboard
router.patch(
  '/donor',
  wrap(async (req, res) => {
    if (!req.user.donor) throw httpError(400, 'Register as a donor first');
    const b = z
      .object({ available: z.boolean().optional(), plateletDonor: z.boolean().optional(), dengueStandby: z.boolean().optional(), location: coords.optional() })
      .parse(req.body);
    const d = req.user.donor;
    if (b.available !== undefined) d.available = b.available;
    if (b.plateletDonor !== undefined) d.plateletDonor = b.plateletDonor;
    if (b.dengueStandby !== undefined) d.dengueStandby = b.dengueStandby;
    if (b.location) d.location = { type: 'Point', coordinates: [b.location.lng, b.location.lat] };
    await req.user.save();
    res.json(serialize.me(req.user));
  })
);

// ---- Check-up appointments (new donors get verified at a blood bank) ----
router.get(
  '/checkup/days',
  wrap(async (req, res) => res.json(checkups.nextDays(5)))
);

router.get(
  '/checkup/slots',
  wrap(async (req, res) => {
    const q = z.object({ bank: z.string().regex(/^[a-f0-9]{24}$/), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(req.query);
    const free = await checkups.freeSlots(q.bank, q.date);
    res.json(free.map((d) => d.toISOString()));
  })
);

router.post(
  '/donor/checkup',
  wrap(async (req, res) => {
    const b = z.object({ bloodBank: z.string().regex(/^[a-f0-9]{24}$/), at: z.coerce.date() }).parse(req.body);
    const { bank, at } = await checkups.book(req.user, b.bloodBank, b.at);
    sendSms(req.user.phone, message('checkupBooked', req.user.lang, { bank, at }));
    res.json(serialize.me(req.user));
  })
);

router.delete(
  '/donor/checkup',
  wrap(async (req, res) => {
    await checkups.cancel(req.user);
    res.json(serialize.me(req.user));
  })
);

module.exports = router;
