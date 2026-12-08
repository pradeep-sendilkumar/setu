const mongoose = require('mongoose');

// Every SMS, call and WhatsApp message sent, shared by all servers (kept 14 days).
const messageLogSchema = new mongoose.Schema({
  channel: { type: String, enum: ['sms', 'call', 'whatsapp'], required: true },
  to: String,
  text: String,
  provider: String,
  ok: Boolean,
  error: String,
  at: { type: Date, default: Date.now },
});
messageLogSchema.index({ at: 1 }, { expireAfterSeconds: 14 * 24 * 3600 });

module.exports = mongoose.model('MessageLog', messageLogSchema);
