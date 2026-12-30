import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { isDevMockMode } from '../dev/mockConfig.js';
import { devMockLoginAsRole, devMockLogout } from '../dev/mockApi.js';
import {
  apiFetch,
  bumpAuthEpoch,
  clearAuthTokens,
  ensureCsrfToken,
  getAuthEpoch,
  notifyAuthLogout,
  performSilentRefresh,
  setAccessToken,
  setCsrfToken,
  setUnauthorizedHandler,
  subscribeAuthLogout,
} from '../utils/api.js';
import { disconnectAllStaffSockets } from '../utils/socket.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  // Strictly in-memory notice (never persisted to storage or URL)
  const [securityNotice, setSecurityNotice] = useState(null);
  const logoutInFlightRef = useRef(false);
  const loggedOutRef = useRef(false);

  const clearSession = useCallback(() => {
    clearAuthTokens?.();
    disconnectAllStaffSockets?.();
    setAccessToken(null);
    setCsrfToken(null);
    setSecurityNotice(null);
    setUser(null);
  }, []);

  const clearSecurityNotice = useCallback(() => {
    setSecurityNotice(null);
  }, []);

  const applyAuthSession = useCallback((data) => {
    if (!data) return;
    if (data.accessToken) setAccessToken(data.accessToken);
    if (data.csrfToken) setCsrfToken(data.csrfToken);
    if (data.user) setUser(data.user);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(clearSession);
    const unsubscribeLogout = subscribeAuthLogout(() => {
      loggedOutRef.current = true;
      clearSession();
    });
    let mounted = true;

    async function bootstrap() {
      const refreshed = await performSilentRefresh();
      if (mounted && !loggedOutRef.current) {
        setUser(refreshed?.user || null);
        setLoading(false);
      } else if (mounted) {
        setLoading(false);
      }
    }
    bootstrap();

    // Prevent browser Back (bfcache) from restoring a stale authenticated view after Sign Out.
    function handlePageShow(evt) {
      if (evt?.persisted && loggedOutRef.current) {
        clearSession();
        setLoading(false);
      }
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('pageshow', handlePageShow);
    }

    return () => {
      mounted = false;
      unsubscribeLogout();
      setUnauthorizedHandler(null);
      if (typeof window !== 'undefined') {
        window.removeEventListener('pageshow', handlePageShow);
      }
    };
  }, [clearSession]);

  const login = useCallback(async ({ identifier, password }) => {
    await ensureCsrfToken();
    const data = await apiFetch(
      '/api/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({ identifier, password }),
      },
      { retryOnExpire: false }
    );

    if (data.requires2FA) {
      return { requires2FA: true, challengeToken: data.challengeToken, previewUser: data.user };
    }

    loggedOutRef.current = false;
    setSecurityNotice(null);
    setAccessToken(data.accessToken);
    if (data.csrfToken) setCsrfToken(data.csrfToken);
    setUser(data.user);
    return {
      requires2FA: false,
      requires2FASetup: Boolean(data.requires2FASetup),
      mustEnrollTwoFactor: Boolean(data.mustEnrollTwoFactor || data.user?.mustEnrollTwoFactor),
      user: data.user,
    };
  }, []);

  const verifyTwoFactorLogin = useCallback(async ({ challengeToken, code, recoveryCode }) => {
    const data = await apiFetch(
      '/api/auth/2fa/verify-login',
      {
        method: 'POST',
        body: JSON.stringify({
          challengeToken,
          ...(code ? { code } : {}),
          ...(recoveryCode ? { recoveryCode } : {}),
        }),
      },
      { retryOnExpire: false }
    );

    loggedOutRef.current = false;
    setAccessToken(data.accessToken);
    if (data.csrfToken) setCsrfToken(data.csrfToken);
    setUser(data.user);
    if (data.usedRecovery) {
      setSecurityNotice({
        type: 'RECOVERY_CODE_USED',
        remainingRecoveryCodes:
          typeof data.remainingRecoveryCodes === 'number'
            ? data.remainingRecoveryCodes
            : data.user?.remainingRecoveryCodes ?? null,
      });
    } else {
      setSecurityNotice(null);
    }
    return data;
  }, []);

  const logout = useCallback(async () => {
    if (logoutInFlightRef.current) return;
    logoutInFlightRef.current = true;
    loggedOutRef.current = true;
    setIsLoggingOut(true);

    // Immediately stop in-flight refreshes and live staff sockets so nothing re-authenticates.
    bumpAuthEpoch?.();
    disconnectAllStaffSockets?.();
    setAccessToken(null);

    try {
      await ensureCsrfToken();
      await apiFetch(
        '/api/auth/logout',
        { method: 'POST' },
        { retryOnExpire: false, retryOnCsrf: true }
      );
    } catch {
      // Always finish local cleanup even on expired cookies, CSRF failure, or network errors.
    } finally {
      clearSession();
      notifyAuthLogout();
      logoutInFlightRef.current = false;
      setIsLoggingOut(false);
    }
  }, [clearSession]);

  const refreshUser = useCallback(async () => {
    const epoch = getAuthEpoch?.();
    const data = await apiFetch('/api/auth/me');
    if (epoch === getAuthEpoch?.()) {
      setUser(data.user);
    }
    return data.user;
  }, []);

  const switchMockRole = useCallback((role) => {
    if (!(import.meta.env.DEV && isDevMockMode())) return null;
    bumpAuthEpoch?.();
    disconnectAllStaffSockets?.();
    const session = devMockLoginAsRole(role);
    loggedOutRef.current = false;
    setSecurityNotice(null);
    if (session?.accessToken) setAccessToken(session.accessToken);
    if (session?.csrfToken) setCsrfToken(session.csrfToken);
    setUser(session?.user || null);
    return session?.user || null;
  }, []);

  const loginMockRole = useCallback((role) => {
    return switchMockRole(role);
  }, [switchMockRole]);

  const logoutWithDevGuard = useCallback(async () => {
    if (import.meta.env.DEV && isDevMockMode()) {
      devMockLogout();
      clearSession();
      notifyAuthLogout();
      return;
    }
    await logout();
  }, [clearSession, logout]);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isLoggingOut,
        isAuthenticated: Boolean(user),
        isDevMock: import.meta.env.DEV && isDevMockMode(),
        securityNotice,
        clearSecurityNotice,
        applyAuthSession,
        login,
        verifyTwoFactorLogin,
        logout: logoutWithDevGuard,
        refreshUser,
        switchMockRole,
        loginMockRole,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider.');
  }
  return ctx;
}

