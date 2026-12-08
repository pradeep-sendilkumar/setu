const mongoose = require('mongoose');

// One pending OTP per phone. `provider` records who sent it (local demo code or a real
// SMS provider), so the check goes to the same place.
const otpSchema = new mongoose.Schema({
  phone: { type: String, required: true, index: true },
  provider: { type: String, default: 'local' },
  codeHash: { type: String }, // only for codes RaktSetu made itself
  attempts: { type: Number, default: 0 },
  expiresAt: { type: Date, required: true },
});

otpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 }); // MongoDB deletes expired OTPs

module.exports = mongoose.model('Otp', otpSchema);
