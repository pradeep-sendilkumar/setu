const mongoose = require('mongoose');
const { BLOOD_GROUPS, COMPONENTS } = require('./constants');

const STATUSES = [
  'pending_verification', // OTP done, waiting for the blood bank's offline check
  'searching', //            donors being alerted ring by ring
  'fulfilled', //            enough donors accepted
  'completed', //            donations confirmed, closed by staff
  'rejected', //             failed the offline check
  'cancelled', //            cancelled by the requester
  'expired', //              deadline passed
];

const requestSchema = new mongoose.Schema(
  {
    code: { type: String, unique: true }, // RS-MDY-0001
    raisedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    relation: { type: String, default: 'self' },
    patient: {
      name: { type: String, required: true },
      age: { type: Number, min: 0, max: 120 },
      sex: { type: String, enum: ['M', 'F', 'O'] },
      ward: { type: String, default: '' },
    },
    bloodBank: { type: mongoose.Schema.Types.ObjectId, ref: 'BloodBank', required: true },
    bloodGroup: { type: String, enum: BLOOD_GROUPS, required: true },
    component: { type: String, enum: COMPONENTS, required: true },
    units: { type: Number, min: 1, max: 10, required: true },
    backups: { type: Number, min: 0, max: 5, default: 1 },
    deadline: { type: Date, required: true },
    emergency: { type: Boolean, default: false },
    reason: { type: String, default: '' },
    requisitionNo: { type: String, default: '' }, // no longer asked; kept for older requests
    status: { type: String, enum: STATUSES, default: 'pending_verification' },
    // Chosen by staff at verification: demo = messages shown on screen only; real = also on the linked phones (Telegram)
    alertMode: { type: String, enum: ['demo', 'real'], default: 'demo' },
    // After the donations: the blood bank confirms the patient received the blood
    transfusion: {
      awaiting: { type: Boolean, default: false }, // a donation is confirmed; waiting for this step
      given: { type: Boolean, default: false },
      at: Date,
      by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      note: String,
    },

    verification: {
      otpAt: Date,
      checks: [String],
      verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      verifiedAt: Date,
      rejectReason: String,
    },

    // Donor search state
    acceptedCount: { type: Number, default: 0 },
    search: {
      rings: [Number], // km limits; the last ring (district) is represented by -1
      ringIndex: { type: Number, default: 0 },
      batch: { type: Number, default: 0 }, // total batches sent
      nextBatchAt: Date,
      lockedUntil: Date,
      exhausted: { type: Boolean, default: false },
      unverifiedPhase: { type: Boolean, default: false }, // rare group: asking unverified donors as a last resort
      startedAt: Date,
      realSent: { type: Boolean, default: false }, // real mode: linked phones alerted first
    },

    timeline: [{ at: { type: Date, default: Date.now }, text: String, _id: false }],
  },
  { timestamps: true }
);

requestSchema.index({ status: 1, 'search.nextBatchAt': 1 });
requestSchema.index({ bloodBank: 1, status: 1 });

requestSchema.virtual('needed').get(function () {
  return this.units + this.backups;
});

module.exports = mongoose.model('Request', requestSchema);
module.exports.STATUSES = STATUSES;
