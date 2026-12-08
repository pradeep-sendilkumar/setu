const mongoose = require('mongoose');
const { BLOOD_GROUPS, TALUKS, JOIN_SOURCES, VERIFICATION, pointSchema } = require('./constants');

// A donor is alerted only after blood bank staff check them: blood group tested, basic screening done.
const verificationSchema = new mongoose.Schema(
  {
    status: { type: String, enum: VERIFICATION, default: 'pending' },
    bloodBank: { type: mongoose.Schema.Types.ObjectId, ref: 'BloodBank' }, // where the check-up is booked / was done
    appointmentAt: Date,
    selfReportedGroup: { type: String, enum: BLOOD_GROUPS },
    testedGroup: { type: String, enum: BLOOD_GROUPS },
    verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    verifiedAt: Date,
    reason: String, //    why not eligible now
    recheckAt: Date, //   when they can be checked again
  },
  { _id: false }
);

// A donor and a patient share one account; activeRole is the Donor / Patient toggle.
const donorSchema = new mongoose.Schema(
  {
    code: { type: String }, // short public id like "A17"; the phone number is never shown
    bloodGroup: { type: String, enum: BLOOD_GROUPS, required: true },
    location: { type: pointSchema, required: true },
    taluk: { type: String, enum: TALUKS, required: true },
    district: { type: String, enum: ['Mandya'], default: 'Mandya' },
    verification: { type: verificationSchema, default: () => ({ status: 'pending' }) },
    available: { type: Boolean, default: true },
    plateletDonor: { type: Boolean, default: false }, // willing to give platelets by apheresis
    dengueStandby: { type: Boolean, default: false },
    lastDonationAt: { type: Date },
    lastDonationComponent: { type: String },
    preScreenOk: { type: Boolean, default: false }, // self-declared; the real check is at the blood bank
    consentAt: { type: Date, required: true },
    joinedVia: { type: String, enum: JOIN_SOURCES, default: 'website' },
    alertsSent: { type: Number, default: 0 },
    alertsAnswered: { type: Number, default: 0 },
    noShows: { type: Number, default: 0 },
  },
  { _id: false }
);

const userSchema = new mongoose.Schema(
  {
    phone: { type: String, required: true, unique: true }, // +91XXXXXXXXXX
    name: { type: String, trim: true, default: '' },
    sex: { type: String, enum: ['M', 'F', 'O'] },
    lang: { type: String, enum: ['en', 'kn'], default: 'kn' },
    role: { type: String, enum: ['member', 'staff', 'admin'], default: 'member' },
    activeRole: { type: String, enum: ['donor', 'patient'], default: 'patient' },
    bloodBank: { type: mongoose.Schema.Types.ObjectId, ref: 'BloodBank' }, // staff only
    donor: { type: donorSchema },
    suspended: { type: Boolean, default: false },
    demo: { type: Boolean, default: false }, // seeded fake donor
    // Linked RaktSetu Telegram bot chat (real alerts on the phone)
    telegram: { chatId: Number, linkedAt: Date },
  },
  { timestamps: true }
);

userSchema.index({ 'donor.location': '2dsphere' });
userSchema.index({ 'donor.verification.bloodBank': 1, 'donor.verification.status': 1, 'donor.verification.appointmentAt': 1 });
userSchema.index({ 'donor.code': 1 }, { unique: true, sparse: true });

module.exports = mongoose.model('User', userSchema);
