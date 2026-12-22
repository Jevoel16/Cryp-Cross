const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const User = require('../models/user');
const Attempt = require('../models/attempt');
const { deleteSessionsOf } = require('../lib/session');
const { USERNAME } = require('../lib/validate');
const { HttpError } = require('../lib/httpError');

const BCRYPT_ROUNDS = 12;
const DUPLICATE_KEY = 11000;
// Compared against when the username is unknown so login takes the same time either way.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', BCRYPT_ROUNDS);

const providerField = (id) => `${id}Id`;
const usernameTaken = () => new HttpError(409, 'That username is taken');

// Only accounts with a password can log in this way; the answer never says which part was wrong.
async function verifyLogin({ username, password }) {
  const user = await User.findOne({ username });
  const matches = await bcrypt.compare(password, user?.passwordHash || DUMMY_HASH);
  if (!user || !user.passwordHash || !matches) throw new HttpError(401, 'Wrong username or password');
  return user;
}

async function changeUsername(user, username) {
  if (username === user.username) return user;
  if (await User.exists({ username })) throw usernameTaken();
  user.username = username;
  try {
    await user.save();
  } catch (error) {
    // Two players can pass the check above at once; the unique index decides.
    if (error.code === DUPLICATE_KEY) throw usernameTaken();
    throw error;
  }
  return user;
}

// Asked before any change to how an account signs in, so a stolen session can't take it over.
// `recentSignIn` is true inside the 10 minute GitHub/Google window; otherwise the current password is the proof.
async function proveIdentity(user, { currentPassword, recentSignIn }) {
  let proven = recentSignIn;
  if (!proven && user.passwordHash && currentPassword) {
    proven = await bcrypt.compare(currentPassword, user.passwordHash);
  }
  if (!proven) {
    throw new HttpError(
      403,
      user.passwordHash
        ? 'Current password is wrong. Forgot it? Sign in with GitHub or Google, then try again within 10 minutes.'
        : 'Sign in with GitHub or Google again, then try again within 10 minutes.',
    );
  }
}

async function changePassword(user, { password, currentPassword }, { recentSignIn }) {
  await proveIdentity(user, { currentPassword, recentSignIn });
  user.passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  user.passwordChangedAt = new Date();
  await user.save();
  return user;
}

// "Octo Cat!" -> "octo_cat"; replaced when too short to be a valid username.
function usernameBase(hint) {
  const cleaned = String(hint || '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 20);
  return cleaned.length >= 3 ? cleaned : 'player';
}

async function uniqueUsername(hint) {
  const base = usernameBase(hint);
  if (!(await User.exists({ username: base }))) return base;
  for (let i = 0; i < 8; i++) {
    const candidate = `${base.slice(0, 15)}_${crypto.randomInt(1000, 10000)}`;
    if (USERNAME.test(candidate) && !(await User.exists({ username: candidate }))) return candidate;
  }
  return `player_${crypto.randomBytes(4).toString('hex')}`;
}

// Refused while the provider is connected, so a new one never silently replaces it.
async function startLink(user, provider, proof) {
  if (user[providerField(provider)]) throw new HttpError(409, 'Disconnect the current one first.');
  await proveIdentity(user, proof);
}

// The filter repeats the "not connected yet" check, and a provider someone else owns hits the unique index.
async function linkProvider(user, field, providerId) {
  try {
    const linked = await User.findOneAndUpdate(
      { _id: user._id, [field]: { $exists: false } },
      { $set: { [field]: providerId, passwordChangedAt: new Date() } },
      { returnDocument: 'after' },
    );
    return linked ? { user: linked } : { error: 'connected' };
  } catch (error) {
    if (error.code === DUPLICATE_KEY) return { error: 'linked' };
    throw error;
  }
}

// Finds or creates the account for a provider profile. Returns { user } or { error } ('linked' or 'connected').
async function resolveOAuthAccount(provider, profile, linkUser) {
  const field = providerField(provider);
  const owner = await User.findOne({ [field]: profile.providerId });

  // Connecting from the Account page.
  if (linkUser) {
    if (owner) return owner._id.equals(linkUser._id) ? { user: owner } : { error: 'linked' };
    return linkProvider(linkUser, field, profile.providerId);
  }
  if (owner) return { user: owner };

  // Matched by provider ID only (no email); players link providers from the Account page.
  // A double-clicked sign-in or a username taken in between hits a unique index, so look again and retry.
  for (let tries = 1; ; tries++) {
    try {
      const user = new User({ username: await uniqueUsername(profile.usernameHint), [field]: profile.providerId });
      await user.save();
      return { user };
    } catch (error) {
      if (error.code !== DUPLICATE_KEY || tries === 3) throw error;
      const winner = await User.findOne({ [field]: profile.providerId });
      if (winner) return { user: winner };
    }
  }
}

// Disconnects a provider while another stays; the database checks that, so two at once can't remove both.
async function unlinkProvider(user, provider, proof) {
  const field = providerField(provider);
  if (!user[field]) return user;
  await proveIdentity(user, proof);
  const updated = await User.findOneAndUpdate(
    User.whileAnotherProvider({ _id: user._id }, provider),
    { $unset: { [field]: 1 }, $set: { passwordChangedAt: new Date() } },
    { returnDocument: 'after' },
  );
  if (!updated) throw new HttpError(400, 'This is your only connected account. Connect another one first.');
  return updated;
}

// The account goes last, so a failed delete can be tried again.
async function deleteAccount(user, proof) {
  await proveIdentity(user, proof);
  await Attempt.deleteMany({ user: user._id });
  await deleteSessionsOf(user._id);
  await User.deleteOne({ _id: user._id });
}

module.exports = {
  BCRYPT_ROUNDS,
  verifyLogin,
  changeUsername,
  changePassword,
  startLink,
  resolveOAuthAccount,
  unlinkProvider,
  deleteAccount,
  usernameBase,
};
