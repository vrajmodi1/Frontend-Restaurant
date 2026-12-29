import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

const ACCESS_ALG = 'HS256';
const TWO_FA_AUDIENCE = `${env.jwtAudience}-2fa`;

/**
 * Parse simple duration strings like "15m", "7d", "30s", "1h" to milliseconds.
 * @param {string} expr
 * @returns {number}
 */
export function parseDurationMs(expr) {
  const match = String(expr).trim().match(/^(\d+)([smhd])$/);
  if (!match) {
    throw new Error(`Invalid duration format: "${expr}"`);
  }
  const value = Number(match[1]);
  const unit = match[2];
  const mult = { s: 1000, m: 60 * 1000, h: 60 * 60 * 1000, d: 24 * 60 * 60 * 1000 }[unit];
  return value * mult;
}

/**
 * Issue a short-lived JWT access token for an authenticated staff member.
 * Note: Role is included for convenience, but server middleware ALWAYS re-verifies role from DB.
 * @param {{ id: number, role: string }} user
 * @param {string} sessionFamilyId
 * @returns {string}
 */
export function signAccessToken(user, sessionFamilyId) {
  if (!env.jwtAccessSecret) {
    throw new Error('JWT_ACCESS_SECRET is not configured.');
  }
  return jwt.sign(
    {
      sub: String(user.id),
      role: user.role,
      fid: sessionFamilyId,
      purpose: 'access',
      jti: crypto.randomUUID(),
    },
    env.jwtAccessSecret,
    {
      algorithm: ACCESS_ALG,
      issuer: env.jwtIssuer,
      audience: env.jwtAudience,
      expiresIn: env.jwtAccessExpiresIn,
    }
  );
}

/**
 * Verify a JWT access token (signature, algorithm, issuer, audience, expiry, purpose).
 * @param {string} token
 */
export function verifyAccessToken(token) {
  const payload = jwt.verify(token, env.jwtAccessSecret, {
    algorithms: [ACCESS_ALG],
    issuer: env.jwtIssuer,
    audience: env.jwtAudience,
  });
  if (payload.purpose !== 'access' || !payload.sub) {
    const err = new Error('Invalid token purpose.');
    err.name = 'JsonWebTokenError';
    throw err;
  }
  return payload;
}

/**
 * Issue a short-lived (5m) 2FA challenge token during login when 2FA is enabled.
 * Uses a distinct audience and purpose so it CANNOT be used as an access token.
 * @param {{ id: number }} user
 * @returns {string}
 */
export function signTwoFactorChallenge(user) {
  return jwt.sign(
    {
      sub: String(user.id),
      purpose: '2fa_challenge',
      jti: crypto.randomUUID(),
    },
    env.jwtAccessSecret,
    {
      algorithm: ACCESS_ALG,
      issuer: env.jwtIssuer,
      audience: TWO_FA_AUDIENCE,
      expiresIn: '5m',
    }
  );
}

/**
 * Verify a 2FA challenge token issued during login.
 * @param {string} token
 */
export function verifyTwoFactorChallenge(token) {
  const payload = jwt.verify(token, env.jwtAccessSecret, {
    algorithms: [ACCESS_ALG],
    issuer: env.jwtIssuer,
    audience: TWO_FA_AUDIENCE,
  });
  if (payload.purpose !== '2fa_challenge' || !payload.sub) {
    const err = new Error('Invalid 2FA challenge token.');
    err.name = 'JsonWebTokenError';
    throw err;
  }
  return payload;
}

export function getRefreshExpiryDate() {
  return new Date(Date.now() + parseDurationMs(env.jwtRefreshExpiresIn));
}

export function getIdleTimeoutMs() {
  return env.idleTimeoutMinutes * 60 * 1000;
}

/**
 * Determine whether a session has exceeded the configured idle timeout.
 * Uses strict `>` semantics matching REST authentication middleware.
 * @param {Date|string|number|null|undefined} lastActivityAt
 * @param {number} [nowMs=Date.now()]
 * @returns {boolean}
 */
export function isSessionIdleExpired(lastActivityAt, nowMs = Date.now()) {
  if (!lastActivityAt) return true;
  const lastActivityMs =
    lastActivityAt instanceof Date
      ? lastActivityAt.getTime()
      : new Date(lastActivityAt).getTime();
  if (!Number.isFinite(lastActivityMs)) return true;
  return nowMs - lastActivityMs > getIdleTimeoutMs();
}

