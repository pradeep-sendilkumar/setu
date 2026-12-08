const http = require('http');
const config = require('./config');
const connectDB = require('./db');
const { initRedis } = require('./services/redis');
const { User } = require('./models');

async function migrate() {
  // Donors created before verification existed: demo donors count as verified, real ones must book a check-up
  const demo = await User.updateMany({ donor: { $exists: true }, 'donor.verification': { $exists: false }, demo: true }, { $set: { 'donor.verification': { status: 'verified', verifiedAt: new Date() } } });
  const real = await User.updateMany({ donor: { $exists: true }, 'donor.verification': { $exists: false } }, { $set: { 'donor.verification': { status: 'pending' } } });
  if (demo.modifiedCount || real.modifiedCount) console.log(`ℹ  Verification added: ${demo.modifiedCount} demo donors verified, ${real.modifiedCount} donors pending a check-up`);
}

async function main() {
  await connectDB();
  await initRedis(); // only if REDIS_URL is set (several servers)
  await migrate();
  // Load these after Redis so rate limits and live updates can use it
  const createApp = require('./app');
  const { initRealtime } = require('./services/realtime');
  const { startScheduler } = require('./services/matcher');
  const server = http.createServer(createApp());
  await initRealtime(server);
  startScheduler();
  require('./services/telegram').startPolling();
  server.listen(config.port, () => {
    console.log(`🩸 RaktSetu API on http://localhost:${config.port}/api/v1`);
    if (config.otpDemo) console.log('   Demo mode: OTPs are shown on screen. Set OTP_DEMO=false for real use.');
    console.log(`   Chat: demo bot${config.ai.enabled ? ` + Real AI (Gemini ${config.ai.model}${config.ai.fallbackModel ? `, backup ${config.ai.fallbackModel}` : ''})` : ' only (no GEMINI_API_KEY)'} · Calls: ${config.calls.enabled ? config.calls.provider : 'off'} · WhatsApp: ${config.whatsapp.enabled ? 'on' : 'off'} · Real alerts (Telegram): ${config.telegram.enabled ? `on, ${config.telegram.realNumbers.length} number(s)` : 'off'}`);
  });
}

main().catch((err) => {
  console.error('❌ Could not start:', err.message);
  if (/ECONNREFUSED/.test(err.message)) console.error('   Is MongoDB running? Try: mongosh');
  process.exit(1);
});
