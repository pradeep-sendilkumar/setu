// Check-up appointments: a new donor books a slot at a blood bank, where staff test
// the blood group and do the basic screening before the donor is used in searches.
const { User, BloodBank } = require('../models');

const SLOT_MIN = 30;
const IST = '+05:30';

/** Today and the next days as YYYY-MM-DD in India. */
function nextDays(n = 4, from = new Date()) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const d = new Date(from.getTime() + i * 86400000);
    out.push(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d)); // en-CA gives YYYY-MM-DD
  }
  return out;
}

/** All slot start times of a day at a blood bank (Dates). */
function daySlots(bank, date) {
  const { from = 9, to = 16 } = bank.checkupHours || {};
  const slots = [];
  for (let m = from * 60; m < to * 60; m += SLOT_MIN) {
    const hh = String(Math.floor(m / 60)).padStart(2, '0');
    const mm = String(m % 60).padStart(2, '0');
    slots.push(new Date(`${date}T${hh}:${mm}:00${IST}`));
  }
  return slots;
}

/** Free slots (in the future, not full) for a blood bank on a day. */
async function freeSlots(bankId, date, now = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
  const bank = await BloodBank.findOne({ _id: bankId, active: true });
  if (!bank) return [];
  const slots = daySlots(bank, date).filter((s) => s.getTime() > now.getTime() + 30 * 60000);
  if (!slots.length) return [];
  const booked = await User.aggregate([
    { $match: { 'donor.verification.bloodBank': bank._id, 'donor.verification.status': 'scheduled', 'donor.verification.appointmentAt': { $gte: slots[0], $lte: slots[slots.length - 1] } } },
    { $group: { _id: '$donor.verification.appointmentAt', n: { $sum: 1 } } },
  ]);
  const count = new Map(booked.map((b) => [new Date(b._id).getTime(), b.n]));
  const perSlot = bank.checkupsPerSlot || 2;
  return slots.filter((s) => (count.get(s.getTime()) || 0) < perSlot);
}

/** Can this donor book a check-up now? Returns null or a reason. */
function cannotBook(user, now = new Date()) {
  const v = user.donor?.verification;
  if (!user.donor) return 'Register as a donor first';
  if (v?.status === 'verified') return 'You are already verified';
  if (v?.status === 'not_eligible' && v.recheckAt && new Date(v.recheckAt) > now) return `You can book again from ${new Date(v.recheckAt).toDateString()}`;
  return null;
}

/** Book a slot. Throws an Error with .status on a problem. */
async function book(user, bankId, at) {
  const reason = cannotBook(user);
  if (reason) throw Object.assign(new Error(reason), { status: 400 });
  const when = new Date(at);
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(when);
  const free = await freeSlots(bankId, date);
  if (!free.some((s) => s.getTime() === when.getTime())) throw Object.assign(new Error('That time is no longer free. Please pick another.'), { status: 409 });
  const bank = await BloodBank.findById(bankId);
  const v = user.donor.verification || {};
  user.donor.verification = { ...(v.toObject ? v.toObject() : v), status: 'scheduled', bloodBank: bank._id, appointmentAt: when, reason: undefined };
  await user.save();
  return { bank, at: when };
}

async function cancel(user) {
  const v = user.donor?.verification;
  if (!v || v.status !== 'scheduled') throw Object.assign(new Error('No check-up booked'), { status: 400 });
  v.status = 'pending';
  v.appointmentAt = undefined;
  v.bloodBank = undefined;
  await user.save();
}

module.exports = { nextDays, daySlots, freeSlots, cannotBook, book, cancel, SLOT_MIN };
