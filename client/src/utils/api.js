import { apiUrl } from './config.js';

// Access token lives strictly in memory (never localStorage/sessionStorage) to mitigate XSS.
let accessToken = null;
let csrfToken = null;
let onUnauthorizedCallback = null;
let refreshInFlight = null;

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

export async function ensureCsrfToken({ forceRefresh = false } = {}) {
  if (!forceRefresh) {
    const existing = readCsrfCookie();
    if (existing) {
      csrfToken = existing;
      return existing;
    }
  }
  csrfToken = null;
  const res = await fetch(apiUrl('/api/auth/csrf'), { credentials: 'include' });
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

async function runRefreshAttempt(attempt = 0, csrfRetried = false) {
  try {
    const token = await ensureCsrfToken({ forceRefresh: csrfRetried });
    if (csrfRetried && !token) {
      return null;
    }
    const res = await fetch(apiUrl('/api/auth/refresh'), {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { 'X-CSRF-Token': token } : {}),
      },
    });

    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }

    if (!res.ok) {
      const code = data?.error?.code || '';
      if (res.status === 403 && code === 'CSRF_INVALID') {
        if (!csrfRetried) {
          setCsrfToken(null);
          return runRefreshAttempt(attempt, true);
        }
        return null;
      }
      const isRetryableRace = res.status === 409 && code === 'REFRESH_IN_PROGRESS';
      const isTransientGateway = res.status === 502 || res.status === 503 || res.status === 504;
      if ((isRetryableRace || isTransientGateway) && attempt < 1) {
        await delay(isRetryableRace ? 350 : 800);
        return runRefreshAttempt(attempt + 1, csrfRetried);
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
    if (attempt < 1) {
      await delay(600);
      return runRefreshAttempt(attempt + 1, csrfRetried);
    }
    return null;
  }
}

async function performSilentRefresh() {
  if (refreshInFlight) return refreshInFlight;

  const exec = () => runRefreshAttempt(0);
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

  const res = await fetch(apiUrl(url), {
    ...options,
    method,
    credentials: 'include',
    headers,
  });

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

  if (!res.ok) {
    const error = new Error(data?.error?.message || 'Request failed. Please try again.');
    error.status = res.status;
    error.code = data?.error?.code || 'REQUEST_FAILED';
    error.details = data?.error?.details;
    throw error;
  }

  return data;
}

export async function apiDownloadBlob(url, fallbackFilename, { retryOnExpire = true } = {}) {
  const headers = {};
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  const res = await fetch(apiUrl(url), {
    method: 'GET',
    credentials: 'include',
    headers,
  });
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
  URL.revokeObjectURL(objectUrl);
}

