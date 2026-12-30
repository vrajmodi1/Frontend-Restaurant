import { useEffect, useState } from 'react';
import StaffLayout from '../components/StaffLayout.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { apiFetch } from '../utils/api.js';

function formatExpiryTime(iso) {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatDate(iso) {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function SecuritySettingsPage() {
  const { user, refreshUser, applyAuthSession, securityNotice, clearSecurityNotice } = useAuth();

  // Setup state (strictly in-memory; never stored in localStorage/sessionStorage/URL)
  const [setupPassword, setSetupPassword] = useState('');
  const [setupData, setSetupData] = useState(null);
  const [verifyCode, setVerifyCode] = useState('');
  const [remainingMs, setRemainingMs] = useState(null);

  // One-time recovery codes display state (strictly in-memory)
  const [recoveryCodes, setRecoveryCodes] = useState(null);
  const [codesFeedback, setCodesFeedback] = useState('');

  // Regenerate recovery codes state
  const [regenPassword, setRegenPassword] = useState('');
  const [regenCode, setRegenCode] = useState('');

  // Disable 2FA state
  const [disableMode, setDisableMode] = useState('totp'); // 'totp' | 'recovery'
  const [disablePassword, setDisablePassword] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [disableRecoveryCode, setDisableRecoveryCode] = useState('');

  // Password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  // Refresh profile on mount so remainingRecoveryCodes & mustEnrollTwoFactor stay accurate
  useEffect(() => {
    refreshUser?.().catch(() => {});
  }, [refreshUser]);

  // Live expiration countdown while pending QR setup is active
  useEffect(() => {
    if (!setupData?.expiresAt) {
      setRemainingMs(null);
      return undefined;
    }
    const update = () => {
      const diff = new Date(setupData.expiresAt).getTime() - Date.now();
      setRemainingMs(Math.max(0, diff));
    };
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [setupData?.expiresAt]);

  async function handleStartSetup(e) {
    e.preventDefault();
    if (busy) return;
    setError('');
    setMessage('');
    if (!setupPassword) {
      setError('Enter your current password to begin 2FA setup.');
      return;
    }
    setBusy(true);
    try {
      const data = await apiFetch('/api/auth/2fa/setup', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: setupPassword }),
      });
      setSetupData(data);
      setSetupPassword('');
      setRecoveryCodes(null);
      setCodesFeedback('');
    } catch (err) {
      setError(err.message || 'Unable to start 2FA setup.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCancelSetup() {
    if (busy) return;
    setError('');
    setMessage('');
    setBusy(true);
    try {
      await apiFetch('/api/auth/2fa/setup/cancel', { method: 'POST' });
      setSetupData(null);
      setVerifyCode('');
      setMessage('Pending 2FA setup cancelled and temporary secret cleared.');
    } catch (err) {
      setError(err.message || 'Unable to cancel pending 2FA setup.');
    } finally {
      setBusy(false);
    }
  }

  async function handleEnableSubmit(e) {
    e.preventDefault();
    if (busy) return;
    setError('');
    setMessage('');
    if (!/^\d{6}$/.test(verifyCode.trim())) {
      setError('Enter the 6-digit code shown in your authenticator app.');
      return;
    }
    setBusy(true);
    try {
      const data = await apiFetch('/api/auth/2fa/enable', {
        method: 'POST',
        body: JSON.stringify({ code: verifyCode.trim() }),
      });
      if (data.accessToken || data.user) {
        applyAuthSession?.(data);
      } else {
        await refreshUser?.();
      }
      clearSecurityNotice?.();
      setRecoveryCodes(data.recoveryCodes || []);
      setSetupData(null);
      setVerifyCode('');
      setCodesFeedback('');
      setMessage(
        'Two-factor authentication is now enabled. Save your one-time recovery codes right away — they are displayed only once.'
      );
    } catch (err) {
      if (err?.code === 'SETUP_EXPIRED') {
        setSetupData(null);
        setVerifyCode('');
      }
      setError(err.message || 'Unable to enable 2FA.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRegenerateCodes(e) {
    e.preventDefault();
    if (busy) return;
    setError('');
    setMessage('');
    if (!regenPassword) {
      setError('Enter your current password to regenerate recovery codes.');
      return;
    }
    if (!/^\d{6}$/.test(regenCode.trim())) {
      setError('Enter a valid 6-digit authenticator code.');
      return;
    }
    setBusy(true);
    try {
      const data = await apiFetch('/api/auth/2fa/recovery-codes/regenerate', {
        method: 'POST',
        body: JSON.stringify({ password: regenPassword, code: regenCode.trim() }),
      });
      setRegenPassword('');
      setRegenCode('');
      setRecoveryCodes(data.recoveryCodes || []);
      setCodesFeedback('');
      clearSecurityNotice?.();
      setMessage(
        'New recovery codes generated. All previous recovery codes are now permanently invalid.'
      );
      await refreshUser?.();
    } catch (err) {
      setError(err.message || 'Unable to regenerate recovery codes.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDisableSubmit(e) {
    e.preventDefault();
    if (busy) return;
    setError('');
    setMessage('');
    if (!disablePassword) {
      setError('Enter your current password to disable 2FA.');
      return;
    }
    if (disableMode === 'totp' && !/^\d{6}$/.test(disableCode.trim())) {
      setError('Enter a valid 6-digit authenticator code.');
      return;
    }
    if (
      disableMode === 'recovery' &&
      (disableRecoveryCode.trim().length < 8 || disableRecoveryCode.trim().length > 32)
    ) {
      setError('Enter a valid recovery code.');
      return;
    }
    setBusy(true);
    try {
      const data = await apiFetch('/api/auth/2fa/disable', {
        method: 'POST',
        body: JSON.stringify({
          password: disablePassword,
          ...(disableMode === 'totp'
            ? { code: disableCode.trim() }
            : { recoveryCode: disableRecoveryCode.trim() }),
        }),
      });
      if (data.accessToken || data.user) {
        applyAuthSession?.(data);
      } else {
        await refreshUser?.();
      }
      clearSecurityNotice?.();
      setDisablePassword('');
      setDisableCode('');
      setDisableRecoveryCode('');
      setRecoveryCodes(null);
      setMessage(
        data.usedRecovery
          ? 'Two-factor authentication has been disabled using your recovery code. Enroll a new authenticator app right away.'
          : 'Two-factor authentication has been disabled.'
      );
    } catch (err) {
      setError(err.message || 'Unable to disable 2FA.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyCodes() {
    if (!recoveryCodes?.length) return;
    const text = recoveryCodes.join('\n');
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCodesFeedback('Recovery codes copied to clipboard.');
      } else {
        setCodesFeedback('Clipboard access unavailable. Use Download instead.');
      }
    } catch {
      setCodesFeedback('Could not copy automatically. Use Download instead.');
    }
  }

  function handleDownloadCodes() {
    if (!recoveryCodes?.length) return;
    const content = [
      'Spice Courtyard — Two-Factor Authentication Recovery Codes',
      `Account: ${user?.email || ''}`,
      `Generated: ${new Date().toISOString()}`,
      '',
      'Each code is SINGLE-USE. Store this file securely and delete it once saved in a password manager.',
      '',
      ...recoveryCodes,
      '',
    ].join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = 'spice-courtyard-2fa-recovery-codes.txt';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    setCodesFeedback('Recovery codes file downloaded.');
  }

  async function handlePasswordChange(e) {
    e.preventDefault();
    if (busy) return;
    setError('');
    setMessage('');
    if (!currentPassword || !newPassword) {
      setError('Enter both your current password and a new password.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    setBusy(true);
    try {
      const data = await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      if (data.accessToken || data.user) {
        applyAuthSession?.(data);
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setMessage('Password updated successfully. Other active sessions were signed out.');
    } catch (err) {
      setError(err.message || 'Unable to change password.');
    } finally {
      setBusy(false);
    }
  }

  const remainingCodesCount =
    typeof user?.remainingRecoveryCodes === 'number' ? user.remainingRecoveryCodes : null;
  const setupExpired = remainingMs !== null && remainingMs <= 0;
  const minsLeft = remainingMs !== null ? Math.floor(remainingMs / 60000) : 0;
  const secsLeft = remainingMs !== null ? Math.floor((remainingMs % 60000) / 1000) : 0;

  return (
    <StaffLayout>
      <div className="mx-auto max-w-2xl space-y-6">
        {user?.mustEnrollTwoFactor && (
          <div
            role="alert"
            className="rounded-2xl border border-amber-400 bg-amber-50 p-5 text-sm text-amber-950"
          >
            <h2 className="font-bold">Two-Factor Authentication Enrollment Required</h2>
            <p className="mt-1 text-amber-900">
              An administrator initiated mandatory two-factor authentication enrollment (or reset
              your previous authenticator). Operational pages are paused until you set up and verify
              an authenticator app below and save your recovery codes. You can still change your
              password or sign out at any time.
            </p>
          </div>
        )}

        {securityNotice?.type === 'RECOVERY_CODE_USED' && (
          <div
            role="alert"
            className="rounded-2xl border border-red-300 bg-red-50 p-5 text-sm text-red-900"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-bold">You signed in with a single-use recovery code</h2>
                <p className="mt-1 text-red-800">
                  That code is permanently consumed.
                  {typeof securityNotice.remainingRecoveryCodes === 'number' &&
                    ` Remaining recovery codes: ${securityNotice.remainingRecoveryCodes}.`}{' '}
                  If you lost your phone, disable 2FA below using another recovery code and enroll a
                  new authenticator app. Otherwise, regenerate a fresh set of recovery codes.
                </p>
              </div>
              <button
                type="button"
                onClick={clearSecurityNotice}
                className="rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold text-stone-900">
                Security &amp; Two-Factor Authentication
              </h1>
              <p className="mt-1 text-sm text-stone-600">
                Status:{' '}
                <span
                  className={`font-semibold ${
                    user?.twoFactorEnabled ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {user?.twoFactorEnabled ? 'Enabled' : 'Disabled'}
                </span>
                {user?.twoFactorEnabled && remainingCodesCount !== null && (
                  <span
                    className={`ml-3 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      remainingCodesCount <= 2
                        ? 'bg-red-100 text-red-800'
                        : 'bg-stone-100 text-stone-700'
                    }`}
                  >
                    {remainingCodesCount} recovery code{remainingCodesCount === 1 ? '' : 's'} left
                  </span>
                )}
              </p>
              {user?.twoFactorEnabled && user?.twoFactorRecoveryCodesGeneratedAt && (
                <p className="mt-1 text-xs text-stone-500">
                  Recovery codes generated: {formatDate(user.twoFactorRecoveryCodesGeneratedAt)}
                </p>
              )}
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              {error}
            </div>
          )}
          {message && (
            <div
              role="status"
              className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
            >
              {message}
            </div>
          )}

          {recoveryCodes && recoveryCodes.length > 0 && (
            <div className="mt-6 rounded-xl border border-amber-300 bg-amber-50 p-5">
              <h2 className="text-sm font-semibold text-amber-900">
                Save Your One-Time Recovery Codes
              </h2>
              <p className="mt-1 text-xs text-amber-800">
                These codes are shown <strong>only once</strong> and are never stored in browser
                storage. Each code works only one time. Store them in a secure password manager.
              </p>
              <div className="mt-4 grid grid-cols-1 gap-2 font-mono text-xs sm:grid-cols-2">
                {recoveryCodes.map((code) => (
                  <div
                    key={code}
                    className="rounded-lg border border-amber-200 bg-white px-3 py-2 text-center text-stone-900 select-all"
                  >
                    {code}
                  </div>
                ))}
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleCopyCodes}
                  className="rounded-lg bg-amber-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-800"
                >
                  Copy Codes
                </button>
                <button
                  type="button"
                  onClick={handleDownloadCodes}
                  className="rounded-lg border border-amber-400 bg-white px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                >
                  Download .txt
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRecoveryCodes(null);
                    setCodesFeedback('');
                  }}
                  className="rounded-lg border border-stone-300 bg-white px-3.5 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                >
                  I Have Saved These Codes
                </button>
              </div>
              {codesFeedback && (
                <p className="mt-2 text-xs font-medium text-amber-900">{codesFeedback}</p>
              )}
            </div>
          )}

          {!user?.twoFactorEnabled && !setupData && (
            <form onSubmit={handleStartSetup} className="mt-6 space-y-4">
              <p className="text-sm text-stone-600">
                Use Google Authenticator, Microsoft Authenticator, Authy, or 1Password to scan a QR
                code and generate 6-digit login codes. Confirm your current password to begin.
              </p>
              <div>
                <label
                  htmlFor="setupPassword"
                  className="mb-1.5 block text-sm font-medium text-stone-700"
                >
                  Current Password
                </label>
                <input
                  id="setupPassword"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={setupPassword}
                  onChange={(e) => setSetupPassword(e.target.value)}
                  placeholder="Enter your current password"
                  className="w-full max-w-sm rounded-xl border border-stone-300 px-3.5 py-2 text-sm outline-none focus:border-amber-600 focus:ring-2 focus:ring-amber-500/30"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-amber-700 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-amber-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {busy ? 'Generating QR…' : 'Begin 2FA Setup'}
              </button>
            </form>
          )}

          {!user?.twoFactorEnabled && setupData && (
            <form onSubmit={handleEnableSubmit} className="mt-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className={setupExpired ? 'font-semibold text-red-700' : 'text-stone-600'}>
                  {setupExpired
                    ? 'Setup session expired — cancel and start a new setup.'
                    : `Setup expires at ${formatExpiryTime(setupData.expiresAt)} (${String(minsLeft).padStart(2, '0')}:${String(secsLeft).padStart(2, '0')} remaining)`}
                </span>
              </div>

              <div className="flex flex-col items-center gap-4 rounded-xl border border-stone-200 bg-stone-50 p-5 sm:flex-row">
                <img
                  src={setupData.qrDataUrl}
                  alt="2FA Authenticator QR Code"
                  className="h-44 w-44 rounded-lg border border-stone-200 bg-white p-2"
                />
                <div className="text-sm text-stone-700">
                  <p className="font-semibold text-stone-900">1. Scan this QR code</p>
                  <p className="mt-1">
                    Open your authenticator app and scan the image. Or enter the setup key manually:
                  </p>
                  <code className="mt-2 block break-all rounded-lg border border-stone-200 bg-white px-3 py-2 font-mono text-xs text-stone-900">
                    {setupData.manualEntryKey}
                  </code>
                </div>
              </div>

              <div>
                <label
                  htmlFor="verify2fa"
                  className="mb-1.5 block text-sm font-medium text-stone-700"
                >
                  2. Enter the 6-digit verification code to enable
                </label>
                <input
                  id="verify2fa"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={verifyCode}
                  onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="123456"
                  className="w-48 rounded-xl border border-stone-300 px-3.5 py-2.5 text-center font-mono text-lg tracking-widest text-stone-900 outline-none focus:border-amber-600 focus:ring-2 focus:ring-amber-500/30"
                />
              </div>

              <div className="flex flex-wrap gap-3">
                <button
                  type="submit"
                  disabled={busy || setupExpired}
                  className="rounded-xl bg-amber-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-amber-800 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {busy ? 'Enabling…' : 'Verify & Enable 2FA'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleCancelSetup}
                  className="rounded-xl border border-stone-300 px-4 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-60"
                >
                  Cancel Setup
                </button>
              </div>
            </form>
          )}

          {user?.twoFactorEnabled && (
            <>
              {remainingCodesCount !== null && remainingCodesCount <= 2 && (
                <div className="mt-5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900">
                  <strong>Low recovery codes:</strong> You have {remainingCodesCount} unused code
                  {remainingCodesCount === 1 ? '' : 's'} remaining. Regenerate a new batch below.
                </div>
              )}

              <form
                onSubmit={handleRegenerateCodes}
                className="mt-6 space-y-4 border-t border-stone-200 pt-6"
              >
                <h2 className="text-sm font-semibold text-stone-900">
                  Regenerate Recovery Codes
                </h2>
                <p className="text-xs text-stone-500">
                  Generates 8 fresh single-use recovery codes and permanently invalidates all
                  previous recovery codes. Requires your current password and a 6-digit
                  authenticator code.
                </p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <input
                    type="password"
                    aria-label="Current password for recovery code regeneration"
                    autoComplete="current-password"
                    required
                    value={regenPassword}
                    onChange={(e) => setRegenPassword(e.target.value)}
                    placeholder="Current password"
                    className="rounded-xl border border-stone-300 px-3.5 py-2 text-sm outline-none focus:border-amber-600"
                  />
                  <input
                    type="text"
                    aria-label="6-digit authenticator code for regeneration"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    maxLength={6}
                    value={regenCode}
                    onChange={(e) => setRegenCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="6-digit authenticator code"
                    className="rounded-xl border border-stone-300 px-3.5 py-2 font-mono text-sm tracking-widest outline-none focus:border-amber-600"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl border border-amber-400 bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-900 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {busy ? 'Regenerating…' : 'Regenerate Recovery Codes'}
                </button>
              </form>

              <form
                onSubmit={handleDisableSubmit}
                className="mt-6 space-y-4 border-t border-stone-200 pt-6"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-stone-900">Disable Two-Factor Auth</h2>
                  <button
                    type="button"
                    onClick={() => {
                      setDisableMode((m) => (m === 'totp' ? 'recovery' : 'totp'));
                      setDisableCode('');
                      setDisableRecoveryCode('');
                      setError('');
                    }}
                    className="text-xs font-medium text-amber-700 hover:underline"
                  >
                    {disableMode === 'totp'
                      ? 'Lost your phone? Use a recovery code'
                      : 'Use 6-digit authenticator code instead'}
                  </button>
                </div>
                <p className="text-xs text-stone-500">
                  Requires your current password and either a valid 6-digit authenticator code or a
                  single-use recovery code. Other active sessions will be signed out.
                </p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <input
                    type="password"
                    aria-label="Current password to disable 2FA"
                    autoComplete="current-password"
                    required
                    value={disablePassword}
                    onChange={(e) => setDisablePassword(e.target.value)}
                    placeholder="Current password"
                    className="rounded-xl border border-stone-300 px-3.5 py-2 text-sm outline-none focus:border-amber-600"
                  />
                  {disableMode === 'totp' ? (
                    <input
                      type="text"
                      aria-label="6-digit authenticator code to disable 2FA"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      required
                      maxLength={6}
                      value={disableCode}
                      onChange={(e) => setDisableCode(e.target.value.replace(/\D/g, ''))}
                      placeholder="6-digit code"
                      className="rounded-xl border border-stone-300 px-3.5 py-2 font-mono text-sm tracking-widest outline-none focus:border-amber-600"
                    />
                  ) : (
                    <input
                      type="text"
                      aria-label="Single-use recovery code to disable 2FA"
                      autoComplete="off"
                      required
                      maxLength={32}
                      value={disableRecoveryCode}
                      onChange={(e) => setDisableRecoveryCode(e.target.value)}
                      placeholder="XXXXX-XXXXX-XXXXX-XXXXX"
                      className="rounded-xl border border-stone-300 px-3.5 py-2 font-mono text-xs tracking-wider uppercase outline-none focus:border-amber-600"
                    />
                  )}
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl border border-red-300 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {busy ? 'Disabling…' : 'Disable 2FA'}
                </button>
              </form>
            </>
          )}
        </section>

        <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm sm:p-8">
          <h2 className="text-lg font-bold text-stone-900">Change Password</h2>
          <p className="mt-1 text-xs text-stone-500">
            Minimum 12 characters with uppercase, lowercase, number, and special character. Keeps
            your 2FA settings intact and signs out other active sessions.
          </p>
          <form onSubmit={handlePasswordChange} className="mt-4 grid gap-4 sm:grid-cols-3">
            <input
              type="password"
              aria-label="Current password"
              autoComplete="current-password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Current password"
              className="rounded-xl border border-stone-300 px-3.5 py-2 text-sm outline-none focus:border-amber-600"
            />
            <input
              type="password"
              aria-label="New password"
              autoComplete="new-password"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password"
              className="rounded-xl border border-stone-300 px-3.5 py-2 text-sm outline-none focus:border-amber-600"
            />
            <input
              type="password"
              aria-label="Confirm new password"
              autoComplete="new-password"
              required
              value={confirmNewPassword}
              onChange={(e) => setConfirmNewPassword(e.target.value)}
              placeholder="Confirm new password"
              className="rounded-xl border border-stone-300 px-3.5 py-2 text-sm outline-none focus:border-amber-600"
            />
            <div className="sm:col-span-3">
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-stone-800 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-900 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {busy ? 'Updating…' : 'Update Password'}
              </button>
            </div>
          </form>
        </section>
      </div>
    </StaffLayout>
  );
}
