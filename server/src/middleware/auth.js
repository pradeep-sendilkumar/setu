const jwt = require('jsonwebtoken');
const config = require('../config');
const { User } = require('../models');

function signToken(user) {
  return jwt.sign({ id: String(user._id), role: user.role, bank: user.bloodBank ? String(user.bloodBank) : undefined }, config.jwtSecret, {
    expiresIn: '30d',
  });
}

/** Requires a logged-in user; loads it as req.user. */
async function auth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Please log in' });
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    const user = await User.findById(payload.id);
    if (!user || user.suspended) return res.status(401).json({ error: 'Account not available' });
    req.user = user;
    next();
  } catch {
    res.status(401).json({ error: 'Session expired. Please log in again.' });
  }
}

/** Loads req.user when a valid login is sent; visitors without one continue as guests. */
async function optionalAuth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (token) {
    try {
      const payload = jwt.verify(token, config.jwtSecret);
      const user = await User.findById(payload.id);
      if (user && !user.suspended) req.user = user;
    } catch {
      /* expired or invalid: continue as a guest */
    }
  }
  next();
}

/** Staff of a blood bank (or an admin). */
function staffOnly(req, res, next) {
  if (req.user.role === 'admin') return next();
  if (req.user.role !== 'staff' || !req.user.bloodBank) return res.status(403).json({ error: 'Staff only' });
  next();
}

module.exports = { auth, optionalAuth, staffOnly, signToken };
