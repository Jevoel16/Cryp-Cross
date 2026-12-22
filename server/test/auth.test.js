const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { startDb, clearDb, stopDb, listen, createClient } = require('./helpers/db');
const { setUpProviders, signIn } = require('./helpers/oauth');
const { createApp } = require('../app');
const { loadSessionUser } = require('../middleware/auth');
const User = require('../models/user');
const Attempt = require('../models/attempt');
const mongoose = require('mongoose');

const PASSWORD = 'correct horse battery';

describe('accounts', () => {
  let api;
  let fake;
  let tearDown;

  before(async () => {
    process.env.AUTH_RATE_LIMIT = '1000';
    ({ fake, tearDown } = await setUpProviders());
    await startDb();
    api = await listen(createApp());
  });
  after(async () => {
    await api.close();
    await stopDb();
    await tearDown();
    delete process.env.AUTH_RATE_LIMIT;
  });
  beforeEach(async () => {
    await clearDb();
    fake.profiles.clear();
  });

  // A GitHub-created account, signed in, that sets a password right away.
  async function accountWithPassword(login, id) {
    fake.profiles.set(login, { id, login });
    const tab = createClient(api.base);
    await signIn(tab, 'github', login);
    const set = await tab.put('/api/auth/password', { password: PASSWORD });
    assert.equal(set.status, 200);
    return tab;
  }

  test('the old email routes are gone', async () => {
    const tab = createClient(api.base);
    for (const path of [
      '/api/auth/signup',
      '/api/auth/verify-email',
      '/api/auth/forgot-password',
      '/api/auth/reset-password',
    ]) {
      assert.equal((await tab.post(path, {})).status, 404, path);
    }
  });

  test('a fresh GitHub sign-in can set a password; it is hashed and no email is stored', async () => {
    const tab = await accountWithPassword('Alice', 1);
    const me = (await tab.get('/api/auth/me')).body.data;
    assert.equal(me.username, 'alice');
    assert.equal(me.hasPassword, true);
    assert.deepEqual(me.providers, ['github']);
    assert.equal('email' in me, false);

    const user = await User.findOne({ username: 'alice' }).lean();
    assert.equal(user.email, undefined);
    assert.notEqual(user.passwordHash, PASSWORD);
    assert.match(user.passwordHash, /^\$2[aby]\$12\$/);
    // Saving the password keeps this session signed in.
    assert.equal((await tab.post('/api/puzzles/today/progress')).status, 200);
  });

  test('login with username and password, me and logout', async () => {
    await accountWithPassword('alice', 1);
    const tab = createClient(api.base);
    assert.equal((await tab.get('/api/auth/me')).body.data, null);

    const wrong = await tab.post('/api/auth/login', { username: 'alice', password: 'wrong password!' });
    assert.equal(wrong.status, 401);
    const unknown = await tab.post('/api/auth/login', { username: 'ghost', password: 'whatever123' });
    assert.equal(unknown.status, 401);
    assert.equal(unknown.body.message, wrong.body.message, 'no hint which part was wrong');
    assert.equal((await tab.post('/api/auth/login', { password: 'x' })).status, 400);

    const ok = await tab.post('/api/auth/login', { username: ' ALICE ', password: PASSWORD });
    assert.equal(ok.status, 200);
    const cookie = ok.headers.get('set-cookie');
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Lax/i);
    assert.equal((await tab.get('/api/auth/me')).body.data.username, 'alice');

    assert.equal((await tab.post('/api/auth/logout')).status, 200);
    assert.equal((await tab.get('/api/auth/me')).body.data, null);
  });

  test('accounts without a password cannot log in with one', async () => {
    fake.profiles.set('bob', { id: 2, login: 'bob' });
    await signIn(createClient(api.base), 'github', 'bob');
    const res = await createClient(api.base).post('/api/auth/login', { username: 'bob', password: 'anything long' });
    assert.equal(res.status, 401);
  });

  test('changing the password needs the current one and ends other sessions', async () => {
    const first = await accountWithPassword('alice', 1);
    const tab = createClient(api.base);
    await tab.post('/api/auth/login', { username: 'alice', password: PASSWORD });

    // Signed in by password: the current password is required.
    assert.equal((await tab.put('/api/auth/password', { password: 'a brand new password' })).status, 403);
    const wrong = await tab.put('/api/auth/password', {
      password: 'a brand new password',
      currentPassword: 'nope nope nope',
    });
    assert.equal(wrong.status, 403);
    assert.equal((await tab.put('/api/auth/password', { password: 'short', currentPassword: PASSWORD })).status, 400);
    const ok = await tab.put('/api/auth/password', { password: 'a brand new password', currentPassword: PASSWORD });
    assert.equal(ok.status, 200);

    assert.equal((await tab.get('/api/auth/me')).body.data.username, 'alice', 'this session stays');
    assert.equal((await first.get('/api/auth/me')).body.data, null, 'other sessions end');
    assert.equal(
      (await createClient(api.base).post('/api/auth/login', { username: 'alice', password: PASSWORD })).status,
      401,
    );
    assert.equal(
      (await createClient(api.base).post('/api/auth/login', { username: 'alice', password: 'a brand new password' }))
        .status,
      200,
    );
  });

  test('a copied session cookie stops working once the password changes', async () => {
    const tab = await accountWithPassword('alice', 1);
    const copy = createClient(api.base, { cookie: tab.cookie });
    assert.equal((await copy.get('/api/auth/me')).body.data.username, 'alice');
    const body = { password: 'a brand new password', currentPassword: PASSWORD };
    assert.equal((await tab.put('/api/auth/password', body)).status, 200);
    assert.equal((await tab.get('/api/auth/me')).body.data.username, 'alice');
    assert.equal((await copy.get('/api/auth/me')).body.data, null);
  });

  test('a session in daily use still ends 30 days after sign-in', async () => {
    const tab = await accountWithPassword('alice', 1);
    const realNow = Date.now;
    Date.now = () => realNow() + 31 * 24 * 60 * 60 * 1000;
    try {
      // The store drops idle sessions after 14 days, so check the sign-in age on its own.
      const req = { session: { userId: String((await User.findOne())._id), authAt: realNow(), authVia: 'oauth' } };
      assert.equal(await loadSessionUser(req), null);
      assert.equal(req.session.userId, undefined);
    } finally {
      Date.now = realNow;
    }
    assert.equal((await tab.get('/api/auth/me')).body.data.username, 'alice');
  });

  test('forgot password: a recent GitHub sign-in can set a new one, an old one cannot', async () => {
    await accountWithPassword('alice', 1);
    const tab = createClient(api.base);
    await signIn(tab, 'github', 'alice');
    assert.equal((await tab.get('/api/auth/me')).body.data.canSetPasswordWithoutCurrent, true);

    const realNow = Date.now;
    Date.now = () => realNow() + 11 * 60 * 1000;
    try {
      assert.equal((await tab.put('/api/auth/password', { password: 'too late password' })).status, 403);
      assert.equal((await tab.get('/api/auth/me')).body.data.canSetPasswordWithoutCurrent, false);
    } finally {
      Date.now = realNow;
    }
    assert.equal((await tab.put('/api/auth/password', { password: 'a recovered password' })).status, 200);
    // The grace window closes once used.
    assert.equal((await tab.put('/api/auth/password', { password: 'yet another password' })).status, 403);
  });

  test('deleting an account removes its solves and sessions, and nobody else’s', async () => {
    const alice = await accountWithPassword('alice', 1);
    const bob = await accountWithPassword('bob', 2);
    const phone = createClient(api.base);
    await phone.post('/api/auth/login', { username: 'alice', password: PASSWORD });
    await alice.post('/api/puzzles/today/progress');
    await bob.post('/api/puzzles/today/progress');
    const sessions = mongoose.connection.collection('sessions');
    const aliceId = String((await User.findOne({ username: 'alice' }))._id);
    const aliceSessions = () => sessions.countDocuments({ session: { $regex: aliceId } });
    assert.equal(await aliceSessions(), 2);

    const res = await alice.del('/api/auth/account', { currentPassword: PASSWORD });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('set-cookie'), /^cc\.sid=;/);
    assert.equal(await User.exists({ username: 'alice' }), null);
    assert.equal(await Attempt.countDocuments({ user: aliceId }), 0);
    assert.equal(await aliceSessions(), 0);
    assert.equal((await phone.get('/api/auth/me')).body.data, null);

    assert.equal((await bob.get('/api/auth/me')).body.data.username, 'bob');
    assert.equal(await Attempt.countDocuments(), 1);
  });

  test('deleting an account needs the current password or a recent sign-in', async () => {
    const tab = await accountWithPassword('alice', 1);
    assert.equal((await tab.del('/api/auth/account')).status, 403);
    assert.equal((await tab.del('/api/auth/account', { currentPassword: 'wrong password' })).status, 403);
    assert.equal((await createClient(api.base).del('/api/auth/account')).status, 401);
    const evil = createClient(api.base, { origin: 'https://evil.example', cookie: tab.cookie });
    assert.equal((await evil.del('/api/auth/account', { currentPassword: PASSWORD })).status, 403);
    assert.equal(await User.countDocuments(), 1);

    const fresh = createClient(api.base);
    await signIn(fresh, 'github', 'alice');
    assert.equal((await fresh.del('/api/auth/account')).status, 200);
    assert.equal(await User.countDocuments(), 0);
  });

  test('password and username changes need a session', async () => {
    const guest = createClient(api.base);
    assert.equal((await guest.put('/api/auth/password', { password: 'a long password!' })).status, 401);
    assert.equal((await guest.put('/api/auth/username', { username: 'zed' })).status, 401);
  });

  test('users can change their username', async () => {
    const alice = await accountWithPassword('alice', 1);
    await accountWithPassword('bob', 2);
    assert.equal((await alice.put('/api/auth/username', { username: 'Bob' })).status, 409);
    assert.equal((await alice.put('/api/auth/username', { username: 'no spaces' })).status, 400);
    const ok = await alice.put('/api/auth/username', { username: 'Alice_2' });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.username, 'alice_2');
    assert.equal(
      (await createClient(api.base).post('/api/auth/login', { username: 'alice_2', password: PASSWORD })).status,
      200,
    );
  });

  test('writes from foreign origins or without JSON are refused', async () => {
    const evil = createClient(api.base, { origin: 'https://evil.example' });
    assert.equal((await evil.post('/api/auth/login', { username: 'alice', password: 'x' })).status, 403);

    const form = await fetch(`${api.base}/api/auth/logout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: 'http://localhost:3000' },
      body: 'a=1',
    });
    assert.equal(form.status, 415);
  });
});

describe('auth rate limit', () => {
  let api;

  before(async () => {
    process.env.AUTH_RATE_LIMIT = '3';
    await startDb();
    api = await listen(createApp());
  });
  after(async () => {
    await api.close();
    await stopDb();
    delete process.env.AUTH_RATE_LIMIT;
  });

  test('blocks repeated login attempts', async () => {
    await User.create({ username: 'alice', passwordHash: bcrypt.hashSync(PASSWORD, 4) });
    const tab = createClient(api.base);
    const statuses = [];
    for (let i = 0; i < 4; i++) {
      statuses.push((await tab.post('/api/auth/login', { username: 'alice', password: 'wrong password' })).status);
    }
    assert.deepEqual(statuses, [401, 401, 401, 429]);
  });

  test('blocks guesses at one username from many addresses, but not other players', async () => {
    process.env.TRUST_PROXY = '1';
    const proxied = await listen(createApp());
    try {
      const passwordHash = bcrypt.hashSync(PASSWORD, 4);
      await User.create([
        { username: 'target', passwordHash },
        { username: 'other', passwordHash },
      ]);
      const login = (ip, username, password) =>
        fetch(`${proxied.base}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip },
          body: JSON.stringify({ username, password }),
        }).then((res) => res.status);
      for (let i = 1; i <= 50; i++) assert.equal(await login(`198.51.100.${i}`, 'target', 'wrong password'), 401);
      assert.equal(await login('198.51.100.51', ' TARGET ', 'wrong password'), 429);
      assert.equal(await login('198.51.100.52', 'other', PASSWORD), 200);
    } finally {
      await proxied.close();
      delete process.env.TRUST_PROXY;
    }
  });

  test('the production cookie is locked to this host, and logout clears it', async () => {
    const saved = { NODE_ENV: process.env.NODE_ENV };
    Object.assign(process.env, { NODE_ENV: 'production', TRUST_PROXY: '1', SESSION_SECRET: 'test-only' });
    const live = await listen(createApp());
    try {
      await User.create({ username: 'prod', passwordHash: bcrypt.hashSync(PASSWORD, 4) });
      const post = (path, cookie, body) =>
        fetch(live.base + path, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Forwarded-Proto': 'https',
            'X-Forwarded-For': '192.0.2.9',
            Cookie: cookie,
          },
          body: JSON.stringify(body),
        });
      const cookie = (await post('/api/auth/login', '', { username: 'prod', password: PASSWORD })).headers.get(
        'set-cookie',
      );
      assert.match(cookie, /^__Host-cc\.sid=/);
      for (const flag of [/; Path=\/;/, /; Secure/, /; HttpOnly/]) assert.match(cookie, flag);
      assert.doesNotMatch(cookie, /Domain/i);
      const cleared = (await post('/api/auth/logout', cookie.split(';')[0], {})).headers.get('set-cookie');
      assert.match(cleared, /^__Host-cc\.sid=;.*Path=\/.*Expires=Thu, 01 Jan 1970.*Secure/);
    } finally {
      await live.close();
      delete process.env.SESSION_SECRET;
      process.env.NODE_ENV = saved.NODE_ENV;
      delete process.env.TRUST_PROXY;
    }
  });

  test('counts one IPv6 network as one address', async () => {
    process.env.TRUST_PROXY = '1';
    const proxied = await listen(createApp());
    try {
      const statuses = [];
      for (let i = 1; i <= 4; i++) {
        const res = await fetch(`${proxied.base}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `2001:db8:1:2::${i}` },
          body: JSON.stringify({ username: 'nobody', password: 'wrong password' }),
        });
        statuses.push(res.status);
      }
      assert.deepEqual(statuses, [401, 401, 401, 429]);
    } finally {
      await proxied.close();
      delete process.env.TRUST_PROXY;
    }
  });
});
