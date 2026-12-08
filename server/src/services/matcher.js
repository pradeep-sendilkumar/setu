// The donor search: alert 5 eligible, VERIFIED donors at a time, widening ring by ring
// around the hospital, until units + backups have accepted. Donors who don't answer in
// time get an automatic voice call.
const crypto = require('crypto');
const os = require('os');
const config = require('../config');
const { User, Request, Alert, BloodBank, Lock, RARE_GROUPS } = require('../models');
const { compatibleDonorGroups } = require('./compat');
const { gapFilter } = require('./eligibility');
const { notifyUser } = require('./notify');
const { placeCall } = require('./voice');
const { groupLabel, COMPONENT, fmt } = require('./messages');
const { istHour } = require('../util');
const realtime = require('./realtime');

const DISTRICT = -1; // marker for "whole district" in search.rings
const KM = 1000;
const OPEN_STATUSES = ['searching', 'fulfilled'];
const INSTANCE = `${os.hostname()}-${process.pid}`;

function ringsFor(request) {
  // Rare groups (O−, AB−, Bombay) go to the whole district straight away.
  if (RARE_GROUPS.includes(request.bloodGroup)) return [DISTRICT];
  return [...config.search.ringsKm, DISTRICT];
}

function ringBounds(rings, i) {
  const minKm = i === 0 ? 0 : rings[i - 1];
  const maxKm = rings[i] === DISTRICT ? null : rings[i];
  return { minKm, maxKm };
}

function ringLabel(rings, i) {
  const { minKm, maxKm } = ringBounds(rings, i);
  return maxKm === null ? (minKm ? `beyond ${minKm} km (whole district)` : 'whole district') : `${minKm}–${maxKm} km`;
}

function waitMs(request) {
  return (request.emergency ? config.search.emergencyWaitSec : config.search.waitSec) * 1000;
}

/** How long to wait for an answer before the automatic call. */
function callDelaySec(request) {
  if (request.emergency) return config.calls.afterSec.emergency;
  if (RARE_GROUPS.includes(request.bloodGroup)) return config.calls.afterSec.rare;
  return config.calls.afterSec.normal;
}

/** No calls at night (22:00–06:00 India time by default) unless it's an emergency. */
function isNight(date = new Date()) {
  const h = istHour(date);
  const { nightStartHour: s, nightEndHour: e } = config.calls;
  return s > e ? h >= s || h < e : h >= s && h < e;
}

const token = () => crypto.randomBytes(9).toString('base64url');

function log(request, text) {
  request.timeline.push({ at: new Date(), text });
}

function alertButtons(alertId, lang) {
  return lang === 'kn'
    ? [{ id: `accept:${alertId}`, label: 'ನಾನು ದಾನ ಮಾಡುತ್ತೇನೆ' }, { id: `decline:${alertId}`, label: 'ಈ ಬಾರಿ ಸಾಧ್ಯವಿಲ್ಲ' }]
    : [{ id: `accept:${alertId}`, label: 'I can donate' }, { id: `decline:${alertId}`, label: 'Not this time' }];
}

/** Donors who already have an accepted alert they haven't completed: don't ask them twice. */
async function busyDonorIds() {
  return Alert.distinct('donor', { status: 'accepted', arrival: { $in: ['expected', null] } });
}

/**
 * Find the next batch of eligible donors inside ring i.
 * Normally only verified donors; `unverified` is the rare-group last resort.
 */
async function findCandidates(request, bank, i, limit, { unverified = false, realOnly = false } = {}) {
  const rings = request.search.rings;
  // Real mode: the linked real phones are looked for across the whole district first
  const { minKm, maxKm } = realOnly ? { minKm: 0, maxKm: null } : ringBounds(rings, i);
  const alreadyAlerted = await Alert.distinct('donor', { request: request._id });
  const busy = await busyDonorIds();
  const groups = compatibleDonorGroups(request.bloodGroup, request.component);

  const query = {
    _id: { $nin: [...alreadyAlerted, ...busy, request.raisedBy] },
    role: 'member',
    suspended: { $ne: true },
    'donor.available': true,
    'donor.bloodGroup': { $in: groups },
    'donor.district': bank.district || 'Mandya',
    'donor.verification.status': unverified ? { $in: ['pending', 'scheduled'] } : 'verified',
    ...gapFilter(request.component),
    ...(realOnly ? { phone: { $in: config.telegram.realNumbers }, 'telegram.chatId': { $exists: true } } : {}),
  };

  const geoNear = { near: bank.location, key: 'donor.location', distanceField: 'distM', spherical: true, query };
  if (minKm > 0) geoNear.minDistance = minKm * KM;
  if (maxKm !== null) geoNear.maxDistance = maxKm * KM;

  return User.aggregate([
    { $geoNear: geoNear },
    // Rule-based scoring: same group first, then platelet / dengue-standby donors
    // for platelet requests, then donors who usually answer, then distance.
    {
      $addFields: {
        exact: { $cond: [{ $eq: ['$donor.bloodGroup', request.bloodGroup] }, 1, 0] },
        plateletFit:
          request.component === 'platelets'
            ? { $add: [{ $cond: ['$donor.plateletDonor', 1, 0] }, { $cond: ['$donor.dengueStandby', 1, 0] }] }
            : { $literal: 0 },
        reliability: {
          $cond: [{ $gt: ['$donor.alertsSent', 2] }, { $round: [{ $divide: ['$donor.alertsAnswered', '$donor.alertsSent'] }, 1] }, 0.5],
        },
      },
    },
    { $sort: { exact: -1, plateletFit: -1, reliability: -1, distM: 1 } },
    { $limit: limit },
    { $project: { phone: 1, name: 1, lang: 1, distM: 1, demo: 1, telegram: 1, 'donor.code': 1 } },
  ]);
}

async function sendBatch(request, bank, ringIndex, donors, unverified) {
  request.search.batch += 1;
  const batchNo = request.search.batch;
  const now = Date.now();
  const alerts = await Alert.insertMany(
    donors.map((d) => ({
      request: request._id,
      donor: d._id,
      ring: ringIndex,
      batch: batchNo,
      distanceKm: Math.round(d.distM / 100) / 10,
      token: token(),
      unverifiedDonor: unverified,
      call: config.calls.enabled ? { status: 'scheduled', dueAt: new Date(now + callDelaySec(request) * 1000) } : { status: null },
    })),
    { ordered: false }
  );
  await User.updateMany({ _id: { $in: donors.map((d) => d._id) } }, { $inc: { 'donor.alertsSent': 1 } });
  const byId = new Map(donors.map((d) => [String(d._id), d]));
  for (const a of alerts) {
    const d = byId.get(String(a.donor));
    notifyUser(d, 'alert', { r: request, bank, token: a.token }, {
      buttons: alertButtons(a._id, d.lang),
      waTemplateParams: [groupLabel(request.bloodGroup), COMPONENT[d.lang === 'kn' ? 'kn' : 'en'][request.component], bank.hospitalName, fmt(request.deadline)],
    });
    realtime.donorAlertsChanged(d._id);
  }
  return alerts;
}

/** Send one batch. Moves outward through the rings until it finds donors or runs out. */
async function runBatch(requestId) {
  const now = new Date();
  // Take a short lock so two servers or ticks never send the same batch.
  const request = await Request.findOneAndUpdate(
    {
      _id: requestId,
      status: 'searching',
      'search.nextBatchAt': { $lte: now },
      $or: [{ 'search.lockedUntil': null }, { 'search.lockedUntil': { $lt: now } }],
    },
    { $set: { 'search.lockedUntil': new Date(now.getTime() + 60_000) } },
    { new: true }
  );
  if (!request) return null;

  try {
    const bank = await BloodBank.findById(request.bloodBank);
    const rings = request.search.rings;

    // Real mode: alert the linked real phones (Telegram) first, wherever they are in the district
    if (request.alertMode === 'real' && config.telegram.enabled && !request.search.realSent) {
      request.search.realSent = true;
      const real = await findCandidates(request, bank, 0, Math.max(1, config.telegram.realNumbers.length), { realOnly: true });
      if (real.length) {
        await sendBatch(request, bank, 0, real, false);
        log(request, `Real alerts: ${real.length} linked phone${real.length > 1 ? 's' : ''} alerted on Telegram first`);
        request.search.nextBatchAt = new Date(Date.now() + waitMs(request));
        await request.save();
        realtime.requestChanged(request);
        return request;
      }
      log(request, 'Real alerts: no linked phone is an eligible match for this request; continuing with the normal search');
    }

    for (;;) {
      while (request.search.ringIndex < rings.length) {
        const i = request.search.ringIndex;
        const unverified = !!request.search.unverifiedPhase;
        const donors = await findCandidates(request, bank, i, config.search.batchSize, { unverified });
        if (donors.length) {
          const alerts = await sendBatch(request, bank, i, donors, unverified);
          log(request, `Ring ${i + 1} (${ringLabel(rings, i)}): batch ${request.search.batch} sent to ${donors.length} ${unverified ? 'unverified ' : ''}donor${donors.length > 1 ? 's' : ''}`);
          request.search.nextBatchAt = new Date(Date.now() + waitMs(request));
          await request.save();
          realtime.requestChanged(request);
          if (config.demoAutoRespond) require('./demoResponder').schedule(alerts, donors);
          return request;
        }
        log(request, `Ring ${i + 1} (${ringLabel(rings, i)}): no more eligible ${unverified ? 'unverified ' : 'verified '}donors`);
        request.search.ringIndex += 1;
      }
      // Rare groups: when no verified donor is left, ask unverified donors as a last resort.
      // The blood bank tests their blood group before any donation.
      if (RARE_GROUPS.includes(request.bloodGroup) && !request.search.unverifiedPhase) {
        request.search.unverifiedPhase = true;
        request.search.ringIndex = 0;
        log(request, 'No verified donor left: asking unverified donors as a last resort (blood bank tests them first)');
        continue;
      }
      break;
    }

    // Every ring tried. Keep the request open: alerted donors can still accept.
    request.search.exhausted = true;
    request.search.nextBatchAt = null;
    log(request, 'Searched the whole district. Waiting for alerted donors; blood bank notified.');
    await request.save();
    realtime.requestChanged(request);
    return request;
  } finally {
    await Request.updateOne({ _id: request._id }, { $set: { 'search.lockedUntil': null } });
  }
}

/** Called by staff after the offline check. */
async function startSearch(request) {
  request.status = 'searching';
  request.search = {
    rings: ringsFor(request),
    ringIndex: 0,
    batch: 0,
    nextBatchAt: new Date(),
    exhausted: false,
    unverifiedPhase: false,
    startedAt: new Date(),
  };
  if (RARE_GROUPS.includes(request.bloodGroup)) log(request, 'Rare group: searching the whole district straight away');
  await request.save();
  return runBatch(request._id);
}

/** Stop the search: close open alerts, cancel pending calls and thank those donors. */
async function closeOpenAlerts(request, notify = true) {
  const open = await Alert.find({ request: request._id, status: 'sent' }).populate('donor', 'phone lang');
  if (!open.length) return 0;
  const ids = open.map((a) => a._id);
  await Alert.updateMany({ _id: { $in: ids } }, { $set: { status: 'closed' } });
  await Alert.updateMany({ _id: { $in: ids }, 'call.status': 'scheduled' }, { $set: { 'call.status': 'cancelled' } });
  for (const a of open) {
    if (notify) notifyUser(a.donor, 'notNeeded', { r: request });
    realtime.donorAlertsChanged(a.donor._id);
  }
  return open.length;
}

/**
 * A donor answers an alert (website, SMS link, chat, WhatsApp, voice call or the demo responder).
 * Returns { outcome, alert } where outcome is one of:
 * accepted | backup | declined | not_needed | already_answered
 */
async function respond(alertId, action, via = 'app') {
  const alert = await Alert.findById(alertId);
  if (!alert) throw Object.assign(new Error('Alert not found'), { status: 404 });
  if (alert.status !== 'sent') return { outcome: alert.status === 'closed' ? 'not_needed' : 'already_answered', alert };

  const donor = await User.findById(alert.donor);
  const now = new Date();
  // An answer by any channel cancels the pending call; an answer by call records the key press.
  const callStatus = via === 'call' ? (action === 'accept' ? 'yes' : 'no') : alert.call?.status === 'scheduled' ? 'cancelled' : alert.call?.status;

  if (action === 'decline') {
    alert.status = 'declined';
    alert.respondedAt = now;
    alert.respondedVia = via;
    if (alert.call) alert.call.status = callStatus;
    await alert.save();
    await User.updateOne({ _id: donor._id }, { $inc: { 'donor.alertsAnswered': 1 } });
    const request = await Request.findById(alert.request);
    realtime.requestChanged(request);
    realtime.donorAlertsChanged(donor._id);
    return { outcome: 'declined', alert };
  }

  // Accept: count atomically so two donors can't both take the last place.
  const request = await Request.findOneAndUpdate(
    { _id: alert.request, status: { $in: OPEN_STATUSES }, $expr: { $lt: ['$acceptedCount', { $add: ['$units', '$backups'] }] } },
    { $inc: { acceptedCount: 1 } },
    { new: true }
  );

  if (!request) {
    alert.status = 'closed';
    if (alert.call?.status === 'scheduled') alert.call.status = 'cancelled';
    await alert.save();
    realtime.donorAlertsChanged(donor._id);
    return { outcome: 'not_needed', alert };
  }

  const isPrimary = request.acceptedCount <= request.units;
  alert.status = 'accepted';
  alert.role = isPrimary ? 'primary' : 'backup';
  alert.arrival = isPrimary ? 'expected' : null;
  alert.respondedAt = now;
  alert.respondedVia = via;
  if (alert.call) alert.call.status = callStatus;
  await alert.save();
  await User.updateOne({ _id: donor._id }, { $inc: { 'donor.alertsAnswered': 1 } });

  const bank = await BloodBank.findById(request.bloodBank);
  const cancelButton = [{ id: `cancel:${alert._id}`, label: donor.lang === 'kn' ? 'ಬರಲು ಆಗುವುದಿಲ್ಲ' : "I can't come" }];
  if (isPrimary) notifyUser(donor, 'accepted', { bank, r: request, token: alert.token }, { buttons: cancelButton });
  else notifyUser(donor, 'backup', { r: request }, { buttons: cancelButton });
  log(request, `Donor #${donor.donor?.code} accepted${isPrimary ? '' : ' as backup'}${via === 'call' ? ' on the phone call' : ''} (${alert.distanceKm} km)`);

  if (request.acceptedCount >= request.units + request.backups) {
    request.status = 'fulfilled';
    request.search.nextBatchAt = null;
    const closed = await closeOpenAlerts(request);
    log(request, `Enough donors accepted. Alerts stopped${closed ? `; ${closed} other donor${closed > 1 ? 's' : ''} thanked` : ''}`);
    const requester = await User.findById(request.raisedBy);
    if (requester) notifyUser(requester, 'reqFulfilled', { r: request });
  }
  await request.save();
  realtime.requestChanged(request);
  realtime.donorAlertsChanged(donor._id);
  return { outcome: isPrimary ? 'accepted' : 'backup', alert };
}

/**
 * An accepted donor won't donate (no-show, deferred at screening, or cancelled).
 * Promote the first backup straight away; if places are now short, resume the search.
 */
async function releaseDonor(alertId, arrival) {
  const alert = await Alert.findById(alertId);
  if (!alert || alert.status !== 'accepted') throw Object.assign(new Error('Donor is not accepted for this request'), { status: 400 });
  if (alert.arrival === 'donated') throw Object.assign(new Error('Donation already confirmed'), { status: 400 });
  if (['no_show', 'deferred', 'cancelled_by_donor'].includes(alert.arrival)) throw Object.assign(new Error('Already released'), { status: 400 });

  const wasPrimary = alert.role === 'primary';
  alert.arrival = arrival;
  await alert.save();
  if (arrival === 'no_show') await User.updateOne({ _id: alert.donor }, { $inc: { 'donor.noShows': 1 } });

  const request = await Request.findByIdAndUpdate(alert.request, { $inc: { acceptedCount: -1 } }, { new: true });
  const bank = await BloodBank.findById(request.bloodBank);
  const what = { no_show: 'did not come', deferred: 'was deferred at screening', cancelled_by_donor: 'cancelled' }[arrival];
  log(request, `A ${wasPrimary ? 'donor' : 'backup donor'} ${what}`);

  if (wasPrimary) {
    const backup = await Alert.findOne({ request: request._id, status: 'accepted', role: 'backup', arrival: null }).sort({ respondedAt: 1 }).populate('donor', 'phone lang donor.code');
    if (backup) {
      backup.role = 'primary';
      backup.arrival = 'expected';
      await backup.save();
      notifyUser(backup.donor, 'promoted', { bank, r: request, token: backup.token }, { buttons: [{ id: `cancel:${backup._id}`, label: backup.donor.lang === 'kn' ? 'ಬರಲು ಆಗುವುದಿಲ್ಲ' : "I can't come" }] });
      log(request, `Backup donor #${backup.donor.donor?.code} alerted straight away`);
      realtime.donorAlertsChanged(backup.donor._id);
    }
  }

  // Places short again (we lost a primary or a backup): keep searching if time remains.
  if (request.acceptedCount < request.units + request.backups && OPEN_STATUSES.includes(request.status) && request.deadline > new Date()) {
    if (request.status === 'fulfilled') log(request, 'Search resumed to find a new backup');
    request.status = 'searching';
    request.search.exhausted = false;
    request.search.nextBatchAt = new Date();
  }
  await request.save();
  realtime.requestChanged(request);
  realtime.donorAlertsChanged(alert.donor);
  return { alert, request };
}

// ---------------------------------------------------------------- automatic calls

/** Call donors whose alert is still unanswered after the waiting time. */
async function processCalls(now = new Date()) {
  const due = await Alert.find({ status: 'sent', 'call.status': 'scheduled', 'call.dueAt': { $lte: now } }).limit(50).select('_id');
  for (const { _id } of due) {
    // Claim it, so only one server places the call
    const alert = await Alert.findOneAndUpdate({ _id, status: 'sent', 'call.status': 'scheduled' }, { $set: { 'call.status': 'calling', 'call.placedAt': new Date() } }, { new: true });
    if (!alert) continue;
    const request = await Request.findById(alert.request);
    if (!request || !OPEN_STATUSES.includes(request.status) || request.acceptedCount >= request.units + request.backups) {
      await Alert.updateOne({ _id }, { $set: { 'call.status': 'cancelled' } });
      continue;
    }
    if (!request.emergency && isNight(now)) {
      await Alert.updateOne({ _id }, { $set: { 'call.status': 'skipped_night' } });
      continue;
    }
    const [donor, bank] = await Promise.all([User.findById(alert.donor).select('phone lang demo donor.code'), BloodBank.findById(request.bloodBank)]);
    const result = await placeCall({ to: donor.phone, lang: donor.lang, request, bank, token: alert.token });
    await Alert.updateOne({ _id }, { $set: result.ok ? { 'call.providerId': result.providerId } : { 'call.status': 'failed' } });
    if (result.ok) {
      await Request.updateOne({ _id: request._id }, { $push: { timeline: { at: new Date(), text: `📞 Automatic call to donor #${donor.donor?.code} (no answer to the alert yet)` } } });
      realtime.requestChanged(request);
      if (config.demoAutoRespond && donor.demo) require('./demoResponder').answerCall(alert);
    }
  }
}

/** The key the donor pressed on the call: 1 = can donate, 2 = can't, anything else = no answer. */
async function handleCallKey(alertToken, digit) {
  const alert = await Alert.findOne({ token: alertToken });
  if (!alert) return { outcome: 'unknown' };
  if (digit === '1' || digit === '2') {
    if (alert.status !== 'sent') {
      await Alert.updateOne({ _id: alert._id }, { $set: { 'call.status': digit === '1' ? 'yes' : 'no' } });
      return { outcome: alert.status === 'closed' ? 'not_needed' : 'already_answered' };
    }
    return respond(alert._id, digit === '1' ? 'accept' : 'decline', 'call');
  }
  await Alert.updateOne({ _id: alert._id, 'call.status': 'calling' }, { $set: { 'call.status': 'no_answer' } });
  return { outcome: 'no_answer' };
}

// ---------------------------------------------------------------- scheduler

/** Expire requests whose deadline has passed, send batches that are due, place calls. */
async function tick() {
  const now = new Date();
  const overdue = await Request.find({ status: { $in: ['pending_verification', 'searching'] }, deadline: { $lt: now } }).select('_id');
  for (const { _id } of overdue) {
    // Claim it atomically so it's expired (and donors told) only once
    const r = await Request.findOneAndUpdate({ _id, status: { $in: ['pending_verification', 'searching'] } }, { $set: { status: 'expired', 'search.nextBatchAt': null } }, { new: true });
    if (!r) continue;
    r.timeline.push({ at: new Date(), text: 'Deadline passed; request expired' });
    await r.save();
    await closeOpenAlerts(r, false);
    realtime.requestChanged(r);
  }

  const due = await Request.find({ status: 'searching', 'search.nextBatchAt': { $lte: now } }).select('_id');
  for (const { _id } of due) {
    try {
      await runBatch(_id);
    } catch (err) {
      console.error(`Batch for ${_id} failed:`, err.message);
    }
  }
  if (config.calls.enabled) await processCalls(now);
}

/** With several servers, only the one holding this lock runs the scheduler. */
async function holdSchedulerLock(ttlMs = 15000) {
  const now = new Date();
  try {
    const lock = await Lock.findOneAndUpdate(
      { _id: 'scheduler', $or: [{ owner: INSTANCE }, { until: { $lt: now } }] },
      { $set: { owner: INSTANCE, until: new Date(now.getTime() + ttlMs) } },
      { upsert: true, new: true }
    );
    return lock.owner === INSTANCE;
  } catch (err) {
    if (err.code === 11000) return false; // another server holds it
    throw err;
  }
}

let timer = null;
function startScheduler(everyMs = 5000) {
  if (timer) return;
  const run = async () => {
    if (await holdSchedulerLock()) await tick();
  };
  timer = setInterval(() => run().catch((e) => console.error('Scheduler error:', e.message)), everyMs);
  console.log(`⏱  Donor search scheduler ready on ${INSTANCE} (batch every ${config.search.waitSec}s, calls after ${config.calls.afterSec.normal}s)`);
}
function stopScheduler() {
  clearInterval(timer);
  timer = null;
}

module.exports = {
  startSearch,
  runBatch,
  respond,
  releaseDonor,
  closeOpenAlerts,
  processCalls,
  handleCallKey,
  tick,
  startScheduler,
  stopScheduler,
  holdSchedulerLock,
  ringsFor,
  ringBounds,
  ringLabel,
  callDelaySec,
  isNight,
  alertButtons,
  DISTRICT,
};
