const dns = require('dns');
const mongoose = require('mongoose');
const config = require('./config');

// Atlas "mongodb+srv://" addresses need a DNS SRV lookup. On some Windows PCs and home
// routers Node can't do that lookup ("querySrv ECONNREFUSED"), even though the browser
// works. Then we retry once using public DNS servers (or the ones in DNS_SERVERS).
const PUBLIC_DNS = (process.env.DNS_SERVERS || '8.8.8.8,1.1.1.1').split(',').map((s) => s.trim()).filter(Boolean);

function isSrvLookupError(err) {
  return /querySrv|queryTxt/.test(err?.message || '') && /ECONNREFUSED|ETIMEOUT|ESERVFAIL|ENOTFOUND|EREFUSED/.test(err?.message || '');
}

async function connectDB(uri = config.mongoUri) {
  if (process.env.DNS_SERVERS) dns.setServers(PUBLIC_DNS);
  try {
    await mongoose.connect(uri);
  } catch (err) {
    if (!uri.startsWith('mongodb+srv://') || !isSrvLookupError(err)) throw err;
    console.warn(`⚠  Could not look up the Atlas address with this network's DNS (${err.message.split(' ')[1] || 'SRV lookup'}). Retrying with public DNS ${PUBLIC_DNS.join(', ')}…`);
    dns.setServers(PUBLIC_DNS);
    await mongoose.connect(uri);
  }
  console.log(`✅ MongoDB connected (${mongoose.connection.name})`);
}

module.exports = connectDB;
