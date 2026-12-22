// Sign in with GitHub or Google (mounted inside the auth router at /api/auth).
const express = require('express');
const accounts = require('../services/accounts');
const oauth = require('../lib/oauth');
const { safeRedirectPath, validateCurrentPassword } = require('../lib/validate');
const { HttpError, handle, ok, valid } = require('../lib/httpError');
const { AUTH_VIA, canSetPasswordWithoutCurrent } = require('../lib/sessionAuth');
const { requireAuth, loadSessionUser } = require('../middleware/auth');

const ATTEMPT_TTL_MS = 10 * 60 * 1000;

// Errors go back to the login page as a fixed code; nothing from the provider is echoed.
const ERROR_CODES = new Set(['denied', 'state', 'failed', 'linked', 'connected']);

const { appUrl } = oauth;

// What the request offers as proof of identity: the typed password or a recent GitHub/Google sign-in.
const proofFrom = (req) => ({
  ...valid(validateCurrentPassword(req.body)),
  recentSignIn: canSetPasswordWithoutCurrent(req.session),
});

// Stores the attempt in the session and resolves to the provider's sign-in URL.
function beginAttempt(req, provider, { from, linkUserId = null }) {
  const attempt = oauth.createAttempt();
  req.session.oauth = {
    provider,
    state: attempt.state,
    verifier: attempt.verifier,
    from,
    linkUserId,
    at: Date.now(),
  };
  // A visitor who never finishes signing in shouldn't keep a two-week cookie; signing in starts a new session.
  if (!req.session.userId) req.session.cookie.maxAge = ATTEMPT_TTL_MS;
  return new Promise((resolve, reject) => {
    req.session.save((err) => (err ? reject(err) : resolve(oauth.authorizeUrl(provider, attempt))));
  });
}

function createOAuthRouter({ authLimiter, oauthLimiter, startSession }) {
  const router = express.Router();

  // Lets the frontend show only the buttons that will work.
  router.get('/providers', (req, res) => {
    res.json({ success: true, data: oauth.enabledProviders() });
  });

  router.get('/oauth/:provider', oauthLimiter, async (req, res, next) => {
    const { provider } = req.params;
    if (!oauth.isEnabled(provider)) return res.status(404).json({ success: false, message: 'Not found' });

    // Restart sign-in on the callback's host so the state cookie matches (see docs/architecture.md#oauth-host).
    if (process.env.NODE_ENV === 'production') {
      const target = new URL(oauth.callbackUrl(provider)).origin;
      if (`${req.protocol}://${req.get('host')}` !== target) {
        return res.redirect(302, `${target}${req.originalUrl}`);
      }
    }

    try {
      res.redirect(302, await beginAttempt(req, provider, { from: safeRedirectPath(req.query.from) }));
    } catch (error) {
      next(error);
    }
  });

  // Connecting is a POST so it can ask for the current password and pass the CSRF guard.
  router.post(
    '/oauth/:provider/link',
    authLimiter,
    requireAuth,
    handle(async (req, res) => {
      const { provider } = req.params;
      if (!oauth.isEnabled(provider)) throw new HttpError(404, 'Not found');
      await accounts.startLink(req.user, provider, proofFrom(req));
      ok(res, { url: await beginAttempt(req, provider, { from: '/account', linkUserId: String(req.user._id) }) });
    }),
  );

  router.get('/oauth/:provider/callback', oauthLimiter, async (req, res) => {
    const { provider } = req.params;
    const pending = req.session.oauth;
    delete req.session.oauth;

    const fail = (code) => {
      const safe = ERROR_CODES.has(code) ? code : 'failed';
      const target = pending && pending.linkUserId ? '/account' : '/login';
      res.redirect(302, `${appUrl()}${target}?oauth=${safe}`);
    };

    if (!oauth.isEnabled(provider)) return res.status(404).json({ success: false, message: 'Not found' });
    if (
      !pending ||
      pending.provider !== provider ||
      Date.now() - pending.at > ATTEMPT_TTL_MS ||
      !oauth.safeEqual(req.query.state, pending.state)
    ) {
      return fail('state');
    }
    if (req.query.error) return fail('denied');
    if (typeof req.query.code !== 'string' || !req.query.code || req.query.code.length > 2048) return fail('failed');

    try {
      const accessToken = await oauth.exchangeCode(provider, req.query.code, pending.verifier);
      const profile = await oauth.fetchProfile(provider, accessToken);

      let linkUser = null;
      if (pending.linkUserId) {
        linkUser = await loadSessionUser(req);
        if (!linkUser || String(linkUser._id) !== pending.linkUserId) return fail('failed');
      }

      const { user, error } = await accounts.resolveOAuthAccount(provider, profile, linkUser);
      if (error) return fail(error);

      await startSession(req, user, AUTH_VIA.OAUTH);
      res.redirect(302, `${appUrl()}${pending.from}${linkUser ? `?linked=${provider}` : ''}`);
    } catch (error) {
      // Only the message: tokens and profile data never reach the logs.
      console.error(`OAuth ${provider} sign-in failed:`, error.message);
      fail('failed');
    }
  });

  router.post(
    '/oauth/:provider/unlink',
    authLimiter,
    requireAuth,
    handle(async (req, res) => {
      const { provider } = req.params;
      if (!oauth.isKnownProvider(provider)) throw new HttpError(404, 'Not found');
      const user = await accounts.unlinkProvider(req.user, provider, proofFrom(req));
      // Nothing was connected, so nothing was proven: restarting the session would reopen the 10 minute window.
      if (user !== req.user) await startSession(req, user, req.session.authVia || AUTH_VIA.PASSWORD);
      ok(res, user.toPublic());
    }),
  );

  return router;
}

module.exports = { createOAuthRouter };
