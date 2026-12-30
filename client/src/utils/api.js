import { apiUrl } from './config.js';
import { isDevMockMode } from '../dev/mockConfig.js';
import {
  devMockBootstrap,
  handleMockApiFetch,
  handleMockDownloadBlob,
  handleMockGuestFetch,
} from '../dev/mockApi.js';

// Access token lives strictly in memory (never localStorage/sessionStorage) to mitigate XSS.
let accessToken = null;
let csrfToken = null;
let onUnauthorizedCallback = null;
let refreshInFlight = null;
let authEpoch = 0;
const authChannel =
  typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('sc_auth_events') : null;

export function bumpAuthEpoch() {
  authEpoch += 1;
  return authEpoch;
}

export function getAuthEpoch() {
  return authEpoch;
}

export function clearAuthTokens() {
  authEpoch += 1;
  accessToken = null;
  csrfToken = null;
}

export function notifyAuthLogout() {
  if (authChannel) {
    try {
      authChannel.postMessage({ type: 'LOGOUT' });
    } catch {
      // ignore closed channel
    }
  }
}

export function subscribeAuthLogout(fn) {
  if (!authChannel) return () => {};
  const handler = (evt) => {
    if (evt?.data?.type === 'LOGOUT') fn();
  };
  authChannel.addEventListener('message', handler);
  return () => authChannel.removeEventListener('message', handler);
}

export function setAccessToken(token) {
  accessToken = token || null;
}

export function getAccessToken() {
  return accessToken;
}

export function setCsrfToken(token) {
  csrfToken = token || null;
}

export function setUnauthorizedHandler(fn) {
  onUnauthorizedCallback = fn;
}

export function readCsrfCookie() {
  const match = document.cookie.match(/(?:^|;\s*)csrf_token=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

// Server interactive transaction ceiling = maxWait (8s) + timeout (15s) = 23s.
// Client timeout MUST exceed that ceiling so it does not falsely report failure
// while the server transaction is still committing.
export const DEFAULT_REQUEST_TIMEOUT_MS = 35000;
const CSRF_TIMEOUT_MS = 15000;
const DOWNLOAD_TIMEOUT_MS = 40000;

async function fetchWithTimeout(url, options = {}, timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const externalSignal = options.signal;
  let onExternalAbort = null;
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      onExternalAbort = () => controller.abort();
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (err) {
    if (err?.name === 'AbortError') {
      const timeoutErr = new Error(
        'The request timed out before the server responded. Please check the current status before retrying.'
      );
      timeoutErr.code = 'REQUEST_TIMEOUT';
      timeoutErr.status = 408;
      timeoutErr.isTimeout = true;
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (externalSignal && onExternalAbort) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export async function ensureCsrfToken({ forceRefresh = false } = {}) {
  if (import.meta.env.DEV && isDevMockMode()) {
    csrfToken = 'dev-mock-csrf-token';
    return csrfToken;
  }

  if (!forceRefresh) {
    const existing = readCsrfCookie();
    if (existing) {
      csrfToken = existing;
      return existing;
    }
  }
  csrfToken = null;
  const res = await fetchWithTimeout(
    apiUrl('/api/auth/csrf'),
    { credentials: 'include' },
    CSRF_TIMEOUT_MS
  );
  if (!res.ok) {
    return null;
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (data?.csrfToken) {
    csrfToken = data.csrfToken;
  }
  return csrfToken;
}

const TRANSIENT_STATUSES = new Set([409, 502, 503, 504]);

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runRefreshAttempt(attempt = 0, csrfRetried = false, expectedEpoch = authEpoch) {
  if (expectedEpoch !== authEpoch) return null;
  try {
    const token = await ensureCsrfToken({ forceRefresh: csrfRetried });
    if (expectedEpoch !== authEpoch) return null;
    if (csrfRetried && !token) {
      return null;
    }
    const res = await fetchWithTimeout(
      apiUrl('/api/auth/refresh'),
      {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'X-CSRF-Token': token } : {}),
        },
      },
      CSRF_TIMEOUT_MS
    );
    if (expectedEpoch !== authEpoch) return null;

    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }

    if (expectedEpoch !== authEpoch) return null;

    if (!res.ok) {
      const code = data?.error?.code || '';
      if (res.status === 403 && code === 'CSRF_INVALID') {
        if (!csrfRetried) {
          setCsrfToken(null);
          return runRefreshAttempt(attempt, true, expectedEpoch);
        }
        return null;
      }
      const isRetryableRace = res.status === 409 && code === 'REFRESH_IN_PROGRESS';
      const isTransientGateway = res.status === 502 || res.status === 503 || res.status === 504;
      if ((isRetryableRace || isTransientGateway) && attempt < 2) {
        await delay(isRetryableRace ? 350 * (attempt + 1) : 800 * (attempt + 1));
        return runRefreshAttempt(attempt + 1, csrfRetried, expectedEpoch);
      }
      if (!TRANSIENT_STATUSES.has(res.status)) {
        setAccessToken(null);
      }
      return null;
    }

    setAccessToken(data.accessToken);
    if (data.csrfToken) setCsrfToken(data.csrfToken);
    return data;
  } catch {
    if (expectedEpoch !== authEpoch) return null;
    if (attempt < 1) {
      await delay(600);
      return runRefreshAttempt(attempt + 1, csrfRetried, expectedEpoch);
    }
    return null;
  }
}

async function performSilentRefresh() {
  if (import.meta.env.DEV && isDevMockMode()) {
    const session = devMockBootstrap();
    if (session?.accessToken) {
      setAccessToken(session.accessToken);
      setCsrfToken(session.csrfToken);
    } else {
      setAccessToken(null);
      setCsrfToken(null);
    }
    return session;
  }

  if (refreshInFlight) return refreshInFlight;

  const myEpoch = authEpoch;
  const exec = () => runRefreshAttempt(0, false, myEpoch);
  const promise =
    typeof navigator !== 'undefined' && navigator.locks?.request
      ? navigator.locks.request('sc_auth_refresh', exec)
      : exec();

  refreshInFlight = promise.finally(() => {
    refreshInFlight = null;
  });

  return refreshInFlight;
}

export { performSilentRefresh };

export async function apiFetch(url, options = {}, { retryOnExpire = true, retryOnCsrf = true } = {}) {
  if (import.meta.env.DEV && isDevMockMode()) {
    return handleMockApiFetch(url, options);
  }

  const method = (options.method || 'GET').toUpperCase();
  const isMutating = !['GET', 'HEAD', 'OPTIONS'].includes(method);
  const headers = {
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {}),
  };

  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  if (isMutating) {
    const token = readCsrfCookie() || csrfToken;
    if (token) headers['X-CSRF-Token'] = token;
  }

  const res = await fetchWithTimeout(
    apiUrl(url),
    {
      ...options,
      method,
      credentials: 'include',
      headers,
    },
    options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS
  );

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (
    res.status === 403 &&
    retryOnCsrf &&
    data?.error?.code === 'CSRF_INVALID' &&
    !url.startsWith('/api/auth/refresh')
  ) {
    const freshToken = await ensureCsrfToken({ forceRefresh: true });
    if (freshToken) {
      return apiFetch(url, options, { retryOnExpire, retryOnCsrf: false });
    }
  }

  if (
    res.status === 401 &&
    retryOnExpire &&
    data?.error?.code === 'TOKEN_EXPIRED' &&
    !url.startsWith('/api/auth/login') &&
    !url.startsWith('/api/auth/refresh')
  ) {
    const refreshed = await performSilentRefresh();
    if (refreshed?.accessToken) {
      return apiFetch(url, options, { retryOnExpire: false, retryOnCsrf });
    }
    if (onUnauthorizedCallback) onUnauthorizedCallback();
  }

  // Immediately end local staff session on permanent server revocation/deactivation/idle expiry
  if (
    (res.status === 401 || res.status === 403) &&
    ['ACCOUNT_INACTIVE', 'SESSION_REVOKED', 'SESSION_IDLE_EXPIRED'].includes(data?.error?.code) &&
    !url.startsWith('/api/auth/login')
  ) {
    if (onUnauthorizedCallback) onUnauthorizedCallback();
  }

  if (!res.ok) {
    const error = new Error(data?.error?.message || 'Request failed. Please try again.');
    error.status = res.status;
    error.code = data?.error?.code || 'REQUEST_FAILED';
    error.details = data?.error?.details;
    throw error;
  }

  return data;
}

export async function guestFetch(url, options = {}, { retryOnCsrf = true } = {}) {
  if (import.meta.env.DEV && isDevMockMode()) {
    return handleMockGuestFetch(url, options);
  }

  const method = (options.method || 'GET').toUpperCase();
  const isMutating = !['GET', 'HEAD', 'OPTIONS'].includes(method);
  const headers = {
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {}),
  };

  if (isMutating) {
    const token = await ensureCsrfToken();
    if (token) headers['X-CSRF-Token'] = token;
  }

  const res = await fetchWithTimeout(
    apiUrl(url),
    {
      ...options,
      method,
      credentials: 'include',
      headers,
    },
    options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS
  );

  if (res.status === 403 && retryOnCsrf && isMutating) {
    const cloned = res.clone();
    const errBody = await cloned.json().catch(() => null);
    if (errBody?.error?.code === 'CSRF_INVALID') {
      const fresh = await ensureCsrfToken({ forceRefresh: true });
      if (fresh) {
        return guestFetch(url, options, { retryOnCsrf: false });
      }
    }
  }

  return res;
}

export async function fetchGuestSocketTicket() {
  const res = await guestFetch('/api/sessions/socket-ticket', { method: 'POST' });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ticket) {
    const err = new Error(data?.error?.message || 'Unable to authorize live updates.');
    err.status = res.status;
    err.code = data?.error?.code || 'SOCKET_TICKET_FAILED';
    throw err;
  }
  return data.ticket;
}

export async function apiDownloadBlob(url, fallbackFilename, { retryOnExpire = true } = {}) {
  if (import.meta.env.DEV && isDevMockMode()) {
    return handleMockDownloadBlob(url, fallbackFilename);
  }

  const headers = {};
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  const res = await fetchWithTimeout(
    apiUrl(url),
    {
      method: 'GET',
      credentials: 'include',
      headers,
    },
    DOWNLOAD_TIMEOUT_MS
  );
  if (!res.ok) {
    let msg = 'Download failed.';
    let code = '';
    try {
      const errData = await res.json();
      msg = errData?.error?.message || msg;
      code = errData?.error?.code || '';
    } catch {
      // ignore non-json error
    }
    if (res.status === 401 && retryOnExpire && code === 'TOKEN_EXPIRED') {
      const refreshed = await performSilentRefresh();
      if (refreshed?.accessToken) {
        return apiDownloadBlob(url, fallbackFilename, { retryOnExpire: false });
      }
      if (onUnauthorizedCallback) onUnauthorizedCallback();
    }
    const error = new Error(msg);
    error.status = res.status;
    error.code = code || 'DOWNLOAD_FAILED';
    throw error;
  }
  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="?([^"]+)"?/i);
  const filename = match ? match[1] : fallbackFilename;

  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Defer revocation so browsers (notably mobile Safari) finish initiating the download.
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);

  return {
    filename,
    truncated: res.headers.get('X-Report-Truncated') === 'true',
    totalRows: Number(res.headers.get('X-Report-Total-Rows') || 0),
    exportedRows: Number(res.headers.get('X-Report-Exported-Rows') || 0),
    limit: Number(res.headers.get('X-Report-Limit') || 0),
  };
}

