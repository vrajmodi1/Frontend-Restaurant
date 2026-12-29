// Resolves backend API & Socket.IO base URLs independently:
//
// API_BASE_URL (REST API calls):
// - If VITE_API_BASE_URL is set          -> uses it directly (no trailing slash).
// - In production when unset/empty       -> "" (same-origin relative `/api/...`,
//                                           ideal for Vercel reverse-proxy rewrites
//                                           keeping SameSite=Strict cookies intact).
// - In local dev when unset              -> http(s)://<current-host>:5000
//                                           (works on laptop localhost AND Android LAN IP).
//
// SOCKET_URL (Socket.IO WebSocket connections):
// - If VITE_SOCKET_URL is set            -> uses it directly (e.g. Render backend URL).
// - Else if VITE_API_BASE_URL is set     -> reuses VITE_API_BASE_URL.
// - In production when both unset        -> window.location.origin (same-origin fallback).
// - In local dev when both unset         -> http(s)://<current-host>:5000.

const configuredApiBase = import.meta.env.VITE_API_BASE_URL?.trim().replace(/\/+$/, '') || '';
const configuredSocketUrl = import.meta.env.VITE_SOCKET_URL?.trim().replace(/\/+$/, '') || '';

function resolveDevBackendOrigin() {
  if (typeof window === 'undefined') return '';
  const protocol = window.location.protocol === 'https:' ? 'https:' : 'http:';
  const hostname = window.location.hostname || 'localhost';
  return `${protocol}//${hostname}:5000`;
}

function resolveApiBaseUrl() {
  if (configuredApiBase) return configuredApiBase;
  if (import.meta.env.PROD) return '';
  return resolveDevBackendOrigin();
}

function resolveSocketUrl() {
  if (configuredSocketUrl) return configuredSocketUrl;
  if (configuredApiBase) return configuredApiBase;
  if (import.meta.env.PROD) {
    return typeof window !== 'undefined' ? window.location.origin : '';
  }
  return resolveDevBackendOrigin();
}

export const API_BASE_URL = resolveApiBaseUrl();
export const SOCKET_URL = resolveSocketUrl();

/**
 * Build a backend API URL for a path like `/api/auth/login`.
 * - When API_BASE_URL is "" (production same-origin proxy), returns `/api/auth/login`.
 * - When API_BASE_URL is set (e.g. https://api.example.com), returns full URL.
 * - Leaves already-absolute URLs untouched.
 */
export function apiUrl(path) {
  if (/^https?:\/\//i.test(path)) return path;
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalized}`;
}

