const mongoose = require('mongoose');
const User = require('../models/user');
const Attempt = require('../models/attempt');

// No query may hold a request longer than this.
const QUERY_TIMEOUT_MS = 5_000;

// The 2.x shared demo account had a public password, so it must not outlive its code.
// Raw collection calls, because the schema no longer has the isDemo field.
async function removeDemoUsers() {
  const ids = await User.collection.distinct('_id', { isDemo: true });
  if (!ids.length) return 0;
  await Attempt.deleteMany({ user: { $in: ids } });
  const { deletedCount } = await User.collection.deleteMany({ _id: { $in: ids } });
  return deletedCount;
}

async function connectDb(url = process.env.DATABASE_URL) {
  mongoose.set('maxTimeMS', QUERY_TIMEOUT_MS);
  await mongoose.connect(url, { serverSelectionTimeoutMS: 10_000, socketTimeoutMS: 20_000 });
  // Syncs indexes so pre-2.0 databases drop the old unique email index.
  await User.syncIndexes();
  await removeDemoUsers();
}

module.exports = { connectDb, removeDemoUsers };
