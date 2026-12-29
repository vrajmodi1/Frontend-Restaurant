import { env } from '../config/env.js';
import { issueCsrfToken } from '../middleware/csrf.js';
import {
  disableTwoFactor,
  enableTwoFactor,
  loginStaff,
  logoutStaff,
  rotateRefreshToken,
  setupTwoFactor,
  verifyTwoFactorLogin,
} from '../services/auth.service.js';
import { getClientIp } from '../utils/audit.js';

export const REFRESH_COOKIE_NAME = 'refresh_token';

function getRefreshCookieOptions(expiresAt) {
  return {
    httpOnly: true,
    sameSite: env.cookieSameSite,
    secure: env.cookieSecure,
    path: '/api/auth',
    ...(expiresAt ? { expires: expiresAt } : {}),
  };
}

function clearAuthCookies(res) {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    sameSite: env.cookieSameSite,
    secure: env.cookieSecure,
    path: '/api/auth',
  });
}

export function getCsrf(req, res) {
  const csrfToken = issueCsrfToken(res);
  res.json({ success: true, csrfToken });
}

export async function login(req, res, next) {
  try {
    const result = await loginStaff({
      identifier: req.validatedBody.identifier,
      password: req.validatedBody.password,
      userAgent: req.headers['user-agent'],
      ipAddress: getClientIp(req),
    });

    if (result.requires2FA) {
      return res.json({
        success: true,
        requires2FA: true,
        challengeToken: result.challengeToken,
        user: result.user,
      });
    }

    const csrfToken = issueCsrfToken(res);
    res.cookie(REFRESH_COOKIE_NAME, result.rawRefreshToken, getRefreshCookieOptions(result.refreshExpiresAt));

    return res.json({
      success: true,
      requires2FA: false,
      requires2FASetup: result.requires2FASetup,
      accessToken: result.accessToken,
      csrfToken,
      user: result.user,
    });
  } catch (err) {
    return next(err);
  }
}

export async function verify2FALogin(req, res, next) {
  try {
    const result = await verifyTwoFactorLogin({
      challengeToken: req.validatedBody.challengeToken,
      code: req.validatedBody.code,
      recoveryCode: req.validatedBody.recoveryCode,
      userAgent: req.headers['user-agent'],
      ipAddress: getClientIp(req),
    });

    const csrfToken = issueCsrfToken(res);
    res.cookie(REFRESH_COOKIE_NAME, result.rawRefreshToken, getRefreshCookieOptions(result.refreshExpiresAt));

    return res.json({
      success: true,
      accessToken: result.accessToken,
      csrfToken,
      user: result.user,
      usedRecovery: result.usedRecovery,
    });
  } catch (err) {
    return next(err);
  }
}

const CLEAR_COOKIE_ERROR_CODES = new Set([
  'REFRESH_MISSING',
  'REFRESH_INVALID',
  'REFRESH_EXPIRED',
  'SESSION_IDLE_EXPIRED',
  'TOKEN_REUSE_DETECTED',
  'ACCOUNT_INACTIVE',
]);

export async function refresh(req, res, next) {
  try {
    const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME];
    const result = await rotateRefreshToken({
      rawRefreshToken,
      userAgent: req.headers['user-agent'],
      ipAddress: getClientIp(req),
    });

    const csrfToken = issueCsrfToken(res);
    res.cookie(REFRESH_COOKIE_NAME, result.rawRefreshToken, getRefreshCookieOptions(result.refreshExpiresAt));

    return res.json({
      success: true,
      accessToken: result.accessToken,
      csrfToken,
      user: result.user,
    });
  } catch (err) {
    // Only clear the refresh cookie on permanent auth/session failures.
    // Never destroy a valid session cookie on transient 5xx, 429, or 409 REFRESH_IN_PROGRESS races.
    if (CLEAR_COOKIE_ERROR_CODES.has(err?.code)) {
      clearAuthCookies(res);
    }
    return next(err);
  }
}

export async function logout(req, res, next) {
  try {
    const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME];
    await logoutStaff({
      rawRefreshToken,
      ipAddress: getClientIp(req),
    });
    clearAuthCookies(res);
    return res.json({ success: true, message: 'Logged out successfully.' });
  } catch (err) {
    return next(err);
  }
}

export function getMe(req, res) {
  res.json({ success: true, user: req.user });
}

export async function init2FASetup(req, res, next) {
  try {
    const data = await setupTwoFactor({
      userId: req.user.id,
      ipAddress: getClientIp(req),
    });
    return res.json({ success: true, ...data });
  } catch (err) {
    return next(err);
  }
}

export async function confirm2FAEnable(req, res, next) {
  try {
    const data = await enableTwoFactor({
      userId: req.user.id,
      code: req.validatedBody.code,
      ipAddress: getClientIp(req),
    });
    return res.json({ success: true, ...data });
  } catch (err) {
    return next(err);
  }
}

export async function confirm2FADisable(req, res, next) {
  try {
    const data = await disableTwoFactor({
      userId: req.user.id,
      password: req.validatedBody.password,
      code: req.validatedBody.code,
      ipAddress: getClientIp(req),
    });
    return res.json({ success: true, ...data });
  } catch (err) {
    return next(err);
  }
}

