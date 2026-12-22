const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const puzzleRoutes = require('./routes/puzzles');
const { createAuthRouter } = require('./routes/auth');
const { router: playRoutes } = require('./routes/play');
const { createSessionMiddleware } = require('./lib/session');
const { createRateLimitStore } = require('./lib/rateLimitStore');
const { HttpError } = require('./lib/httpError');

// Comma-separated allow-list; dev falls back to the Vite dev server only.
function allowedOrigins() {
  const fromEnv = (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter(Boolean);
  if (fromEnv.length) return fromEnv;
  return process.env.NODE_ENV === 'production' ? [] : ['http://localhost:3000'];
}

// Proxy hops to trust for real client IPs and https; 1 on Vercel (see docs/architecture.md#proxies).
function trustProxyHops() {
  const fromEnv = process.env.TRUST_PROXY;
  if (fromEnv !== undefined && fromEnv !== '') return Number(fromEnv) || 0;
  return process.env.VERCEL ? 1 : 0;
}

// Autosave and logout have their own budgets, so a long solve never blocks signing out or submitting.
const isAutosave = (req) => req.method === 'PUT' && req.path === '/puzzles/today/progress';
const isLogout = (req) => req.method === 'POST' && req.path === '/auth/logout';
const hasOwnBudget = (req) => isAutosave(req) || isLogout(req);

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

// CSRF guard for cookie-authenticated writes (see docs/architecture.md#csrf).
function csrfGuard(origins) {
  return (req, res, next) => {
    if (!UNSAFE_METHODS.has(req.method)) return next();
    const origin = req.get('origin');
    const ownOrigin = `${req.protocol}://${req.get('host')}`;
    if (origin && origin !== ownOrigin && !origins.includes(origin)) {
      return res.status(403).json({ success: false, message: 'Origin not allowed' });
    }
    if (!req.is('application/json')) {
      return res.status(415).json({ success: false, message: 'Send a JSON body (Content-Type: application/json)' });
    }
    next();
  };
}

function createApp() {
  const app = express();

  app.set('trust proxy', trustProxyHops());
  app.disable('x-powered-by');

  // The API only returns JSON, so nothing may load or frame it.
  app.use(
    helmet({
      contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    }),
  );
  app.use((req, res, next) => {
    res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });
  // Answers depend on the session, so caches must never keep them.
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  // Before sessions and limiters so uptime checks stay cheap and never get throttled.
  app.get('/api/health', (req, res) => {
    const db = mongoose.connection.readyState === 1;
    res.status(db ? 200 : 503).json({ success: db, data: { status: db ? 'ok' : 'degraded', db } });
  });

  const origins = allowedOrigins();
  app.use(
    cors({
      // Requests without an Origin header (curl, server-to-server) are allowed.
      origin: (origin, cb) => cb(null, !origin || origins.includes(origin)),
      methods: ['GET', 'POST', 'PUT', 'DELETE'],
      credentials: true,
    }),
  );

  app.use('/api', csrfGuard(origins));
  app.use(express.json({ limit: '10kb' }));

  const limiterOptions = {
    windowMs: 15 * 60 * 1000,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { success: false, message: 'Too many requests, please try again later' },
  };
  const apiLimiter = rateLimit({
    ...limiterOptions,
    limit: 300,
    skip: hasOwnBudget,
    store: createRateLimitStore('api'),
  });
  // Stricter cap on writes.
  const writeLimiter = rateLimit({
    ...limiterOptions,
    limit: 60,
    skip: (req) => req.method === 'GET' || hasOwnBudget(req),
    store: createRateLimitStore('write'),
  });
  const autosaveLimiter = rateLimit({
    ...limiterOptions,
    limit: 300,
    skip: (req) => !isAutosave(req),
    store: createRateLimitStore('autosave'),
  });
  const logoutLimiter = rateLimit({
    ...limiterOptions,
    limit: 30,
    skip: (req) => !isLogout(req),
    store: createRateLimitStore('logout'),
  });
  app.use('/api', apiLimiter, writeLimiter, autosaveLimiter, logoutLimiter);

  app.use('/api', createSessionMiddleware());
  app.use('/api/auth', createAuthRouter());
  // Progress, check, submit, leaderboard and stats.
  app.use('/api', playRoutes);
  app.use('/api/puzzles', puzzleRoutes);

  app.get('/', (req, res) => {
    res.json({ message: 'Cryp-Cross API' });
  });

  app.use((req, res) => {
    res.status(404).json({ success: false, message: 'Not found' });
  });

  // Central error handler: never leak internal messages or stack traces.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ success: false, message: 'Invalid JSON body' });
    }
    if (err.type === 'entity.too.large') {
      return res.status(413).json({ success: false, message: 'Request body too large' });
    }
    if (err instanceof HttpError) {
      return res.status(err.status).json({ success: false, message: err.message, ...err.extra });
    }
    if (err.name === 'ValidationError') {
      return res.status(400).json({ success: false, message: 'Invalid data' });
    }
    console.error(`${req.method} ${req.path} failed:`, err.message);
    res.status(500).json({ success: false, message: 'Internal Server Error' });
  });

  return app;
}

module.exports = { createApp, allowedOrigins, trustProxyHops };
