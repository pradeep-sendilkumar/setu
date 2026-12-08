const config = require('../config');

const DAY = 24 * 60 * 60 * 1000;
// Gap after a whole-blood donation: 90 days for men, 120 for women (from the research).
const WHOLE_BLOOD_GAP = { M: 90, F: 120, O: 120 };
// Gap before an apheresis (platelet) donation if the last donation was whole blood.
// Confirm this figure with the blood bank's medical officer.
const WHOLE_BLOOD_TO_APHERESIS_GAP = 28;

/** Date when a donor can give again, for a request needing `component`. */
function nextEligibleDate(user, component = 'whole_blood') {
  const d = user.donor;
  if (!d || !d.lastDonationAt) return null; // never donated: eligible now
  const last = new Date(d.lastDonationAt).getTime();
  const lastWasApheresis = d.lastDonationComponent === 'platelets';

  let gapDays;
  if (component === 'platelets' && d.plateletDonor) {
    gapDays = lastWasApheresis ? config.search.apheresisGapDays : WHOLE_BLOOD_TO_APHERESIS_GAP;
  } else {
    gapDays = lastWasApheresis ? config.search.apheresisGapDays : WHOLE_BLOOD_GAP[user.sex || 'O'];
  }
  return new Date(last + gapDays * DAY);
}

function isEligibleNow(user, component, now = new Date()) {
  const next = nextEligibleDate(user, component);
  return !next || next <= now;
}

/**
 * MongoDB filter for the donation-gap rule, so the database does the filtering.
 * Fields are on the User document (sex at the root, donor.* for the profile).
 */
function gapFilter(component, now = new Date()) {
  const before = (days) => new Date(now.getTime() - days * DAY);
  const ors = [
    { 'donor.lastDonationAt': { $exists: false } },
    { 'donor.lastDonationAt': null },
    // last was apheresis: short gap
    { 'donor.lastDonationComponent': 'platelets', 'donor.lastDonationAt': { $lte: before(config.search.apheresisGapDays) } },
    // last was whole blood: 90 / 120 days
    { sex: 'M', 'donor.lastDonationComponent': { $ne: 'platelets' }, 'donor.lastDonationAt': { $lte: before(WHOLE_BLOOD_GAP.M) } },
    { sex: { $ne: 'M' }, 'donor.lastDonationComponent': { $ne: 'platelets' }, 'donor.lastDonationAt': { $lte: before(WHOLE_BLOOD_GAP.F) } },
  ];
  if (component === 'platelets') {
    ors.push({ 'donor.plateletDonor': true, 'donor.lastDonationAt': { $lte: before(WHOLE_BLOOD_TO_APHERESIS_GAP) } });
  }
  return { $or: ors };
}

module.exports = { nextEligibleDate, isEligibleNow, gapFilter, WHOLE_BLOOD_GAP, WHOLE_BLOOD_TO_APHERESIS_GAP };
