const mongoose = require('mongoose');

// Created only via GitHub/Google (no email stored); an optional password enables username login.
const userSchema = new mongoose.Schema(
  {
    // Stored lowercase so "Alice" and "alice" can't both exist.
    username: { type: String, required: true, unique: true, lowercase: true, trim: true, match: /^[a-z0-9_]{3,20}$/ },
    // Missing until the player sets a password on the Account page.
    passwordHash: String,
    // Sessions created before this time are rejected (set when the password or a connected provider changes).
    passwordChangedAt: Date,
    // Linked OAuth accounts (provider user IDs).
    githubId: { type: String, unique: true, sparse: true },
    googleId: { type: String, unique: true, sparse: true },
  },
  { timestamps: true },
);

const PROVIDERS = Object.freeze(['github', 'google']);
const SIGN_IN_METHOD = Object.freeze({ PASSWORD: 'password', GITHUB: 'github', GOOGLE: 'google' });

// Every way this account can sign in; the list must never be empty.
function signInMethods(user) {
  const methods = PROVIDERS.filter((p) => user[`${p}Id`]);
  return user.passwordHash ? [SIGN_IN_METHOD.PASSWORD, ...methods] : methods;
}

// Mongo filter that lets a provider go only while another one stays connected.
// A password isn't enough: the freed GitHub/Google account could then open account after account.
const whileAnotherProvider = (filter, provider) => ({
  ...filter,
  $or: PROVIDERS.filter((p) => p !== provider).map((p) => ({ [`${p}Id`]: { $type: 'string' } })),
});

// Mongoose 9 hooks get no `next`: throwing rejects the save.
userSchema.pre('validate', function requireSignInMethod() {
  if (!signInMethods(this).length) throw new Error('An account needs at least one way to sign in');
});

userSchema.methods.toPublic = function toPublic() {
  return {
    username: this.username,
    hasPassword: Boolean(this.passwordHash),
    providers: PROVIDERS.filter((p) => this[`${p}Id`]),
  };
};

userSchema.statics.signInMethods = signInMethods;
userSchema.statics.whileAnotherProvider = whileAnotherProvider;
userSchema.statics.SIGN_IN_METHOD = SIGN_IN_METHOD;

module.exports = mongoose.model('User', userSchema);
