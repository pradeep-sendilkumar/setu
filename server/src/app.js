const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const mongoose = require('mongoose');
const config = require('./config');
const { limiter } = require('./middleware/rateLimit');
const { notFound, errorHandler } = require('./middleware/errors');

function createApp() {
  const app = express();
  app.set('trust proxy', 1); // behind a load balancer / reverse proxy
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          'default-src': ["'self'"],
          'img-src': ["'self'", 'data:', 'blob:', 'https://*.tile.openstreetmap.org'],
          'media-src': ["'self'", 'blob:'],
          'worker-src': ["'self'", 'blob:'],
          'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          'font-src': ["'self'", 'https://fonts.gstatic.com', 'data:'],
          'connect-src': ["'self'", 'data:', 'blob:'],
          // The pulse check's face model runs as WebAssembly in the browser
          'script-src': ["'self'", "'wasm-unsafe-eval'"],
        },
      },
    })
  );
  app.use(cors({ origin: config.clientUrl }));
  // Keep the raw body: WhatsApp webhooks are verified by a signature over it
  // Pulse check (Real API): video data passes through unchanged to VitalLens
  app.use('/api/v1/vitals/proxy', express.raw({ type: () => true, limit: '12mb' }));
  // Requisition slip photos are bigger than other requests (the page shrinks them first)
  app.use('/api/v1/requests/scan', express.json({ limit: '6mb' }));
  app.use(express.json({ limit: '200kb', verify: (req, res, buf) => (req.rawBody = buf) }));
  app.use(express.urlencoded({ extended: false, limit: '50kb' })); // voice provider callbacks
  app.use('/api', limiter('api', { windowMs: 60 * 1000, limit: 300 }));

  const api = express.Router();
  // The load balancer calls this to know whether this server is healthy
  api.get('/health', (req, res) => {
    const dbUp = mongoose.connection.readyState === 1;
    res.status(dbUp ? 200 : 503).json({ ok: dbUp, db: dbUp ? 'up' : 'down', server: `${os.hostname()}-${process.pid}` });
  });
  api.use('/auth', require('./routes/auth'));
  api.use('/me', require('./routes/me'));
  api.use('/bloodbanks', require('./routes/bloodbanks'));
  api.use('/requests', require('./routes/requests'));
  api.use('/staff', require('./routes/staff'));
  api.use('/assistant', require('./routes/assistant'));
  api.use('/vitals', require('./routes/vitals'));
  api.use('/voice', require('./routes/voice'));
  api.use('/whatsapp', require('./routes/whatsapp'));
  api.use('/', require('./routes/alerts')); // /donor/alerts, /alerts/:id/respond, /r/:token
  if (config.otpDemo) api.use('/demo', require('./routes/demo'));
  app.use('/api/v1', api);
  app.use('/api', notFound);

  // Serve the built website from the same server, so every server behind the
  // load balancer can serve both the site and the API at one address.
  const index = path.join(config.clientDist, 'index.html');
  if (fs.existsSync(index)) {
    app.use(express.static(config.clientDist, { index: false, maxAge: '1h' }));
    app.get(/^(?!\/api\/|\/socket\.io\/).*/, (req, res) => res.sendFile(index));
  }

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

module.exports = createApp;
