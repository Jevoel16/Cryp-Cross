const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const { startDb, clearDb, stopDb, listen, createClient } = require('./helpers/db');
const { APP_URL, setUpProviders, signIn, connect } = require('./helpers/oauth');
const { createApp } = require('../app');
const User = require('../models/user');
const { usernameBase, resolveOAuthAccount, unlinkProvider } = require('../services/accounts');

const PASSWORD = 'a long enough password';

describe('usernameBase', () => {
  test('turns provider names into valid usernames', () => {
    assert.equal(usernameBase('Octo-Cat Dev'), 'octo_cat_dev');
    assert.equal(usernameBase('José'), 'jose');
    assert.equal(usernameBase('a'), 'player');
    assert.equal(usernameBase('x'.repeat(40)).length, 20);
  });
});

describe('sign in with GitHub and Google', () => {
  let api;
  let fake;
  let tearDown;

  before(async () => {
    process.env.AUTH_RATE_LIMIT = '1000';
    process.env.OAUTH_RATE_LIMIT = '1000';
    ({ fake, tearDown } = await setUpProviders());
    await startDb();
    api = await listen(createApp());
  });
  after(async () => {
    await api.close();
    await stopDb();
    await tearDown();
    delete process.env.AUTH_RATE_LIMIT;
    delete process.env.OAUTH_RATE_LIMIT;
  });
  beforeEach(async () => {
    await clearDb();
    fake.profiles.clear();
    fake.verifiers.clear();
    fake.requestedPaths.length = 0;
  });

  test('lists only configured providers and 404s the rest', async () => {
    const tab = createClient(api.base);
    assert.deepEqual((await tab.get('/api/auth/providers')).body.data, ['github', 'google']);
    assert.equal((await tab.get('/api/auth/oauth/twitter')).status, 404);

    const secret = process.env.GOOGLE_CLIENT_SECRET;
    delete process.env.GOOGLE_CLIENT_SECRET;
    try {
      assert.deepEqual((await tab.get('/api/auth/providers')).body.data, ['github']);
      assert.equal((await tab.get('/api/auth/oauth/google')).status, 404);
    } finally {
      process.env.GOOGLE_CLIENT_SECRET = secret;
    }
  });

  test('the start redirect carries state, PKCE and the callback URL, and asks for no email', async () => {
    fake.profiles.set('octo', { id: 101, login: 'Octo-Cat' });
    const tab = createClient(api.base);
    const { authorize, location } = await signIn(tab, 'github', 'octo');
    assert.equal(authorize.origin + authorize.pathname, `${fake.base}/authorize`);
    assert.equal(authorize.searchParams.get('client_id'), 'gh-id');
    assert.equal(authorize.searchParams.get('redirect_uri'), `${APP_URL}/api/auth/oauth/github/callback`);
    assert.equal(authorize.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(authorize.searchParams.get('scope'), null, 'GitHub: public profile only');
    const verifier = fake.verifiers.get('octo');
    const expected = crypto.createHash('sha256').update(verifier).digest('base64url');
    assert.equal(authorize.searchParams.get('code_challenge'), expected, 'the verifier matches the challenge');
    assert.ok(!authorize.toString().includes('gh-secret'), 'the client secret never reaches the browser');
    assert.equal(location, `${APP_URL}/play`);
    assert.ok(!fake.requestedPaths.includes('/user/emails'), 'emails are never fetched');

    const google = await tab.get('/api/auth/oauth/google');
    assert.equal(new URL(google.headers.get('location')).searchParams.get('scope'), 'openid profile');
  });

  test('a new GitHub user gets an account and a session that plays ranked', async () => {
    fake.profiles.set('octo', { id: 101, login: 'Octo-Cat' });
    const tab = createClient(api.base);
    const { location } = await signIn(tab, 'github', 'octo', { from: '/leaderboard' });
    assert.equal(location, `${APP_URL}/leaderboard`);
    const me = (await tab.get('/api/auth/me')).body.data;
    assert.deepEqual(me, {
      username: 'octo_cat',
      hasPassword: false,
      providers: ['github'],
      canSetPasswordWithoutCurrent: true,
    });
    assert.equal((await tab.post('/api/puzzles/today/progress')).status, 200);

    // Signing in again finds the same account, and a taken username gets a suffix.
    fake.profiles.set('octo2', { id: 202, login: 'octo_cat' });
    const second = createClient(api.base);
    await signIn(second, 'github', 'octo2');
    assert.match((await second.get('/api/auth/me')).body.data.username, /^octo_cat_\d{4}$/);
    const again = createClient(api.base);
    await signIn(again, 'github', 'octo');
    assert.equal((await again.get('/api/auth/me')).body.data.username, 'octo_cat');
    assert.equal(await User.countDocuments(), 2);
  });

  test('a Google sign-in never joins an existing GitHub account on its own', async () => {
    fake.profiles.set('gh', { id: 1, login: 'sam' });
    fake.profiles.set('g', { id: 'g-1', login: 'sam' });
    await signIn(createClient(api.base), 'github', 'gh');
    await signIn(createClient(api.base), 'google', 'g');
    assert.equal(await User.countDocuments(), 2);
  });

  test('in production, sign-in started on another host moves to the callback host first', async () => {
    fake.profiles.set('octo', { id: 101, login: 'octo' });
    const tab = createClient(api.base);
    const env = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    let start;
    try {
      start = await tab.get('/api/auth/oauth/github?from=%2Fleaderboard');
    } finally {
      process.env.NODE_ENV = env;
    }
    assert.equal(start.status, 302);
    assert.equal(start.headers.get('location'), `${APP_URL}/api/auth/oauth/github?from=%2Fleaderboard`);
    // No attempt was stored on the wrong host, so a callback there is still refused.
    const res = await tab.get('/api/auth/oauth/github/callback?code=octo&state=x');
    assert.equal(res.headers.get('location'), `${APP_URL}/login?oauth=state`);
  });

  test('bad, missing, reused or cross-provider state is refused', async () => {
    fake.profiles.set('octo', { id: 101, login: 'octo' });
    const tab = createClient(api.base);
    // No attempt started in this session.
    let res = await tab.get('/api/auth/oauth/github/callback?code=octo&state=abc');
    assert.equal(res.headers.get('location'), `${APP_URL}/login?oauth=state`);

    const start = await tab.get('/api/auth/oauth/github');
    const state = new URL(start.headers.get('location')).searchParams.get('state');
    res = await tab.get('/api/auth/oauth/github/callback?code=octo&state=wrong');
    assert.equal(res.headers.get('location'), `${APP_URL}/login?oauth=state`);
    // The failed callback used up the attempt, so the real state no longer works either.
    res = await tab.get(`/api/auth/oauth/github/callback?code=octo&state=${state}`);
    assert.equal(res.headers.get('location'), `${APP_URL}/login?oauth=state`);

    const google = await tab.get('/api/auth/oauth/google');
    const gState = new URL(google.headers.get('location')).searchParams.get('state');
    res = await tab.get(`/api/auth/oauth/github/callback?code=octo&state=${gState}`);
    assert.equal(res.headers.get('location'), `${APP_URL}/login?oauth=state`);

    // The provider's own error (user pressed Cancel).
    const again = await tab.get('/api/auth/oauth/github');
    const s2 = new URL(again.headers.get('location')).searchParams.get('state');
    res = await tab.get(`/api/auth/oauth/github/callback?error=access_denied&state=${s2}`);
    assert.equal(res.headers.get('location'), `${APP_URL}/login?oauth=denied`);
    assert.equal(await User.countDocuments(), 0);
  });

  test('the cookie lasts 10 minutes until sign-in finishes, then 14 days', async () => {
    fake.profiles.set('octo', { id: 101, login: 'octo' });
    const minutesLeft = (res) =>
      Math.round((new Date(/Expires=([^;]+)/.exec(res.headers.get('set-cookie'))[1]) - Date.now()) / 60_000);
    const tab = createClient(api.base);
    assert.equal(minutesLeft(await tab.get('/api/auth/oauth/github')), 10);
    const { callback } = await signIn(tab, 'github', 'octo');
    assert.equal(minutesLeft(callback), 14 * 24 * 60);
    // Starting again while signed in must not shorten the session.
    assert.equal(minutesLeft(await tab.get('/api/auth/oauth/github')), 14 * 24 * 60);
  });

  test('an expired attempt and a failed code exchange are refused', async () => {
    const tab = createClient(api.base);
    const realNow = Date.now;
    const start = await tab.get('/api/auth/oauth/github');
    const state = new URL(start.headers.get('location')).searchParams.get('state');
    Date.now = () => realNow() + 11 * 60 * 1000;
    try {
      const res = await tab.get(`/api/auth/oauth/github/callback?code=x&state=${state}`);
      assert.equal(res.headers.get('location'), `${APP_URL}/login?oauth=state`);
    } finally {
      Date.now = realNow;
    }

    const { location } = await signIn(tab, 'github', 'unknown-code');
    assert.equal(location, `${APP_URL}/login?oauth=failed`);
  });

  test('unsafe "from" values fall back to /play', async () => {
    fake.profiles.set('octo', { id: 101, login: 'octo' });
    for (const from of ['//evil.example', 'https://evil.example', '/\\evil.example']) {
      const tab = createClient(api.base);
      const { location } = await signIn(tab, 'github', 'octo', { from });
      assert.equal(location, `${APP_URL}/play`, from);
    }
  });

  test('connect and disconnect from the Account page', async () => {
    fake.profiles.set('gh-alice', { id: 555, login: 'alice' });
    fake.profiles.set('g-alice', { id: 'g-555', login: 'Alice A' });
    const alice = createClient(api.base);
    await signIn(alice, 'github', 'gh-alice');
    const linked = await connect(alice, 'google', 'g-alice');
    assert.equal(linked.location, `${APP_URL}/account?linked=google`);
    const me = (await alice.get('/api/auth/me')).body.data;
    assert.equal(me.username, 'alice');
    assert.deepEqual(me.providers, ['github', 'google']);
    assert.equal(await User.countDocuments(), 1);

    // Linking needs a signed-in user.
    const guest = createClient(api.base);
    assert.equal((await guest.post('/api/auth/oauth/github/link', {})).status, 401);

    // The same GitHub account can't be linked to a second user.
    fake.profiles.set('gh-bob', { id: 556, login: 'bob' });
    const bob = createClient(api.base);
    await signIn(bob, 'github', 'gh-bob');
    const taken = await connect(bob, 'google', 'g-alice');
    assert.equal(taken.location, `${APP_URL}/account?oauth=linked`);

    const unlinked = await alice.post('/api/auth/oauth/github/unlink', {});
    assert.equal(unlinked.status, 200);
    assert.deepEqual(unlinked.body.data.providers, ['google']);
    assert.equal((await guest.post('/api/auth/oauth/github/unlink', {})).status, 401);
  });

  test("the only connected account can't be disconnected, even with a password", async () => {
    fake.profiles.set('octo', { id: 101, login: 'octo' });
    const tab = createClient(api.base);
    await signIn(tab, 'github', 'octo');
    assert.equal((await tab.post('/api/auth/oauth/github/unlink', {})).status, 400);

    await tab.put('/api/auth/password', { password: PASSWORD });
    assert.equal((await tab.post('/api/auth/oauth/github/unlink', { currentPassword: PASSWORD })).status, 400);
    assert.deepEqual((await tab.get('/api/auth/me')).body.data.providers, ['github']);
  });

  test('disconnecting both accounts at once keeps one', async () => {
    fake.profiles.set('octo', { id: 101, login: 'octo' });
    fake.profiles.set('g', { id: 'g-1', login: 'octo' });
    await signIn(createClient(api.base), 'github', 'octo');
    const user = await User.findOneAndUpdate({}, { googleId: 'g-1' }, { returnDocument: 'after' });
    const proof = { recentSignIn: true };
    const results = await Promise.allSettled([
      unlinkProvider(user, 'github', proof),
      unlinkProvider(user, 'google', proof),
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
    assert.equal(User.signInMethods(await User.findOne()).length, 1);
  });

  test('connecting and disconnecting need the current password or a recent sign-in', async () => {
    fake.profiles.set('octo', { id: 101, login: 'octo' });
    fake.profiles.set('g', { id: 'g-1', login: 'octo' });
    await signIn(createClient(api.base), 'github', 'octo').then(({ callback }) => assert.equal(callback.status, 302));
    await User.updateOne({}, { passwordHash: bcrypt.hashSync(PASSWORD, 4) });
    const tab = createClient(api.base);
    await tab.post('/api/auth/login', { username: 'octo', password: PASSWORD });

    const link = '/api/auth/oauth/google/link';
    assert.equal((await tab.post(link, {})).status, 403);
    assert.equal((await tab.post(link, { currentPassword: 'wrong password' })).status, 403);
    assert.equal((await tab.post(link, { currentPassword: 5 })).status, 400);
    // The old GET link flag no longer starts a connection: it is an ordinary sign-in.
    const start = await tab.get('/api/auth/oauth/google?link=1');
    const state = new URL(start.headers.get('location')).searchParams.get('state');
    const other = createClient(api.base, { cookie: tab.cookie });
    await other.get(`/api/auth/oauth/google/callback?code=g&state=${state}`);
    assert.deepEqual((await User.findOne({ username: 'octo' }).lean()).googleId, undefined);

    await User.deleteOne({ googleId: 'g-1' });
    const back = createClient(api.base);
    await back.post('/api/auth/login', { username: 'octo', password: PASSWORD });
    const { location } = await connect(back, 'google', 'g', { currentPassword: PASSWORD });
    assert.equal(location, `${APP_URL}/account?linked=google`);

    const again = createClient(api.base);
    await again.post('/api/auth/login', { username: 'octo', password: PASSWORD });
    assert.equal((await again.post('/api/auth/oauth/github/unlink', {})).status, 403);
    const done = await again.post('/api/auth/oauth/github/unlink', { currentPassword: PASSWORD });
    assert.deepEqual(done.body.data.providers, ['google']);
    assert.equal((await again.get('/api/auth/me')).body.data.username, 'octo', 'this session stays');
    assert.equal((await back.get('/api/auth/me')).body.data, null, 'other sessions end');
  });

  test('disconnecting a provider that is not connected does not count as a recent sign-in', async () => {
    fake.profiles.set('octo', { id: 101, login: 'octo' });
    const tab = createClient(api.base);
    await signIn(tab, 'github', 'octo');
    const realNow = Date.now;
    Date.now = () => realNow() + 11 * 60 * 1000;
    try {
      assert.equal((await tab.post('/api/auth/oauth/google/unlink', {})).status, 200);
      assert.equal((await tab.get('/api/auth/me')).body.data.canSetPasswordWithoutCurrent, false);
      assert.equal((await tab.post('/api/auth/oauth/google/link', {})).status, 403);
    } finally {
      Date.now = realNow;
    }
  });

  test('a connected provider is never replaced by another one', async () => {
    fake.profiles.set('octo', { id: 101, login: 'octo' });
    const tab = createClient(api.base);
    await signIn(tab, 'github', 'octo');
    assert.equal((await tab.post('/api/auth/oauth/github/link', {})).status, 409);
    // Same check in the database, for a provider connected in between.
    const user = await User.findOne();
    assert.deepEqual(await resolveOAuthAccount('github', { providerId: '999' }, user), { error: 'connected' });
    assert.equal((await User.findOne()).githubId, '101');
  });

  test('a profile without a user ID is refused', async () => {
    fake.profiles.set('no-id', { login: 'ghost' });
    for (const provider of ['github', 'google']) {
      const { location } = await signIn(createClient(api.base), provider, 'no-id');
      assert.equal(location, `${APP_URL}/login?oauth=failed`, provider);
    }
    assert.equal(await User.countDocuments(), 0);
  });
});

describe('first GitHub/Google sign-in races', () => {
  before(startDb);
  after(stopDb);
  beforeEach(clearDb);

  test('two callbacks for the same new user at once make one account', async () => {
    const profile = { providerId: '42', usernameHint: 'octocat' };
    const results = await Promise.all([
      resolveOAuthAccount('github', profile, null),
      resolveOAuthAccount('github', profile, null),
    ]);
    assert.ok(results[0].user._id.equals(results[1].user._id));
    assert.equal(await User.countDocuments({}), 1);
  });

  test('two new users wanting the same username both get an account', async () => {
    const results = await Promise.all([
      resolveOAuthAccount('github', { providerId: '1', usernameHint: 'sam' }, null),
      resolveOAuthAccount('google', { providerId: '2', usernameHint: 'sam' }, null),
    ]);
    const names = results.map((r) => r.user.username);
    assert.equal(new Set(names).size, 2);
    assert.ok(names.includes('sam'));
    assert.equal(await User.countDocuments({}), 2);
  });
});

describe('GitHub/Google sign-in rate limit', () => {
  let api;
  let tearDown;

  before(async () => {
    process.env.AUTH_RATE_LIMIT = '2';
    process.env.OAUTH_RATE_LIMIT = '3';
    ({ tearDown } = await setUpProviders());
    await startDb();
    api = await listen(createApp());
  });
  after(async () => {
    await api.close();
    await stopDb();
    await tearDown();
    delete process.env.AUTH_RATE_LIMIT;
    delete process.env.OAUTH_RATE_LIMIT;
  });

  test('has its own budget and sends players back to a page when it runs out', async () => {
    const tab = createClient(api.base);
    // More than the login budget (2) still works: OAuth no longer shares it.
    for (let i = 0; i < 3; i++) {
      const res = await tab.get('/api/auth/oauth/github');
      assert.equal(res.status, 302);
      assert.ok(!res.headers.get('location').startsWith(APP_URL));
    }
    const blocked = await tab.get('/api/auth/oauth/github');
    assert.equal(blocked.status, 302);
    assert.equal(blocked.headers.get('location'), `${APP_URL}/login?oauth=busy`);

    // Password login keeps its own budget, untouched by the OAuth requests above.
    const login = await createClient(api.base).post('/api/auth/login', {
      username: 'nobody',
      password: 'wrong password',
    });
    assert.notEqual(login.status, 429);
  });
});
