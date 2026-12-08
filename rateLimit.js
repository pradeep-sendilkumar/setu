// Rate limits. With several servers they must share one count, so they use Redis when it's set.
const { rateLimit } = require('express-rate-limit');
const { getRedis } = require('../services/redis');

function limiter(name, options) {
  const redis = getRedis();
  let store;
  if (redis) {
    const { RedisStore } = require('rate-limit-redis');
    store = new RedisStore({ sendCommand: (...args) => redis.sendCommand(args), prefix: `rl:${name}:` });
  }
  return rateLimit({ standardHeaders: 'draft-8', legacyHeaders: false, ...options, ...(store ? { store } : {}) });
}

module.exports = { limiter };
