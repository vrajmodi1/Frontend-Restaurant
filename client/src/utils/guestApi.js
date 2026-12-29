import { apiUrl } from './config.js';

/**
 * Perform a fetch request scoped to a guest QR table session (`X-Session-Token`).
 * Normalizes backend `{ success: false, error: { code, message, details } }` errors
 * and flags `401` session closure cleanly.
 */
export async function guestApiFetch(path, sessionToken, options = {}) {
  const headers = {
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(sessionToken ? { 'X-Session-Token': sessionToken } : {}),
    ...(options.headers || {}),
  };

  const res = await fetch(apiUrl(path), {
    ...options,
    headers,
  });

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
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

/**
 * Download a guest PDF receipt using `X-Session-Token`.
 */
export async function guestDownloadReceipt(path, sessionToken, fallbackFilename) {
  const res = await fetch(apiUrl(path), {
    method: 'GET',
    headers: sessionToken ? { 'X-Session-Token': sessionToken } : {},
  });

  if (!res.ok) {
    let message = 'Receipt is not available yet.';
    try {
      const err = await res.json();
      message = err?.error?.message || message;
    } catch {
      // ignore non-json error
    }
    const error = new Error(message);
    error.status = res.status;
    throw error;
  }

  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="?([^"]+)"?/i);
  const filename = match ? match[1] : fallbackFilename;

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
