import { useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import FormMessage from '../FormMessage';
import { ProviderIcon } from '../OAuthButtons';
import useSubmitState from '../../hooks/useSubmitState';
import { api } from '../../api';
import { describedBy } from '../../lib/forms';
import { OAUTH_ERRORS, PROVIDER_LABELS, oauthStartUrl, useOAuthProviders } from '../../lib/oauth';
import { SUBMIT, idleSubmit } from '../../lib/submitMachine';

// Changes need the current password unless signed in via GitHub/Google in the last 10 minutes.
export default function ConnectedAccounts({ user, setUser, refresh }) {
  const providers = useOAuthProviders();
  const [params] = useSearchParams();
  const linked = PROVIDER_LABELS[params.get('linked')];
  const [currentPassword, setCurrentPassword] = useState('');
  const passwordForm = useRef(null);
  const needsCurrent = user.hasPassword && !user.canSetPasswordWithoutCurrent;
  const needsSignIn = !user.hasPassword && !user.canSetPasswordWithoutCurrent;
  const oauthError = OAUTH_ERRORS[params.get('oauth')];
  // The result of a connect attempt comes back in the URL, so it starts as a finished submit.
  const { busy, message, run } = useSubmitState(
    oauthError
      ? { status: SUBMIT.ERROR, message: oauthError }
      : linked
        ? { status: SUBMIT.SUCCESS, message: `${linked} connected. You can now sign in with it.` }
        : idleSubmit,
  );

  // Show connected providers even if their server config was later removed.
  const shown = [...new Set([...providers, ...user.providers])];
  if (!shown.length) return null;

  // A 403 can mean the sign-in window closed: reload the session so the password field shows.
  const change = async (action) => {
    if (needsCurrent && !passwordForm.current.reportValidity()) return;
    const error = await run(action);
    if (error?.status === 403) await refresh().catch(() => {});
  };
  const send = (provider, action) =>
    api(`/auth/oauth/${provider}/${action}`, { method: 'POST', body: needsCurrent ? { currentPassword } : {} });

  const link = (provider) =>
    change(async () => {
      const { url } = await send(provider, 'link');
      window.location.assign(url);
    });
  const unlink = (provider) =>
    change(async () => {
      setUser(await send(provider, 'unlink'));
      setCurrentPassword('');
      return `${PROVIDER_LABELS[provider]} disconnected.`;
    });

  return (
    <>
      <h2>Connected accounts</h2>
      {needsSignIn && user.providers.length > 0 && (
        <p className="hint">
          To connect or disconnect an account,{' '}
          <a href={oauthStartUrl(user.providers[0], { from: '/account' })}>
            sign in again with {PROVIDER_LABELS[user.providers[0]]}
          </a>{' '}
          first.
        </p>
      )}
      {needsCurrent && (
        <form ref={passwordForm} className="auth-form" onSubmit={(e) => e.preventDefault()}>
          <div className="form-group">
            <label htmlFor="connect-password">Current password, to connect or disconnect</label>
            <input
              id="connect-password"
              {...describedBy(message, 'connect-message')}
              name="currentPassword"
              type="password"
              autoComplete="current-password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              disabled={busy}
            />
          </div>
        </form>
      )}
      <ul className="connected-accounts">
        {shown.map((p) => {
          const connected = user.providers.includes(p);
          return (
            <li key={p}>
              <ProviderIcon provider={p} />
              <span className="connected-name">{PROVIDER_LABELS[p] || p}</span>
              {/* The only connected account has to stay, so it gets no button. */}
              {connected && user.providers.length === 1 && <span className="hint">Connected</span>}
              {connected && user.providers.length > 1 && (
                <button type="button" className="link-btn" onClick={() => unlink(p)} disabled={busy || needsSignIn}>
                  Disconnect
                </button>
              )}
              {!connected && providers.includes(p) && (
                <button type="button" className="link-btn" onClick={() => link(p)} disabled={busy || needsSignIn}>
                  Connect
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <FormMessage message={message} id="connect-message" />
    </>
  );
}
