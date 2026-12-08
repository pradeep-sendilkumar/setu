require('dotenv').config();

const num = (v, d) => (v === undefined || v === '' || isNaN(+v) ? d : +v);
const bool = (v, d) => (v === undefined || v === '' ? d : v === 'true');

const config = {
  port: num(process.env.PORT, 5000),
  mongoUri: process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/raktsetu',
  jwtSecret: process.env.JWT_SECRET || 'dev-only-secret-change-me',
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  sms: {
    provider: process.env.SMS_PROVIDER || 'console',
    twilioSid: process.env.TWILIO_SID,
    twilioToken: process.env.TWILIO_TOKEN,
    twilioFrom: process.env.TWILIO_FROM,
  },
  otpDemo: bool(process.env.OTP_DEMO, true),
  // Who sends and checks OTPs: local | twilio_verify | msg91 (see services/otp.js)
  otp: {
    provider: process.env.OTP_PROVIDER || 'local',
    twilioVerifySid: process.env.TWILIO_VERIFY_SID || '',
    msg91AuthKey: process.env.MSG91_AUTHKEY || '',
    msg91TemplateId: process.env.MSG91_OTP_TEMPLATE_ID || '',
  },
  search: {
    batchSize: num(process.env.BATCH_SIZE, 5),
    waitSec: num(process.env.BATCH_WAIT_SEC, 180),
    emergencyWaitSec: num(process.env.EMERGENCY_WAIT_SEC, 60),
    ringsKm: (process.env.RINGS_KM || '3,8,15').split(',').map(Number),
    defaultBackups: num(process.env.DEFAULT_BACKUPS, 1),
    apheresisGapDays: num(process.env.APHERESIS_GAP_DAYS, 14),
  },
  demoAutoRespond: bool(process.env.DEMO_AUTORESPOND, false),
  // Automatic voice calls to donors who haven't answered an alert
  calls: {
    enabled: bool(process.env.CALLS_ENABLED, true),
    provider: process.env.VOICE_PROVIDER || 'console', // console | twilio
    afterSec: { normal: num(process.env.CALL_AFTER_SEC, 300), rare: num(process.env.CALL_AFTER_SEC_RARE, 150), emergency: num(process.env.CALL_AFTER_SEC_EMERGENCY, 90) },
    nightStartHour: num(process.env.CALL_NIGHT_START, 22), // no calls from 22:00…
    nightEndHour: num(process.env.CALL_NIGHT_END, 6), //      …to 06:00, except emergencies
    publicApiUrl: process.env.PUBLIC_API_URL || '', // where the voice provider can reach this server
    webhookSecret: process.env.VOICE_WEBHOOK_SECRET || '',
  },
  // Chat assistant. Demo bot (built-in rules) is always free. Real AI uses Google Gemini when GEMINI_API_KEY is set.
  ai: {
    enabled: bool(process.env.AI_ENABLED, !!process.env.GEMINI_API_KEY),
    apiKey: process.env.GEMINI_API_KEY || '',
    model: process.env.GEMINI_MODEL || 'gemini-flash-lite-latest',
    // Used when the main model is busy (503), over its free limit (429) or not available
    fallbackModel: process.env.GEMINI_FALLBACK_MODEL ?? 'gemini-flash-latest',
    // Guard for the free tier: Real AI messages per person (or per network address for visitors) per day
    dailyLimit: num(process.env.AI_DAILY_LIMIT, 60),
  },
  // Travel time for accepted donors: estimate (free) or real road route (OpenRouteService free key)
  routing: {
    enabled: bool(process.env.ROUTING_ENABLED, !!process.env.ORS_API_KEY),
    orsKey: process.env.ORS_API_KEY || '',
  },
  // Pulse check (wellness only): Demo = in-browser estimate; Real = VitalLens API through our proxy
  vitals: {
    enabled: bool(process.env.VITALS_ENABLED, !!process.env.VITALLENS_API_KEY),
    apiKey: process.env.VITALLENS_API_KEY || '',
    apiBase: process.env.VITALLENS_API_BASE || 'https://api.rouast.com/vitallens-v3',
  },
  // Real alerts on two phones through a free Telegram bot (demo/real chosen by staff per request)
  telegram: {
    enabled: bool(process.env.TELEGRAM_ENABLED, !!process.env.TELEGRAM_BOT_TOKEN),
    token: process.env.TELEGRAM_BOT_TOKEN || '',
    // Only these mobile numbers get real messages (comma separated, as many as you like)
    realNumbers: (process.env.TELEGRAM_REAL_NUMBERS || '')
      .split(',')
      .map((n) => n.replace(/\D/g, '').slice(-10))
      .filter((n, i, all) => n.length === 10 && all.indexOf(n) === i)
      .map((n) => `+91${n}`),
  },
  // Official WhatsApp Business Platform (Meta Cloud API). Off until configured.
  whatsapp: {
    enabled: bool(process.env.WHATSAPP_ENABLED, false),
    token: process.env.WHATSAPP_TOKEN || '',
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || '',
    verifyToken: process.env.WHATSAPP_VERIFY_TOKEN || '',
    appSecret: process.env.WHATSAPP_APP_SECRET || '',
    apiVersion: process.env.WHATSAPP_API_VERSION || 'v23.0',
    alertTemplate: process.env.WHATSAPP_ALERT_TEMPLATE || '', // Meta-approved template for donor alerts
  },
  // Several servers: share live updates and rate limits through Redis when set
  redisUrl: process.env.REDIS_URL || '',
  // Serve the built React app from this server (one address for site + API)
  clientDist: process.env.CLIENT_DIST || require('path').join(__dirname, '../../client/dist'),
  helpline: process.env.HELPLINE || '',
};

const need = { twilio_verify: ['TWILIO_SID', 'TWILIO_TOKEN', 'TWILIO_VERIFY_SID'], msg91: ['MSG91_AUTHKEY', 'MSG91_OTP_TEMPLATE_ID'] }[config.otp.provider] || [];
const missing = need.filter((k) => !process.env[k]);
if (missing.length) console.warn(`⚠  OTP_PROVIDER=${config.otp.provider} but ${missing.join(', ')} not set in .env. OTPs will fail until you add them.`);

if (config.jwtSecret === 'dev-only-secret-change-me') {
  console.warn('⚠  JWT_SECRET is not set. Using an insecure development secret.');
}

module.exports = config;
