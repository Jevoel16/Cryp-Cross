const express = require('express');
const { rateLimit } = require('express-rate-limit');
const accounts = require('../services/accounts');
const {
  USERNAME,
  validateLogin,
  validateUsername,
  validateCurrentPassword,
  validatePasswordChange,
} = require('../lib/validate');
const { sessionCookieName } = require('../lib/session');
const { createRateLimitStore } = require('../lib/rateLimitStore');
const { requireAuth, loadSessionUser } = require('../middleware/auth');
const { createOAuthRouter } = require('./oauth');
const { appUrl } = require('../lib/oauth');
const { AUTH_VIA, canSetPasswordWithoutCurrent, signIn } = require('../lib/sessionAuth');
const { handle, ok, valid } = require('../lib/httpError');

// Brute-force guard for credential endpoints (counts shared via MongoDB).
const createAuthLimiter = () =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: Number(process.env.AUTH_RATE_LIMIT) || 10,
    store: createRateLimitStore('auth'),
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { success: false, message: 'Too many attempts, please try again later' },
  });

// Failed logins per username from every address together, so changing IP doesn't give endless guesses.
// GitHub/Google sign-in still works for a player whose username is being guessed at.
const FAILED_LOGINS_PER_USERNAME = 50;
const createUsernameLimiter = () =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: FAILED_LOGINS_PER_USERNAME,
    skipSuccessfulRequests: true,
    keyGenerator: (req) => {
      const { username } = validateLogin(req.body).data;
      return USERNAME.test(username) ? username : 'invalid';
    },
    store: createRateLimitStore('login-user'),
    standardHeaders: false,
    legacyHeaders: false,
    message: {
      success: false,
      message: 'Too many failed logins for this username. Sign in with GitHub or Google, or try again later.',
    },
  });

// Looser OAuth limit: two requests per sign-in, no password to guess (see docs/architecture.md#rate-limits).
const createOAuthLimiter = () =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: Number(process.env.OAUTH_RATE_LIMIT) || 30,
    store: createRateLimitStore('oauth'),
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res) => {
      const linking = Boolean(req.session?.oauth?.linkUserId);
      res.redirect(302, `${appUrl()}${linking ? '/account' : '/login'}?oauth=busy`);
    },
  });

// New session ID on login and sign-in method changes, so a copied cookie stops working; `via` is an AUTH_VIA value.
function startSession(req, user, via) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
      if (err) return reject(err);
      signIn(req.session, user._id, via);
      req.session.save((saveErr) => (saveErr ? reject(saveErr) : resolve()));
    });
  });
}

function endSession(req, res) {
  return new Promise((resolve, reject) => {
    req.session.destroy((err) => {
      if (err) return reject(err);
      res.clearCookie(sessionCookieName(), {
        path: '/',
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
      });
      resolve();
    });
  });
}

function createAuthRouter() {
  const router = express.Router();
  const authLimiter = createAuthLimiter();
  const usernameLimiter = createUsernameLimiter();

  router.post(
    '/login',
    authLimiter,
    usernameLimiter,
    handle(async (req, res) => {
      const user = await accounts.verifyLogin(valid(validateLogin(req.body)));
      await startSession(req, user, AUTH_VIA.PASSWORD);
      ok(res, user.toPublic());
    }),
  );

  router.post(
    '/logout',
    handle(async (req, res) => {
      if (req.session) await endSession(req, res);
      res.json({ success: true });
    }),
  );

  // Deletes the account, its attempts and every session.
  router.delete(
    '/account',
    authLimiter,
    requireAuth,
    handle(async (req, res) => {
      const { currentPassword } = valid(validateCurrentPassword(req.body));
      const recentSignIn = canSetPasswordWithoutCurrent(req.session);
      await accounts.deleteAccount(req.user, { currentPassword, recentSignIn });
      await endSession(req, res);
      res.json({ success: true });
    }),
  );

  // 200 with data: null when signed out, so the frontend can call it on every load.
  router.get(
    '/me',
    handle(async (req, res) => {
      const user = await loadSessionUser(req);
      ok(
        res,
        user ? { ...user.toPublic(), canSetPasswordWithoutCurrent: canSetPasswordWithoutCurrent(req.session) } : null,
      );
    }),
  );

  router.put(
    '/username',
    requireAuth,
    handle(async (req, res) => {
      const { username } = valid(validateUsername(req.body));
      ok(res, (await accounts.changeUsername(req.user, username)).toPublic());
    }),
  );

  // Needs the current password or a sign-in within 10 minutes, so a stolen session can't take over.
  router.put(
    '/password',
    authLimiter,
    requireAuth,
    handle(async (req, res) => {
      const data = valid(validatePasswordChange(req.body));
      const recentSignIn = canSetPasswordWithoutCurrent(req.session);
      const user = await accounts.changePassword(req.user, data, { recentSignIn });
      // Ends every other session and closes the OAuth grace window.
      await startSession(req, user, AUTH_VIA.PASSWORD);
      ok(res, user.toPublic(), 'Password saved');
    }),
  );

  router.use(createOAuthRouter({ authLimiter, oauthLimiter: createOAuthLimiter(), startSession }));

  return router;
}

module.exports = { createAuthRouter };
