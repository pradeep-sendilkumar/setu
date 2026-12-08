const mongoose = require('mongoose');

// One conversation per user per channel (the website chat or WhatsApp).
const messageSchema = new mongoose.Schema(
  {
    from: { type: String, enum: ['user', 'bot', 'staff'], required: true },
    text: { type: String, default: '' },
    buttons: [{ id: String, label: String, _id: false }],
    intent: String, //       what the bot understood (user messages)
    staffName: String,
    at: { type: Date, default: Date.now },
  },
  { _id: true }
);

const chatSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    channel: { type: String, enum: ['web', 'whatsapp'], default: 'web' },
    messages: [messageSchema],
    // Bot state for multi-step flows (booking a check-up)
    state: { step: String, bank: String, date: String, _id: false },
    needsHuman: { type: Boolean, default: false },
    flagReason: String,
    lastAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

chatSchema.index({ user: 1, channel: 1 }, { unique: true });
chatSchema.index({ needsHuman: -1, lastAt: -1 });

module.exports = mongoose.model('Chat', chatSchema);
