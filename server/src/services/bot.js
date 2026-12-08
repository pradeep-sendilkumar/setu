// RaktSetu chatbot: the same brain for the website chat and WhatsApp.
// It understands a message (buttons and built-in rules), then RaktSetu's
// own code does the action. Replies are fixed texts in English or Kannada: the bot never
// invents medical advice, never shares phone numbers and never decides who can donate.
const config = require('../config');
const mongoose = require('mongoose');
const { User, Alert, BloodBank, Chat } = require('../models');
const { parseText, parseButton, hasKannada } = require('./intents');
const matcher = require('./matcher');
const checkups = require('./checkups');
const chatStore = require('./chatStore');
const { nextEligibleDate } = require('./eligibility');
const { groupLabel, fmt, fmtDay, COMPONENT, message } = require('./messages');
const { sendSms } = require('./sms');
const realtime = require('./realtime');

const OPEN = ['searching', 'fulfilled'];

// ---- texts ----------------------------------------------------------------
const T = {
  en: {
    hello: (name) => `Namaskara${name ? ' ' + name : ''}! I'm the RaktSetu assistant. How can I help?`,
    menu: 'Choose an option, or just type your question.',
    notDonor: (url) => `You're not registered as a donor yet. Register here: ${url}/donate`,
    noOpenAlert: 'You have no open blood request to answer right now. Thank you for being ready!',
    eligibleNow: 'You can donate now. We will alert you when a verified request near you needs your blood group.',
    eligibleOn: (d) => `You can donate again from ${d}.`,
    plateletSooner: (d) => `For platelet requests (apheresis) you can be alerted from ${d}.`,
    availOff: "Done: alerts are paused. Type \"I'm back\" or tap below when you're available again.",
    availOn: 'Welcome back! Alerts are switched on again.',
    statusVerified: (g) => `You're a verified donor ✓ (tested blood group ${g}).`,
    statusPending: 'Your registration is waiting for a check-up at a blood bank. You will be alerted only after staff verify you.',
    statusScheduled: (bank, at) => `Your check-up is booked at ${bank} on ${at}. Please bring an ID.`,
    statusNotEligible: (reason, d) => `At your last check-up you couldn't donate (${reason}). You can book again from ${d}.`,
    chooseBank: 'Which blood bank would you like to visit for your check-up?',
    chooseDay: (bank) => `${bank}: choose a day.`,
    chooseSlot: (day) => `Free times on ${day}:`,
    noSlots: 'No free times that day. Please choose another day.',
    booked: (bank, at) => `Booked ✓ Check-up at ${bank} on ${at}. Please bring an ID. The blood bank will test your blood group.`,
    cancelled: 'Your check-up booking is cancelled.',
    stockNone: (g) => `No blood bank has reported ${g} stock right now. You can raise a verified request and we will alert donors.`,
    stockLine: (b, units, ago) => `• ${b}: ${units} units (updated ${ago})`,
    stockHead: (g, c) => `${g} ${c} available now:`,
    askGroup: 'Which blood group? For example: "Is O+ available?"',
    needBlood: (url) => `Please raise a verified request: ${url}/need-blood\nIt needs a registered hospital. The blood bank checks it, then we alert nearby donors 5 at a time.`,
    banks: 'Blood banks on RaktSetu:',
    human: (help) => `I'm an automatic assistant. To talk to a person, please call the blood bank${help ? ` (${help})` : ' directly'}. Type "blood banks" to see their numbers.`,
    medical: (help) => `I can't give medical advice. The blood bank doctor decides who can donate at the check-up. For questions about your health, please call the blood bank${help ? ` (${help})` : ''}.`,
    thanks: 'Thank you! Every donation can save a life ❤️',
    unknown: "Sorry, I didn't understand. Choose an option below, or switch to Real AI for any question.",
    cantComeConfirm: 'You agreed to donate for this request. If you can’t come, we will alert the backup donor straight away. Confirm?',
    released: 'Thanks for telling us. A backup donor has been alerted.',
    accepted: 'Thank you! You are confirmed. Details have been sent to you.',
    backup: "Thank you! You're a backup donor. We'll message you only if needed.",
    declined: "Thanks for letting us know. We'll ask other donors.",
    notNeeded: 'Enough donors have come forward for this request. Thank you for being ready!',
    already: 'You have already answered this request.',
    staffWillReply: 'Thanks. A staff member will reply here.',
  },
  kn: {
    hello: (name) => `ನಮಸ್ಕಾರ${name ? ' ' + name : ''}! ನಾನು ರಕ್ತಸೇತು ಸಹಾಯಕ. ಹೇಗೆ ಸಹಾಯ ಮಾಡಲಿ?`,
    menu: 'ಒಂದು ಆಯ್ಕೆ ಮಾಡಿ ಅಥವಾ ನಿಮ್ಮ ಪ್ರಶ್ನೆ ಬರೆಯಿರಿ.',
    notDonor: (url) => `ನೀವು ಇನ್ನೂ ದಾನಿಯಾಗಿ ನೋಂದಾಯಿಸಿಲ್ಲ. ಇಲ್ಲಿ ನೋಂದಾಯಿಸಿ: ${url}/donate`,
    noOpenAlert: 'ಈಗ ಉತ್ತರಿಸಲು ಯಾವುದೇ ವಿನಂತಿ ಇಲ್ಲ. ಸಿದ್ಧರಾಗಿದ್ದಕ್ಕೆ ಧನ್ಯವಾದ!',
    eligibleNow: 'ನೀವು ಈಗ ದಾನ ಮಾಡಬಹುದು. ಹತ್ತಿರ ಅಗತ್ಯವಿದ್ದಾಗ ತಿಳಿಸುತ್ತೇವೆ.',
    eligibleOn: (d) => `${d}ರಿಂದ ಮತ್ತೆ ದಾನ ಮಾಡಬಹುದು.`,
    plateletSooner: (d) => `ಪ್ಲೇಟ್‌ಲೆಟ್ ವಿನಂತಿಗಳಿಗೆ ${d}ರಿಂದ ತಿಳಿಸಬಹುದು.`,
    availOff: 'ಆಯಿತು: ಸೂಚನೆಗಳನ್ನು ನಿಲ್ಲಿಸಲಾಗಿದೆ. ಮತ್ತೆ ಲಭ್ಯವಾದಾಗ ಕೆಳಗೆ ಒತ್ತಿ.',
    availOn: 'ಮರಳಿ ಸ್ವಾಗತ! ಸೂಚನೆಗಳು ಮತ್ತೆ ಆನ್ ಆಗಿವೆ.',
    statusVerified: (g) => `ನೀವು ಪರಿಶೀಲಿತ ದಾನಿ ✓ (ಪರೀಕ್ಷಿತ ರಕ್ತದ ಗುಂಪು ${g}).`,
    statusPending: 'ನಿಮ್ಮ ನೋಂದಣಿ ರಕ್ತ ನಿಧಿಯ ತಪಾಸಣೆಗೆ ಕಾಯುತ್ತಿದೆ. ಸಿಬ್ಬಂದಿ ಪರಿಶೀಲಿಸಿದ ನಂತರವೇ ಸೂಚನೆ ಬರುತ್ತದೆ.',
    statusScheduled: (bank, at) => `${bank}ನಲ್ಲಿ ${at} ತಪಾಸಣೆ ಬುಕ್ ಆಗಿದೆ. ಗುರುತಿನ ಚೀಟಿ ತನ್ನಿ.`,
    statusNotEligible: (reason, d) => `ಕೊನೆಯ ತಪಾಸಣೆಯಲ್ಲಿ ದಾನ ಸಾಧ್ಯವಾಗಲಿಲ್ಲ (${reason}). ${d}ರಿಂದ ಮತ್ತೆ ಬುಕ್ ಮಾಡಿ.`,
    chooseBank: 'ತಪಾಸಣೆಗೆ ಯಾವ ರಕ್ತ ನಿಧಿಗೆ ಹೋಗುತ್ತೀರಿ?',
    chooseDay: (bank) => `${bank}: ದಿನ ಆಯ್ಕೆಮಾಡಿ.`,
    chooseSlot: (day) => `${day} ಲಭ್ಯ ಸಮಯಗಳು:`,
    noSlots: 'ಆ ದಿನ ಸಮಯ ಖಾಲಿ ಇಲ್ಲ. ಬೇರೆ ದಿನ ಆಯ್ಕೆಮಾಡಿ.',
    booked: (bank, at) => `ಬುಕ್ ಆಗಿದೆ ✓ ${bank}ನಲ್ಲಿ ${at} ತಪಾಸಣೆ. ಗುರುತಿನ ಚೀಟಿ ತನ್ನಿ.`,
    cancelled: 'ನಿಮ್ಮ ತಪಾಸಣೆ ಬುಕಿಂಗ್ ರದ್ದಾಗಿದೆ.',
    stockNone: (g) => `ಈಗ ಯಾವ ರಕ್ತ ನಿಧಿಯೂ ${g} ದಾಸ್ತಾನು ವರದಿ ಮಾಡಿಲ್ಲ. ಪರಿಶೀಲಿತ ವಿನಂತಿ ಸಲ್ಲಿಸಿ.`,
    stockLine: (b, units, ago) => `• ${b}: ${units} ಯೂನಿಟ್ (${ago})`,
    stockHead: (g, c) => `ಈಗ ಲಭ್ಯ ${g} ${c}:`,
    askGroup: 'ಯಾವ ರಕ್ತದ ಗುಂಪು? ಉದಾ: "O+ ಇದೆಯಾ?"',
    needBlood: (url) => `ದಯವಿಟ್ಟು ಪರಿಶೀಲಿತ ವಿನಂತಿ ಸಲ್ಲಿಸಿ: ${url}/need-blood\nನೋಂದಾಯಿತ ಆಸ್ಪತ್ರೆ ಬೇಕು.`,
    banks: 'ರಕ್ತಸೇತುವಿನ ರಕ್ತ ನಿಧಿಗಳು:',
    human: (help) => `ನಾನು ಸ್ವಯಂಚಾಲಿತ ಸಹಾಯಕ. ವ್ಯಕ್ತಿಯ ಜೊತೆ ಮಾತನಾಡಲು ರಕ್ತ ನಿಧಿಗೆ ಕರೆ ಮಾಡಿ${help ? ` (${help})` : ''}. ಸಂಖ್ಯೆಗಳಿಗಾಗಿ "ರಕ್ತ ನಿಧಿ" ಎಂದು ಬರೆಯಿರಿ.`,
    medical: (help) => `ನಾನು ವೈದ್ಯಕೀಯ ಸಲಹೆ ನೀಡಲಾರೆ. ತಪಾಸಣೆಯಲ್ಲಿ ರಕ್ತ ನಿಧಿಯ ವೈದ್ಯರು ನಿರ್ಧರಿಸುತ್ತಾರೆ. ಆರೋಗ್ಯದ ಪ್ರಶ್ನೆಗಳಿಗೆ ರಕ್ತ ನಿಧಿಗೆ ಕರೆ ಮಾಡಿ${help ? ` (${help})` : ''}.`,
    thanks: 'ಧನ್ಯವಾದಗಳು! ಪ್ರತಿ ದಾನ ಒಂದು ಜೀವ ಉಳಿಸಬಹುದು ❤️',
    unknown: 'ಕ್ಷಮಿಸಿ, ಅರ್ಥವಾಗಲಿಲ್ಲ. ಕೆಳಗಿನ ಆಯ್ಕೆ ಮಾಡಿ ಅಥವಾ Real AI ಬಳಸಿ.',
    cantComeConfirm: 'ನೀವು ಈ ವಿನಂತಿಗೆ ಒಪ್ಪಿದ್ದೀರಿ. ಬರಲಾಗದಿದ್ದರೆ ತಕ್ಷಣ ಬ್ಯಾಕಪ್ ದಾನಿಗೆ ತಿಳಿಸುತ್ತೇವೆ. ದೃಢಪಡಿಸುತ್ತೀರಾ?',
    released: 'ತಿಳಿಸಿದ್ದಕ್ಕೆ ಧನ್ಯವಾದ. ಬ್ಯಾಕಪ್ ದಾನಿಗೆ ತಿಳಿಸಲಾಗಿದೆ.',
    accepted: 'ಧನ್ಯವಾದಗಳು! ನಿಮ್ಮ ಒಪ್ಪಿಗೆ ದೃಢಪಟ್ಟಿದೆ.',
    backup: 'ಧನ್ಯವಾದಗಳು! ನೀವು ಬ್ಯಾಕಪ್ ದಾನಿ. ಅಗತ್ಯವಿದ್ದರೆ ಮಾತ್ರ ತಿಳಿಸುತ್ತೇವೆ.',
    declined: 'ತಿಳಿಸಿದ್ದಕ್ಕೆ ಧನ್ಯವಾದ. ಬೇರೆ ದಾನಿಗಳನ್ನು ಕೇಳುತ್ತೇವೆ.',
    notNeeded: 'ಸಾಕಷ್ಟು ದಾನಿಗಳು ಸಿಕ್ಕಿದ್ದಾರೆ. ಸಿದ್ಧರಾಗಿದ್ದಕ್ಕೆ ಧನ್ಯವಾದ!',
    already: 'ನೀವು ಈಗಾಗಲೇ ಈ ವಿನಂತಿಗೆ ಉತ್ತರಿಸಿದ್ದೀರಿ.',
    staffWillReply: 'ಧನ್ಯವಾದ. ಸಿಬ್ಬಂದಿ ಇಲ್ಲಿ ಉತ್ತರಿಸುತ್ತಾರೆ.',
  },
};

const LABELS = {
  en: { eligible: 'Next eligible date', off: 'Pause alerts', on: 'Resume alerts', book: 'Book check-up', status: 'My status', stock: 'Blood stock', banks: 'Blood banks', need: 'I need blood', yesCant: "Yes, I can't come", keep: 'I will come', cancelBooking: 'Cancel booking' },
  kn: { eligible: 'ಮುಂದಿನ ದಾನ ದಿನ', off: 'ಸೂಚನೆ ನಿಲ್ಲಿಸಿ', on: 'ಸೂಚನೆ ಆನ್', book: 'ತಪಾಸಣೆ ಬುಕ್', status: 'ನನ್ನ ಸ್ಥಿತಿ', stock: 'ರಕ್ತ ದಾಸ್ತಾನು', banks: 'ರಕ್ತ ನಿಧಿಗಳು', need: 'ರಕ್ತ ಬೇಕು', yesCant: 'ಹೌದು, ಬರಲಾಗದು', keep: 'ನಾನು ಬರುತ್ತೇನೆ', cancelBooking: 'ಬುಕಿಂಗ್ ರದ್ದು' },
};

function menuButtons(user, lang) {
  const L = LABELS[lang];
  const d = user.donor;
  if (!d) return [{ id: 'need', label: L.need }, { id: 'stock', label: L.stock }, { id: 'banks', label: L.banks }];
  const b = [];
  if (d.verification?.status !== 'verified') b.push({ id: 'book', label: L.book });
  b.push({ id: 'eligible', label: L.eligible });
  b.push(d.available ? { id: 'avail:off', label: L.off } : { id: 'avail:on', label: L.on });
  b.push({ id: 'status', label: L.status }, { id: 'stock', label: L.stock }, { id: 'banks', label: L.banks });
  return b;
}

const dayLabel = (date, lang) => new Date(`${date}T12:00:00+05:30`).toLocaleDateString(lang === 'kn' ? 'kn-IN' : 'en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short' });
const timeLabel = (d) => new Date(d).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });
const ago = (d) => {
  if (!d) return 'never';
  const h = Math.round((Date.now() - new Date(d).getTime()) / 3600000);
  return h < 1 ? 'just now' : h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
};

// ---- actions --------------------------------------------------------------
async function latestOpenAlert(userId) {
  const alerts = await Alert.find({ donor: userId, status: 'sent' }).sort({ createdAt: -1 }).limit(5).populate('request', 'status');
  return alerts.find((a) => OPEN.includes(a.request?.status)) || null;
}
async function latestAcceptedAlert(userId) {
  const alerts = await Alert.find({ donor: userId, status: 'accepted', arrival: { $in: ['expected', null] } }).sort({ respondedAt: -1 }).limit(5).populate('request', 'status');
  return alerts.find((a) => OPEN.includes(a.request?.status)) || null;
}

async function answerAlert(user, alertId, action, via, t) {
  const alert = await Alert.findById(alertId);
  if (!alert || String(alert.donor) !== String(user._id)) return [{ text: t.noOpenAlert }];
  if (action === 'cancel') {
    try {
      await matcher.releaseDonor(alert._id, 'cancelled_by_donor');
      return [{ text: t.released }];
    } catch {
      return [{ text: t.already }];
    }
  }
  const { outcome } = await matcher.respond(alert._id, action, via);
  // The confirmation with details arrives as its own message from notify; keep this short.
  const map = { accepted: null, backup: null, declined: t.declined, not_needed: t.notNeeded, already_answered: t.already };
  return map[outcome] ? [{ text: map[outcome] }] : [];
}

async function stockReply(group, taluk, t, lang) {
  if (!group) return [{ text: t.askGroup }];
  const banks = await BloodBank.find({ active: true, ...(taluk ? { taluk } : {}) });
  const comps = ['packed_red_cells', 'whole_blood'];
  const lines = banks
    .map((b) => ({ b, units: b.stock.filter((s) => s.group === group && comps.includes(s.component)).reduce((n, s) => n + s.units, 0) }))
    .filter((x) => x.units > 0)
    .sort((a, b) => b.units - a.units)
    .map((x) => t.stockLine(x.b.name, x.units, ago(x.b.stockUpdatedAt)));
  if (!lines.length) return [{ text: t.stockNone(groupLabel(group)) }];
  return [{ text: `${t.stockHead(groupLabel(group), COMPONENT[lang].packed_red_cells)}\n${lines.join('\n')}` }];
}

async function bookingFlow(user, step, args, t, lang, chat) {
  const L = LABELS[lang];
  if (!user.donor) return [{ text: t.notDonor(config.clientUrl) }];
  const v = user.donor.verification;
  if (step === 'start') {
    if (v?.status === 'verified') return [{ text: t.statusVerified(groupLabel(user.donor.bloodGroup)) }];
    if (v?.status === 'scheduled') {
      const bank = await BloodBank.findById(v.bloodBank);
      return [{ text: t.statusScheduled(bank?.name || '', fmt(v.appointmentAt)), buttons: [{ id: 'unbook', label: L.cancelBooking }] }];
    }
    const reason = checkups.cannotBook(user);
    if (reason) return [{ text: reason }];
    const banks = await BloodBank.find({ active: true }).sort({ name: 1 });
    return [{ text: t.chooseBank, buttons: banks.map((b) => ({ id: `bank:${b._id}`, label: b.name })) }];
  }
  if (step === 'bank') {
    const bank = await BloodBank.findById(args[0]);
    if (!bank) return [{ text: t.unknown }];
    return [{ text: t.chooseDay(bank.name), buttons: checkups.nextDays(4).map((d) => ({ id: `day:${bank._id}|${d}`, label: dayLabel(d, lang) })) }];
  }
  if (step === 'day') {
    const [bankId, date] = args;
    const free = await checkups.freeSlots(bankId, date);
    if (!free.length) return [{ text: t.noSlots, buttons: checkups.nextDays(4).map((d) => ({ id: `day:${bankId}|${d}`, label: dayLabel(d, lang) })) }];
    return [{ text: t.chooseSlot(dayLabel(date, lang)), buttons: free.slice(0, 10).map((s) => ({ id: `slot:${bankId}|${s.toISOString()}`, label: timeLabel(s) })) }];
  }
  if (step === 'slot') {
    const [bankId, at] = args;
    try {
      const { bank, at: when } = await checkups.book(user, bankId, at);
      sendSms(user.phone, message('checkupBooked', user.lang, { bank, at: when }));
      realtime.profileChanged(user._id);
      return [{ text: t.booked(bank.name, fmt(when)) }];
    } catch (err) {
      return [{ text: err.message }];
    }
  }
  if (step === 'unbook') {
    try {
      await checkups.cancel(user);
      realtime.profileChanged(user._id);
      return [{ text: t.cancelled, buttons: [{ id: 'book', label: L.book }] }];
    } catch (err) {
      return [{ text: err.message }];
    }
  }
  return [{ text: t.unknown }];
}

/** Do what an intent asks. Returns { replies }. */
async function act(user, intent, slots, via, lang, chat) {
  const t = T[lang];
  const L = LABELS[lang];
  const d = user.donor;
  const menu = () => menuButtons(user, lang);

  switch (intent) {
    case 'greet':
    case 'menu':
      return { replies: [{ text: `${t.hello(user.name?.split(' ')[0])}\n${t.menu}`, buttons: menu() }] };

    case 'accept':
    case 'decline': {
      if (!d) return { replies: [{ text: t.notDonor(config.clientUrl) }] };
      const open = await latestOpenAlert(user._id);
      if (open) return { replies: await answerAlert(user, open._id, intent, via, t) };
      if (intent === 'decline') {
        const accepted = await latestAcceptedAlert(user._id);
        if (accepted) return { replies: [{ text: t.cantComeConfirm, buttons: [{ id: `cancel:${accepted._id}`, label: L.yesCant }, { id: 'menu', label: L.keep }] }] };
      }
      return { replies: [{ text: t.noOpenAlert, buttons: menu() }] };
    }

    case 'cant_come': {
      const accepted = d && (await latestAcceptedAlert(user._id));
      if (!accepted) return { replies: [{ text: t.noOpenAlert, buttons: menu() }] };
      return { replies: [{ text: t.cantComeConfirm, buttons: [{ id: `cancel:${accepted._id}`, label: L.yesCant }, { id: 'menu', label: L.keep }] }] };
    }

    case 'eligibility': {
      if (!d) return { replies: [{ text: t.notDonor(config.clientUrl) }] };
      const next = nextEligibleDate(user, 'whole_blood');
      const lines = [!next || next <= new Date() ? t.eligibleNow : t.eligibleOn(fmtDay(next))];
      if (d.plateletDonor) {
        const p = nextEligibleDate(user, 'platelets');
        if (p && next && p < next && p > new Date()) lines.push(t.plateletSooner(fmtDay(p)));
      }
      return { replies: [{ text: lines.join('\n') }] };
    }

    case 'availability_off':
    case 'availability_on': {
      if (!d) return { replies: [{ text: t.notDonor(config.clientUrl) }] };
      const on = intent === 'availability_on';
      await User.updateOne({ _id: user._id }, { $set: { 'donor.available': on } });
      realtime.profileChanged(user._id);
      return { replies: [{ text: on ? t.availOn : t.availOff, buttons: on ? [] : [{ id: 'avail:on', label: L.on }] }] };
    }

    case 'my_status': {
      if (!d) return { replies: [{ text: t.notDonor(config.clientUrl) }] };
      const v = d.verification || { status: 'pending' };
      if (v.status === 'verified') return { replies: [{ text: t.statusVerified(groupLabel(d.bloodGroup)) }] };
      if (v.status === 'scheduled') {
        const bank = await BloodBank.findById(v.bloodBank);
        return { replies: [{ text: t.statusScheduled(bank?.name || '', fmt(v.appointmentAt)), buttons: [{ id: 'unbook', label: L.cancelBooking }] }] };
      }
      if (v.status === 'not_eligible') return { replies: [{ text: t.statusNotEligible(v.reason || '', fmtDay(v.recheckAt)), buttons: [{ id: 'book', label: L.book }] }] };
      return { replies: [{ text: t.statusPending, buttons: [{ id: 'book', label: L.book }] }] };
    }

    case 'book_checkup':
      return { replies: await bookingFlow(user, 'start', [], t, lang, chat) };

    case 'stock':
      return { replies: await stockReply(slots.group, slots.taluk, t, lang) };

    case 'need_blood':
      return { replies: [{ text: t.needBlood(config.clientUrl) }] };

    case 'find_bank': {
      const banks = await BloodBank.find({ active: true }).sort({ name: 1 });
      return { replies: [{ text: `${t.banks}\n${banks.map((b) => `• ${b.name}, ${b.address || b.taluk}${b.phone ? ` · ${b.phone}` : ''}`).join('\n')}` }] };
    }

    case 'human':
      return { replies: [{ text: t.human(config.helpline) }] };

    case 'medical':
      return { replies: [{ text: t.medical(config.helpline) }] };

    case 'thanks':
      return { replies: [{ text: t.thanks }] };

    default:
      return { replies: [{ text: t.unknown, buttons: menu() }] };
  }
}

/**
 * Handle one incoming message from a logged-in user.
 * @param input { text?, buttonId? }  @param channel 'web' | 'whatsapp'
 */
async function handle(user, input, channel = 'web') {
  const text = String(input.text || '').slice(0, 1000);
  const lang = hasKannada(text) ? 'kn' : user.lang === 'kn' ? 'kn' : 'en';
  const t = T[lang];
  const via = channel === 'whatsapp' ? 'whatsapp' : 'chat';
  const chat = await chatStore.getChat(user._id, channel);

  // Save the person's message first, so it appears before any reply
  const messageId = new mongoose.Types.ObjectId();
  await chatStore.push(user._id, channel, [{ _id: messageId, from: 'user', text: text || input.buttonLabel || input.buttonId }], { phone: null });

  let intent;
  let slots = {};
  let replies;

  if (input.buttonId) {
    const { action, args } = parseButton(input.buttonId);
    intent = `button:${action}`;
    if (['accept', 'decline', 'cancel'].includes(action)) replies = await answerAlert(user, args[0], action, via, t);
    else if (['bank', 'day', 'slot', 'unbook'].includes(action)) replies = await bookingFlow(user, action, args, t, lang, chat);
    else if (action === 'avail') ({ replies } = await act(user, args[0] === 'on' ? 'availability_on' : 'availability_off', {}, via, lang, chat));
    else {
      const map = { book: 'book_checkup', eligible: 'eligibility', status: 'my_status', stock: 'stock', banks: 'find_bank', staff: 'human', need: 'need_blood', menu: 'menu' };
      ({ replies } = await act(user, map[action] || 'menu', {}, via, lang, chat));
    }
  } else {
    const parsed = parseText(text);
    intent = parsed.intent;
    slots = { group: parsed.group, taluk: parsed.taluk };
    ({ replies } = await act(user, intent, slots, via, lang, chat));
  }

  // Note what the bot understood (shown to staff), then save the replies
  await Chat.updateOne({ _id: chat._id, 'messages._id': messageId }, { $set: { 'messages.$.intent': intent } });
  if (replies.length) await chatStore.push(user._id, channel, replies.map((r) => ({ from: 'bot', text: r.text, buttons: r.buttons || [] })), { phone: user.phone });
  return { replies, intent };
}

/** First message when someone opens the chat. */
async function welcome(user, channel = 'web') {
  const lang = user.lang === 'kn' ? 'kn' : 'en';
  const t = T[lang];
  const chat = await chatStore.getChat(user._id, channel);
  if (chat.messages.length) return chat;
  return chatStore.push(user._id, channel, [{ from: 'bot', text: `${t.hello(user.name?.split(' ')[0])}\n${t.menu}`, buttons: menuButtons(user, lang) }], { phone: user.phone });
}

const GUEST = {
  en: {
    hello: "Namaskara! I'm the RaktSetu demo assistant. Ask about blood stock (\"Is O+ available?\"), blood banks, how to request blood or how to become a donor.",
    login: (url) => `Please log in with your mobile number (${url}/login) to do this.`,
    donate: (url) => `To become a donor, register at ${url}/donate and book a check-up at a blood bank. Staff test your blood group; only verified donors are alerted. Basic guidelines: age 18-65, weight 45 kg or more, healthy on the day. The blood bank doctor decides.`,
    medical: (help) => `I can't give medical advice. The blood bank doctor decides at the check-up.${help ? ` You can call ${help}.` : ' You can call the blood bank directly.'}`,
    unknown: 'Sorry, I didn\'t understand. Try "Is B+ available?", "blood banks", "I need blood" or "how to donate". Switch to Real AI for free-form questions.',
  },
  kn: {
    hello: 'ನಮಸ್ಕಾರ! ನಾನು ರಕ್ತಸೇತು ಡೆಮೊ ಸಹಾಯಕ. ರಕ್ತ ದಾಸ್ತಾನು ("O+ ಇದೆಯಾ?"), ರಕ್ತ ನಿಧಿಗಳು, ರಕ್ತ ವಿನಂತಿ ಅಥವಾ ದಾನಿಯಾಗುವ ಬಗ್ಗೆ ಕೇಳಿ.',
    login: (url) => `ಇದಕ್ಕಾಗಿ ನಿಮ್ಮ ಮೊಬೈಲ್ ಸಂಖ್ಯೆಯಿಂದ ಲಾಗಿನ್ ಆಗಿ (${url}/login).`,
    donate: (url) => `ದಾನಿಯಾಗಲು ${url}/donate ನಲ್ಲಿ ನೋಂದಾಯಿಸಿ ಮತ್ತು ರಕ್ತ ನಿಧಿಯಲ್ಲಿ ತಪಾಸಣೆ ಬುಕ್ ಮಾಡಿ. ಪರಿಶೀಲಿತ ದಾನಿಗಳಿಗೆ ಮಾತ್ರ ಸೂಚನೆ ಬರುತ್ತದೆ.`,
    medical: (help) => `ನಾನು ವೈದ್ಯಕೀಯ ಸಲಹೆ ನೀಡಲಾರೆ. ತಪಾಸಣೆಯಲ್ಲಿ ರಕ್ತ ನಿಧಿಯ ವೈದ್ಯರು ನಿರ್ಧರಿಸುತ್ತಾರೆ.${help ? ` ${help}` : ''}`,
    unknown: 'ಕ್ಷಮಿಸಿ, ಅರ್ಥವಾಗಲಿಲ್ಲ. "B+ ಇದೆಯಾ?", "ರಕ್ತ ನಿಧಿ", "ರಕ್ತ ಬೇಕು" ಎಂದು ಬರೆಯಿರಿ, ಅಥವಾ Real AI ಆಯ್ಕೆಮಾಡಿ.',
  },
};

/** Demo bot for visitors (not logged in): built-in rules, nothing saved. Returns reply text. */
async function guestReply(text, lang = 'en') {
  const t = T[lang] || T.en;
  const g = GUEST[lang] || GUEST.en;
  const parsed = parseText(String(text || '').slice(0, 1000));
  if (/donat|donor|ದಾನಿ/i.test(text) && ['need_blood', 'eligibility', 'unknown'].includes(parsed.intent)) return g.donate(config.clientUrl);
  switch (parsed.intent) {
    case 'greet':
    case 'menu':
      return g.hello;
    case 'stock':
      return (await stockReply(parsed.group, parsed.taluk, t, lang)).map((r) => r.text).join('\n');
    case 'need_blood':
      return t.needBlood(config.clientUrl);
    case 'find_bank': {
      const banks = await BloodBank.find({ active: true }).sort({ name: 1 });
      return `${t.banks}\n${banks.map((b) => `• ${b.name}, ${b.address || b.taluk}${b.phone ? ` · ${b.phone}` : ''}`).join('\n')}`;
    }
    case 'medical':
      return g.medical(config.helpline);
    case 'human':
      return t.human(config.helpline);
    case 'thanks':
      return t.thanks;
    case 'unknown':
      return g.unknown;
    default:
      return g.login(config.clientUrl);
  }
}

module.exports = { handle, welcome, guestReply, menuButtons, T, GUEST };
