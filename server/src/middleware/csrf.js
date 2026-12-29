import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';
import { generateOpaqueToken, safeEqual } from '../utils/crypto.js';

export const CSRF_COOKIE_NAME = 'csrf_token';
export const CSRF_HEADER_NAME = 'x-csrf-token';

export function getCsrfCookieOptions() {
  return {
    httpOnly: false, // Must be readable by same-origin JS for double-submit header
    sameSite: env.cookieSameSite,
    secure: env.cookieSecure,
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  };
}

export function issueCsrfToken(res) {
  const token = generateOpaqueToken(32);
  res.cookie(CSRF_COOKIE_NAME, token, getCsrfCookieOptions());
  return token;
}

/**
 * CSRF protection for cookie-authenticated state-changing requests.
 * Enforces:
 *   1. Matching Origin header (when supplied by browsers) against CLIENT_ORIGIN.
 *   2. Double-submit cookie === X-CSRF-Token header (timing-safe comparison).
 */
export function requireCsrf(req, _res, next) {
  const origin = req.headers.origin;
  if (origin && !env.clientOrigins.includes(origin)) {
    if (env.nodeEnv !== 'test') {
      console.warn(
        `[csrf] Origin rejected on ${req.method} ${req.originalUrl} (originMatched=false, allowedCount=${env.clientOrigins.length})`
      );
    }
    return next(new AppError('Invalid request origin.', 403, 'CSRF_ORIGIN_MISMATCH'));
  }

  const cookieToken = req.cookies?.[CSRF_COOKIE_NAME];
  const headerToken = req.headers[CSRF_HEADER_NAME];
  const hasCookie = typeof cookieToken === 'string' && cookieToken.length > 0;
  const hasHeader = typeof headerToken === 'string' && headerToken.length > 0;

  if (!hasCookie || !hasHeader || !safeEqual(cookieToken, headerToken)) {
    if (env.nodeEnv !== 'test') {
      console.warn(
        `[csrf] Token check failed on ${req.method} ${req.originalUrl} (hasOrigin=${Boolean(origin)}, hasCookie=${hasCookie}, hasHeader=${hasHeader}, sameSite=${env.cookieSameSite}, secure=${env.cookieSecure})`
      );
    }
    return next(new AppError('Invalid or missing CSRF token.', 403, 'CSRF_INVALID'));
  }

  return next();
}

