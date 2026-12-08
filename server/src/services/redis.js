// Optional Redis, used only when REDIS_URL is set (several servers behind a load balancer):
// it shares live updates (Socket.IO) and rate-limit counters between the servers.
const config = require('../config');

let client = null;

async function initRedis() {
  if (!config.redisUrl) return null;
  const { createClient } = require('redis');
  client = createClient({ url: config.redisUrl });
  client.on('error', (err) => console.error('Redis error:', err.message));
  await client.connect();
  console.log('✅ Redis connected (shared live updates and rate limits)');
  return client;
}

const getRedis = () => client;

module.exports = { initRedis, getRedis };
