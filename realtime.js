// Socket.IO: pages subscribe to rooms and refetch when told something changed.
// With several servers, a Redis adapter passes each event to every server.
const jwt = require('jsonwebtoken');
const config = require('../config');
const { getRedis } = require('./redis');

let io = null;

async function initRealtime(server) {
  const { Server } = require('socket.io');
  io = new Server(server, { cors: { origin: config.clientUrl } });

  const redis = getRedis();
  if (redis) {
    const { createAdapter } = require('@socket.io/redis-adapter');
    const pub = redis.duplicate();
    const sub = redis.duplicate();
    await Promise.all([pub.connect(), sub.connect()]);
    io.adapter(createAdapter(pub, sub));
  }

  io.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    if (token) {
      try {
        socket.user = jwt.verify(token, config.jwtSecret);
      } catch {
        /* anonymous socket */
      }
    }
    next();
  });

  io.on('connection', (socket) => {
    if (socket.user) {
      socket.join(`user:${socket.user.id}`);
      if (socket.user.bank) socket.join(`bank:${socket.user.bank}`);
      if (['staff', 'admin'].includes(socket.user.role)) socket.join('staff');
    }
    // Request rooms only carry "something changed"; the page then refetches
    // through the API, which checks permissions. No data is sent here.
    socket.on('watch:request', (id) => typeof id === 'string' && /^[a-f0-9]{24}$/.test(id) && socket.join(`request:${id}`));
    socket.on('unwatch:request', (id) => socket.leave(`request:${id}`));
  });
  return io;
}

function emit(room, event, payload = {}) {
  if (io) io.to(room).emit(event, payload);
}

function requestChanged(request) {
  const id = String(request._id);
  emit(`request:${id}`, 'request:update', { id });
  emit(`bank:${request.bloodBank?._id || request.bloodBank}`, 'bank:update', { id });
  emit(`user:${request.raisedBy?._id || request.raisedBy}`, 'myrequests:update', { id });
}

function donorAlertsChanged(donorId) {
  emit(`user:${donorId}`, 'alerts:update', {});
}

function chatChanged(userId) {
  emit(`user:${userId}`, 'chat:update', {});
}

function profileChanged(userId) {
  emit(`user:${userId}`, 'profile:update', {});
}

module.exports = { initRealtime, requestChanged, donorAlertsChanged, chatChanged, profileChanged, emit };
