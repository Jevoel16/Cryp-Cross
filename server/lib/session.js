const crypto = require('crypto');
const mongoose = require('mongoose');
const session = require('express-session');
const { MongoStore } = require('connect-mongo');

// __Host- stops another app on a sibling subdomain from setting this cookie; browsers accept it over https only.
const sessionCookieName = () => (process.env.NODE_ENV === 'production' ? '__Host-cc.sid' : 'cc.sid');

const TWO_WEEKS_MS = 14 * 24 * 60 * 60 * 1000;

function sessionSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  if (process.env.NODE_ENV === 'production') throw new Error('SESSION_SECRET is required in production');
  // Development fallback: sessions just don't survive an API restart.
  return crypto.randomBytes(32).toString('hex');
}

// httpOnly session cookie backed by MongoDB; memory store only without a database (tests).
function createSessionMiddleware() {
  const store =
    mongoose.connection.readyState === 1
      ? MongoStore.create({
          client: mongoose.connection.getClient(),
          collectionName: 'sessions',
          ttl: TWO_WEEKS_MS / 1000,
        })
      : undefined;

  return session({
    name: sessionCookieName(),
    secret: sessionSecret(),
    store,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: TWO_WEEKS_MS,
    },
  });
}

// connect-mongo keeps each session as a JSON string, so the user ID is matched as text.
async function deleteSessionsOf(userId) {
  await mongoose.connection.collection('sessions').deleteMany({ session: { $regex: `"userId":"${userId}"` } });
}

module.exports = { createSessionMiddleware, deleteSessionsOf, sessionCookieName };
