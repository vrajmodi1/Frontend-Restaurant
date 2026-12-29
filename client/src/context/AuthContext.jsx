import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  apiFetch,
  ensureCsrfToken,
  performSilentRefresh,
  setAccessToken,
  setCsrfToken,
  setUnauthorizedHandler,
} from '../utils/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const clearSession = useCallback(() => {
    setAccessToken(null);
    setUser(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(clearSession);
    let mounted = true;

    async function bootstrap() {
      const refreshed = await performSilentRefresh();
      if (mounted) {
        setUser(refreshed?.user || null);
        setLoading(false);
      }
    }
    bootstrap();

    return () => {
      mounted = false;
      setUnauthorizedHandler(null);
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

    setAccessToken(data.accessToken);
    if (data.csrfToken) setCsrfToken(data.csrfToken);
    setUser(data.user);
    return { requires2FA: false, requires2FASetup: Boolean(data.requires2FASetup), user: data.user };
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

    setAccessToken(data.accessToken);
    if (data.csrfToken) setCsrfToken(data.csrfToken);
    setUser(data.user);
    return data;
  }, []);

  const logout = useCallback(async () => {
    try {
      await ensureCsrfToken();
      await apiFetch('/api/auth/logout', { method: 'POST' }, { retryOnExpire: false });
    } catch {
      // Clear local session even if cookie is already expired
    } finally {
      clearSession();
    }
  }, [clearSession]);

  const refreshUser = useCallback(async () => {
    const data = await apiFetch('/api/auth/me');
    setUser(data.user);
    return data.user;
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isAuthenticated: Boolean(user),
        login,
        verifyTwoFactorLogin,
        logout,
        refreshUser,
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

