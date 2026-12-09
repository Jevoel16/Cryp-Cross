const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startDb, clearDb, stopDb } = require('./helpers/db');
const User = require('../models/user');
const Attempt = require('../models/attempt');
const { removeDemoUsers } = require('../lib/db');

describe('removeDemoUsers', () => {
  before(startDb);
  after(stopDb);
  beforeEach(clearDb);

  test('deletes a leftover demo user and its attempts, and nothing else', async () => {
    const { insertedId: demoId } = await User.collection.insertOne({
      username: 'demo',
      passwordHash: 'x',
      isDemo: true,
    });
    const player = await User.create({ username: 'player', githubId: '1' });
    await Attempt.collection.insertMany([
      { user: demoId, date: '2026-12-09', startedAt: new Date(), grid: [] },
      { user: player._id, date: '2026-12-09', startedAt: new Date(), grid: [] },
    ]);

    assert.equal(await removeDemoUsers(), 1);
    assert.equal(await User.collection.countDocuments({ isDemo: true }), 0);
    assert.equal(await User.countDocuments(), 1);
    assert.equal(await Attempt.countDocuments({ user: demoId }), 0);
    assert.equal(await Attempt.countDocuments({ user: player._id }), 1);
  });

  test('does nothing when there is no demo user', async () => {
    assert.equal(await removeDemoUsers(), 0);
  });
});
