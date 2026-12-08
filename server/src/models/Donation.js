const mongoose = require('mongoose');
const { COMPONENTS } = require('./constants');

const donationSchema = new mongoose.Schema(
  {
    donor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    request: { type: mongoose.Schema.Types.ObjectId, ref: 'Request' },
    bloodBank: { type: mongoose.Schema.Types.ObjectId, ref: 'BloodBank', required: true },
    component: { type: String, enum: COMPONENTS, required: true },
    confirmedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    donatedAt: { type: Date, default: Date.now },
    used: { type: Boolean, default: false }, // drives "your blood helped"
    usedFor: { type: String, default: '' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Donation', donationSchema);
