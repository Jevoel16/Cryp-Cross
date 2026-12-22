import { useState } from 'react';
import { PROVIDER_LABELS, oauthStartUrl } from '../../lib/oauth';
import { describedBy } from '../../lib/forms';
import FormMessage from '../FormMessage';

// Asks once more before deleting; needs the same proof as changing the password.
export default function DeleteAccount({ user, submit, onDelete }) {
  const [confirming, setConfirming] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const { busy, message, reset } = submit;
  const needsCurrent = user.hasPassword && !user.canSetPasswordWithoutCurrent;
  const needsSignIn = !user.hasPassword && !user.canSetPasswordWithoutCurrent;

  const onSubmit = (e) => {
    e.preventDefault();
    onDelete(needsCurrent ? { currentPassword } : {});
  };

  const onCancel = () => {
    setCurrentPassword('');
    reset();
    setConfirming(false);
  };

  return (
    <>
      <h2>Delete account</h2>
      <p className="hint">
        Removes your account, solves, streak and leaderboard entries. This can&apos;t be undone.
        {needsSignIn && user.providers.length > 0 && (
          <>
            {' '}
            For safety,{' '}
            <a href={oauthStartUrl(user.providers[0], { from: '/account' })}>
              sign in again with {PROVIDER_LABELS[user.providers[0]]}
            </a>{' '}
            first.
          </>
        )}
      </p>
      {!needsSignIn && !confirming && (
        <p className="account-actions">
          <button type="button" className="secondary-btn" onClick={() => setConfirming(true)}>
            Delete account
          </button>
        </p>
      )}
      {!needsSignIn && confirming && (
        <form className="delete-form" onSubmit={onSubmit}>
          <p>
            Delete <strong>{user.username}</strong> for good?
          </p>
          {needsCurrent && (
            <div className="form-group">
              <label htmlFor="delete-password">Current password</label>
              <input
                id="delete-password"
                {...describedBy(message, 'delete-message')}
                name="currentPassword"
                type="password"
                autoComplete="current-password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                disabled={busy}
              />
            </div>
          )}
          <p className="account-actions">
            {/* Focus starts on Cancel, so a stray Enter deletes nothing. */}
            <button type="button" className="secondary-btn" onClick={onCancel} disabled={busy} autoFocus>
              Cancel
            </button>
            <button type="submit" className="secondary-btn danger-btn" disabled={busy}>
              {busy ? 'Deleting...' : 'Delete for good'}
            </button>
          </p>
        </form>
      )}
      <FormMessage message={message} id="delete-message" />
    </>
  );
}
