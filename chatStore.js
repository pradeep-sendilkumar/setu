// Saving chat messages and telling open pages (and WhatsApp) about them.
const { Chat } = require('../models');
const realtime = require('./realtime');
const whatsapp = require('./whatsapp');
const config = require('../config');

const KEEP = 300; // messages kept per conversation

async function getChat(userId, channel = 'web') {
  return Chat.findOneAndUpdate({ user: userId, channel }, { $setOnInsert: { lastAt: new Date() } }, { upsert: true, new: true });
}

/**
 * Append messages to a conversation. Bot and staff messages on the WhatsApp
 * channel are also sent to WhatsApp (phone needed).
 */
async function push(userId, channel, messages, { phone } = {}) {
  const update = { $push: { messages: { $each: messages.map((m) => ({ ...m, at: m.at || new Date() })), $slice: -KEEP } }, $set: { lastAt: new Date() } };
  const chat = await Chat.findOneAndUpdate({ user: userId, channel }, update, { upsert: true, new: true });
  if (channel === 'whatsapp' && phone && config.whatsapp.enabled) {
    for (const m of messages) if (m.from !== 'user') await whatsapp.sendBotMessage(phone, m.text, m.buttons || []);
  }
  realtime.chatChanged(userId);
  return chat;
}

/** True if the person wrote to us on WhatsApp in the last 24 h (Meta's free-reply window). */
async function inWhatsAppWindow(userId) {
  const chat = await Chat.findOne({ user: userId, channel: 'whatsapp' }).slice('messages', -20);
  const lastUser = [...(chat?.messages || [])].reverse().find((m) => m.from === 'user');
  return !!lastUser && Date.now() - new Date(lastUser.at).getTime() < 24 * 3600 * 1000;
}

module.exports = { getChat, push, inWhatsAppWindow };
