import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import AmbientBackdrop from '../components/customer/AmbientBackdrop.jsx';
import BrandLogo from '../components/customer/BrandLogo.jsx';
import LoginSlideshow from '../components/customer/LoginSlideshow.jsx';
import { DEV_MOCK_ROLES, isDevMockMode } from '../dev/mockConfig.js';
import { useAuth } from '../context/AuthContext.jsx';

export default function LoginPage() {
  const { user, isAuthenticated, loading, isDevMock, securityNotice, login, verifyTwoFactorLogin, loginMockRole } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const requestedFrom = location.state?.from?.pathname;
  const safePostLoginPath =
    typeof requestedFrom === 'string' &&
    requestedFrom.startsWith('/staff') &&
    !requestedFrom.startsWith('//')
      ? requestedFrom
      : '/staff';

  // Credentials step state
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // 2FA challenge step state
  const [challengeToken, setChallengeToken] = useState(null);
  const [challengeUser, setChallengeUser] = useState(null);
  const [useRecovery, setUseRecovery] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');

  // Feedback state
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});

  if (!loading && isAuthenticated) {
    const dest =
      user?.mustEnrollTwoFactor || securityNotice?.type === 'RECOVERY_CODE_USED'
        ? '/staff/security'
        : safePostLoginPath;
    return <Navigate to={dest} replace />;
  }

  async function handleLoginSubmit(e) {
    e.preventDefault();
    if (submitting) return;
    setError('');
    const nextErrors = {};

    if (!identifier.trim() || identifier.trim().length < 3) {
      nextErrors.identifier = 'Enter your staff email address or phone number.';
    }
    if (!password) {
      nextErrors.password = 'Enter your password.';
    }
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    try {
      const result = await login({ identifier: identifier.trim(), password });
      if (result.requires2FA) {
        setChallengeToken(result.challengeToken);
        setChallengeUser(result.previewUser);
        setPassword('');
      } else if (result.mustEnrollTwoFactor || result.requires2FASetup) {
        navigate('/staff/security', { replace: true });
      } else {
        navigate(safePostLoginPath, { replace: true });
      }
    } catch (err) {
      setError(err.message || 'Unable to sign in. Please verify your credentials.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleTwoFactorSubmit(e) {
    e.preventDefault();
    if (submitting) return;
    setError('');
    setFieldErrors({});

    if (useRecovery) {
      const trimmed = recoveryCode.trim();
      if (!trimmed || trimmed.length < 8 || trimmed.length > 32) {
        setFieldErrors({ recoveryCode: 'Enter a valid recovery code.' });
        return;
      }
    } else if (!/^\d{6}$/.test(otpCode.trim())) {
      setFieldErrors({ otpCode: 'Enter the 6-digit code from your authenticator app.' });
      return;
    }

    setSubmitting(true);
    try {
      const data = await verifyTwoFactorLogin({
        challengeToken,
        code: useRecovery ? undefined : otpCode.trim(),
        recoveryCode: useRecovery ? recoveryCode.trim() : undefined,
      });
      setOtpCode('');
      setRecoveryCode('');
      if (data?.usedRecovery || data?.user?.mustEnrollTwoFactor) {
        navigate('/staff/security', { replace: true });
      } else {
        navigate(safePostLoginPath, { replace: true });
      }
    } catch (err) {
      if (err?.code === 'CHALLENGE_EXPIRED' || err?.code === 'CHALLENGE_INVALIDATED') {
        setChallengeToken(null);
        setChallengeUser(null);
        setOtpCode('');
        setRecoveryCode('');
        setUseRecovery(false);
        setError(
          err.message ||
            'Your two-factor verification session expired or was invalidated. Please sign in again.'
        );
      } else {
        setError(err.message || 'Invalid verification code.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  function resetToLogin() {
    setChallengeToken(null);
    setChallengeUser(null);
    setOtpCode('');
    setRecoveryCode('');
    setUseRecovery(false);
    setError('');
    setFieldErrors({});
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#090908] text-[#F5EFE6] md:flex-row">
      <LoginSlideshow />

      <main
        id="main-content"
        className="relative flex flex-1 flex-col items-center justify-center overflow-hidden bg-[#090908] px-4 py-8 sm:px-8 md:w-[45%] md:px-6 lg:px-12"
      >
        <AmbientBackdrop position="absolute" />
        {/* Subtle ambient champagne glow behind card */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top,_rgba(212,175,99,0.08),_transparent_58%)]"
        />

        <div className="relative z-10 w-full max-w-md">
          <div className="mb-6 text-center">
            <p className="text-[11px] font-semibold tracking-[0.28em] text-[#D8BD86] uppercase">
              Staff &amp; Operations Portal
            </p>
            <h1 className="mt-3 flex justify-center">
              <BrandLogo alt="Spice Courtyard" className="mx-auto h-10 w-auto sm:h-11 lg:h-12" />
            </h1>
            <p className="mt-2 text-sm text-[#D6CEC2]">
              {challengeToken ? 'Two-Factor Verification' : 'Staff Sign In'}
            </p>
          </div>

          <div className="rounded-2xl border border-[#9F783C]/35 bg-[#141210]/95 p-6 shadow-2xl backdrop-blur-sm sm:p-8">
            {error && (
              <div
                role="alert"
                className="mb-5 rounded-xl border border-red-500/40 bg-red-950/60 px-4 py-3 text-sm text-red-200"
              >
                {error}
              </div>
            )}

            {!challengeToken ? (
              <form onSubmit={handleLoginSubmit} noValidate className="space-y-5">
                <div>
                  <label
                    htmlFor="identifier"
                    className="mb-1.5 block text-sm font-medium text-[#E8D5B5]"
                  >
                    Email or Phone Number
                  </label>
                  <input
                    id="identifier"
                    type="text"
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="name@spicecourtyard.in or 9845001001"
                    className={`w-full rounded-xl border bg-[#0C0B0A] px-3.5 py-2.5 text-sm text-[#F5EFE6] transition outline-none placeholder:text-[#8E8271] focus:ring-2 focus:ring-[#D4AF63]/30 ${
                      fieldErrors.identifier
                        ? 'border-red-400 focus:border-red-400'
                        : 'border-[#9F783C]/40 focus:border-[#D4AF63]'
                    }`}
                  />
                  {fieldErrors.identifier && (
                    <p className="mt-1.5 text-xs text-red-300">{fieldErrors.identifier}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="password"
                    className="mb-1.5 block text-sm font-medium text-[#E8D5B5]"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className={`w-full rounded-xl border bg-[#0C0B0A] px-3.5 py-2.5 pr-16 text-sm text-[#F5EFE6] transition outline-none placeholder:text-[#8E8271] focus:ring-2 focus:ring-[#D4AF63]/30 ${
                        fieldErrors.password
                          ? 'border-red-400 focus:border-red-400'
                          : 'border-[#9F783C]/40 focus:border-[#D4AF63]'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute inset-y-0 right-0 flex items-center px-3.5 text-xs font-semibold text-[#D4AF63] transition hover:text-[#F0D492] focus-visible:ring-2 focus-visible:ring-[#D4AF63] focus-visible:outline-none"
                    >
                      {showPassword ? 'Hide' : 'Show'}
                    </button>
                  </div>
                  {fieldErrors.password && (
                    <p className="mt-1.5 text-xs text-red-300">{fieldErrors.password}</p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="sc-btn-primary min-h-11 w-full px-4 py-2.5"
                >
                  {submitting ? 'Signing in…' : 'Sign In'}
                </button>

                {import.meta.env.DEV && isDevMock && isDevMockMode() && (
                  <div className="mt-4 rounded-xl border border-amber-500/40 bg-amber-950/30 p-3.5">
                    <p className="text-[11px] font-semibold tracking-wider text-[#D8BD86] uppercase">
                      Local Dev Mock Mode
                    </p>
                    <p className="mt-1 text-xs text-[#D6CEC2]">
                      Enter the Staff Portal immediately with isolated local mock data (zero live API calls):
                    </p>
                    <div className="mt-2.5 grid grid-cols-2 gap-2">
                      {DEV_MOCK_ROLES.map((role) => (
                        <button
                          key={role}
                          type="button"
                          onClick={() => {
                            loginMockRole(role);
                            navigate(safePostLoginPath, { replace: true });
                          }}
                          className="rounded-lg border border-[#9F783C]/50 bg-[#1C1813] px-3 py-1.5 text-xs font-semibold text-[#F0D492] transition hover:border-[#D4AF63] hover:bg-[#2A231A]"
                        >
                          Enter as {role}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </form>
            ) : (
              <form onSubmit={handleTwoFactorSubmit} noValidate className="space-y-5">
                <div className="rounded-xl border border-[#9F783C]/35 bg-[#1C1813] px-4 py-3 text-sm text-[#E8D5B5]">
                  Welcome back{challengeUser?.name ? `, ${challengeUser.name}` : ''}. Enter your{' '}
                  {useRecovery ? 'single-use recovery code' : '6-digit authenticator code'} to
                  finish signing in.
                  {useRecovery && (
                    <span className="mt-1 block text-xs text-[#CFC6B8]">
                      Each recovery code works only once and will be permanently invalidated after
                      sign-in.
                    </span>
                  )}
                </div>

                {!useRecovery ? (
                  <div>
                    <label
                      htmlFor="otpCode"
                      className="mb-1.5 block text-sm font-medium text-[#E8D5B5]"
                    >
                      6-Digit Authenticator Code
                    </label>
                    <input
                      id="otpCode"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                      placeholder="123456"
                      className="w-full rounded-xl border border-[#9F783C]/40 bg-[#0C0B0A] px-3.5 py-2.5 text-center font-mono text-lg tracking-widest text-[#F5EFE6] outline-none placeholder:text-[#8E8271] focus:border-[#D4AF63] focus:ring-2 focus:ring-[#D4AF63]/30"
                    />
                    {fieldErrors.otpCode && (
                      <p className="mt-1.5 text-xs text-red-300">{fieldErrors.otpCode}</p>
                    )}
                  </div>
                ) : (
                  <div>
                    <label
                      htmlFor="recoveryCode"
                      className="mb-1.5 block text-sm font-medium text-[#E8D5B5]"
                    >
                      Recovery Code
                    </label>
                    <input
                      id="recoveryCode"
                      type="text"
                      autoComplete="off"
                      maxLength={32}
                      value={recoveryCode}
                      onChange={(e) => setRecoveryCode(e.target.value)}
                      placeholder="XXXXX-XXXXX-XXXXX-XXXXX"
                      className="w-full rounded-xl border border-[#9F783C]/40 bg-[#0C0B0A] px-3.5 py-2.5 text-center font-mono text-sm tracking-wider text-[#F5EFE6] uppercase outline-none placeholder:text-[#8E8271] focus:border-[#D4AF63] focus:ring-2 focus:ring-[#D4AF63]/30"
                    />
                    {fieldErrors.recoveryCode && (
                      <p className="mt-1.5 text-xs text-red-300">{fieldErrors.recoveryCode}</p>
                    )}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="sc-btn-primary min-h-11 w-full px-4 py-2.5"
                >
                  {submitting ? 'Verifying…' : 'Verify & Continue'}
                </button>

                <div className="flex items-center justify-between text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setUseRecovery((prev) => !prev);
                      setError('');
                      setFieldErrors({});
                    }}
                    className="font-medium text-[#D4AF63] hover:text-[#F0D492]"
                  >
                    {useRecovery ? 'Use authenticator app instead' : 'Use a recovery code'}
                  </button>
                  <button
                    type="button"
                    onClick={resetToLogin}
                    className="text-[#C5B9A5] hover:text-[#F5EFE6]"
                  >
                    Back to sign in
                  </button>
                </div>
              </form>
            )}
          </div>

          <p className="mt-6 text-center text-xs text-[#C5B9A5]">
            Authorised restaurant staff only ·{' '}
            <Link to="/" className="font-medium text-[#D4AF63] underline-offset-4 hover:underline">
              Return to public home
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
