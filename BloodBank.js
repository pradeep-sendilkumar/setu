const mongoose = require('mongoose');
const { BLOOD_GROUPS, COMPONENTS, TALUKS, pointSchema } = require('./constants');

const stockSchema = new mongoose.Schema(
  {
    group: { type: String, enum: BLOOD_GROUPS, required: true },
    component: { type: String, enum: COMPONENTS, required: true },
    units: { type: Number, min: 0, default: 0 },
  },
  { _id: false }
);

// A blood centre and the hospital it serves. Requests must name one of these.
const bloodBankSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    hospitalName: { type: String, required: true },
    code: { type: String }, // e-RaktKosh code, once known
    type: { type: String, enum: ['Government', 'Private', 'Charitable', 'Unknown'], default: 'Unknown' },
    address: { type: String, default: '' },
    taluk: { type: String, enum: TALUKS, required: true },
    district: { type: String, enum: ['Mandya'], default: 'Mandya' },
    phone: { type: String, default: '' },
    location: { type: pointSchema, required: true },
    stock: [stockSchema],
    stockUpdatedAt: { type: Date },
    // Check-up appointments for new donors
    checkupHours: { from: { type: Number, default: 9 }, to: { type: Number, default: 16 } },
    checkupsPerSlot: { type: Number, default: 2 },
    lowStockThreshold: { type: Number, default: 3 },
    active: { type: Boolean, default: true },
    detailsConfirmed: { type: Boolean, default: false },
  },
  { timestamps: true }
);

bloodBankSchema.index({ location: '2dsphere' });

module.exports = mongoose.model('BloodBank', bloodBankSchema);
