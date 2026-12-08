const mongoose = require('mongoose');

// One alert = one donor asked about one request.
const alertSchema = new mongoose.Schema(
  {
    request: { type: mongoose.Schema.Types.ObjectId, ref: 'Request', required: true },
    donor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    ring: { type: Number, required: true },
    batch: { type: Number, required: true },
    distanceKm: { type: Number },
    token: { type: String, required: true, unique: true }, // for the SMS link, no login needed
    status: {
      type: String,
      enum: ['sent', 'accepted', 'declined', 'closed'], // closed = no longer needed
      default: 'sent',
    },
    role: { type: String, enum: ['primary', 'backup', null], default: null },
    respondedAt: Date,
    respondedVia: { type: String, enum: ['app', 'link', 'sms', 'call', 'chat', 'whatsapp', 'telegram', 'demo', null], default: null },
    unverifiedDonor: { type: Boolean, default: false }, // asked as a last resort (rare group, no verified donor left)
    // Automatic voice call if the donor doesn't answer in time
    call: {
      status: { type: String, enum: [null, 'scheduled', 'calling', 'yes', 'no', 'no_answer', 'cancelled', 'skipped_night', 'failed'], default: null },
      dueAt: Date,
      placedAt: Date,
      providerId: String,
    },
    // What happened at the blood bank, for accepted donors
    arrival: {
      type: String,
      enum: ['expected', 'donated', 'deferred', 'no_show', 'cancelled_by_donor', null],
      default: null,
    },
  },
  { timestamps: true }
);

alertSchema.index({ request: 1, donor: 1 }, { unique: true });
alertSchema.index({ donor: 1, createdAt: -1 });
alertSchema.index({ status: 1, 'call.status': 1, 'call.dueAt': 1 });

module.exports = mongoose.model('Alert', alertSchema);
