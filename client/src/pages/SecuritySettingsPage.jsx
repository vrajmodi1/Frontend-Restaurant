import { useState } from 'react';
import StaffLayout from '../components/StaffLayout.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { apiFetch } from '../utils/api.js';

export default function SecuritySettingsPage() {
  const { user, refreshUser } = useAuth();

  const [setupData, setSetupData] = useState(null);
  const [verifyCode, setVerifyCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState(null);

  const [disablePassword, setDisablePassword] = useState('');
  const [disableCode, setDisableCode] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function handleStartSetup() {
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const data = await apiFetch('/api/auth/2fa/setup', { method: 'POST' });
      setSetupData(data);
      setRecoveryCodes(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleEnableSubmit(e) {
    e.preventDefault();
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
      setRecoveryCodes(data.recoveryCodes);
      setSetupData(null);
      setVerifyCode('');
      setMessage('Two-factor authentication is now enabled. Save your recovery codes safely!');
      await refreshUser();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDisableSubmit(e) {
    e.preventDefault();
    setError('');
    setMessage('');
    setBusy(true);
    try {
      await apiFetch('/api/auth/2fa/disable', {
        method: 'POST',
        body: JSON.stringify({ password: disablePassword, code: disableCode.trim() }),
      });
      setDisablePassword('');
      setDisableCode('');
      setRecoveryCodes(null);
      setMessage('Two-factor authentication has been disabled.');
      await refreshUser();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <StaffLayout>
      <div className="mx-auto max-w-2xl space-y-6">
        <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm sm:p-8">
          <h1 className="text-xl font-bold text-stone-900">Security &amp; Two-Factor Authentication</h1>
          <p className="mt-1 text-sm text-stone-600">
            Status:{' '}
            <span
              className={`font-semibold ${
                user?.twoFactorEnabled ? 'text-emerald-700' : 'text-amber-700'
              }`}
            >
              {user?.twoFactorEnabled ? 'Enabled' : 'Disabled'}
            </span>
          </p>

          {error && (
            <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              {error}
            </div>
          )}
          {message && (
            <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              {message}
            </div>
          )}

          {recoveryCodes && (
            <div className="mt-6 rounded-xl border border-amber-300 bg-amber-50 p-5">
              <h2 className="text-sm font-semibold text-amber-900">
                Save Your One-Time Recovery Codes
              </h2>
              <p className="mt-1 text-xs text-amber-800">
                These codes are shown only once. Store them in a secure password manager in case you
                lose access to your authenticator app.
              </p>
              <div className="mt-4 grid grid-cols-2 gap-2 font-mono text-sm">
                {recoveryCodes.map((code) => (
                  <div
                    key={code}
                    className="rounded-lg border border-amber-200 bg-white px-3 py-2 text-center text-stone-900"
                  >
                    {code}
                  </div>
                ))}
              </div>
            </div>
          )}

          {!user?.twoFactorEnabled && !setupData && (
            <div className="mt-6">
              <p className="text-sm text-stone-600">
                Use Google Authenticator, Microsoft Authenticator, Authy, or 1Password to scan a QR
                code and generate 6-digit login codes.
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={handleStartSetup}
                className="mt-4 rounded-xl bg-amber-700 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-amber-800 disabled:opacity-60"
              >
                {busy ? 'Generating QR…' : 'Begin 2FA Setup'}
              </button>
            </div>
          )}

          {!user?.twoFactorEnabled && setupData && (
            <form onSubmit={handleEnableSubmit} className="mt-6 space-y-5">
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
                  <code className="mt-2 block break-all rounded-lg bg-white px-3 py-2 font-mono text-xs text-stone-900 border border-stone-200">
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
                  maxLength={6}
                  value={verifyCode}
                  onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="123456"
                  className="w-48 rounded-xl border border-stone-300 px-3.5 py-2.5 text-center font-mono text-lg tracking-widest text-stone-900 outline-none focus:border-amber-600 focus:ring-2 focus:ring-amber-500/30"
                />
              </div>

              <div className="flex gap-3">
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-amber-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-amber-800 disabled:opacity-60"
                >
                  {busy ? 'Enabling…' : 'Verify & Enable 2FA'}
                </button>
                <button
                  type="button"
                  onClick={() => setSetupData(null)}
                  className="rounded-xl border border-stone-300 px-4 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-100"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {user?.twoFactorEnabled && (
            <form
              onSubmit={handleDisableSubmit}
              className="mt-6 space-y-4 border-t border-stone-200 pt-6"
            >
              <h2 className="text-sm font-semibold text-stone-900">Disable Two-Factor Auth</h2>
              <p className="text-xs text-stone-500">
                Requires your current password and a valid 6-digit authenticator code.
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <input
                  type="password"
                  aria-label="Current password"
                  required
                  value={disablePassword}
                  onChange={(e) => setDisablePassword(e.target.value)}
                  placeholder="Current password"
                  className="rounded-xl border border-stone-300 px-3.5 py-2 text-sm outline-none focus:border-amber-600"
                />
                <input
                  type="text"
                  aria-label="6-digit authenticator code"
                  inputMode="numeric"
                  required
                  maxLength={6}
                  value={disableCode}
                  onChange={(e) => setDisableCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="6-digit code"
                  className="rounded-xl border border-stone-300 px-3.5 py-2 font-mono text-sm tracking-widest outline-none focus:border-amber-600"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl border border-red-300 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-100 disabled:opacity-60"
              >
                {busy ? 'Disabling…' : 'Disable 2FA'}
              </button>
            </form>
          )}
        </section>
      </div>
    </StaffLayout>
  );
}

