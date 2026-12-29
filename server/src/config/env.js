import dotenv from 'dotenv';

// Never auto-load server/.env during automated tests; tests must load .env.test explicitly.
if (process.env.NODE_ENV !== 'test') {
  dotenv.config();
}

// Never log or expose secret values.
const requiredKeys = [
  'POSTGRES_DATABASE_URL',
  'JWT_ACCESS_SECRET',
  'JWT_REFRESH_SECRET',
  'TWO_FACTOR_ENCRYPTION_KEY',
];

const missing = requiredKeys.filter((key) => !process.env[key] || !process.env[key].trim());

if (missing.length > 0 && process.env.NODE_ENV !== 'test') {
  console.warn(`[env] Warning: Missing required environment variable(s): ${missing.join(', ')}`);
}

const DEV_LOCAL_HOST_RE = /^(localhost|127\.\d{1,3}\.\d{1,3}\.\d{1,3}|0\.0\.0\.0|\[?::1\]?|.*\.local|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3})$/i;

export function validateProductionEnv(source = process.env) {
  const errors = [];
  const placeholderRe = /change_me|replace_with|your_strong_password/i;

  for (const key of requiredKeys) {
    const val = (source[key] || '').trim();
    if (!val) {
      errors.push(`${key} is missing`);
    } else if (placeholderRe.test(val)) {
      errors.push(`${key} still contains a placeholder value`);
    }
  }

  const pgUrlRaw = (source.POSTGRES_DATABASE_URL || '').trim();
  if (pgUrlRaw && !/^postgres(ql)?:\/\//i.test(pgUrlRaw)) {
    errors.push('POSTGRES_DATABASE_URL must be a postgresql:// connection URL');
  } else if (pgUrlRaw && !placeholderRe.test(pgUrlRaw)) {
    try {
      const parsedPg = new URL(pgUrlRaw);
      const sslmode = (parsedPg.searchParams.get('sslmode') || '').toLowerCase();
      if (!DEV_LOCAL_HOST_RE.test(parsedPg.hostname) && sslmode !== 'require' && sslmode !== 'verify-full' && sslmode !== 'verify-ca') {
        errors.push('POSTGRES_DATABASE_URL must enforce TLS (e.g. ?sslmode=require) in production');
      }
    } catch {
      errors.push('POSTGRES_DATABASE_URL must be a valid PostgreSQL URL');
    }
  }

  const accessSecret = (source.JWT_ACCESS_SECRET || '').trim();
  if (accessSecret && accessSecret.length < 32) {
    errors.push('JWT_ACCESS_SECRET must be at least 32 characters');
  }
  const refreshSecret = (source.JWT_REFRESH_SECRET || '').trim();
  if (refreshSecret && refreshSecret.length < 32) {
    errors.push('JWT_REFRESH_SECRET must be at least 32 characters');
  }
  if (accessSecret && refreshSecret && accessSecret === refreshSecret) {
    errors.push('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be distinct');
  }
  const encKey = (source.TWO_FACTOR_ENCRYPTION_KEY || '').trim();
  if (encKey && !/^[0-9a-fA-F]{64}$/.test(encKey)) {
    errors.push('TWO_FACTOR_ENCRYPTION_KEY must be exactly 64 hex characters (32 bytes)');
  }

  // Optional explicit Prisma connection pool cap validation
  const connLimitRaw = source.DATABASE_CONNECTION_LIMIT;
  if (connLimitRaw !== undefined && connLimitRaw.trim() !== '') {
    const parsedLimit = Number(connLimitRaw.trim());
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 100) {
      errors.push('DATABASE_CONNECTION_LIMIT must be an integer between 1 and 100');
    }
  }

  // CLIENT_ORIGIN must be present, HTTPS, and non-local in production
  const clientOriginRaw = (source.CLIENT_ORIGIN || '').trim();
  if (!clientOriginRaw) {
    errors.push('CLIENT_ORIGIN is missing');
  } else {
    try {
      const parsed = new URL(clientOriginRaw);
      if (parsed.protocol !== 'https:') {
        errors.push('CLIENT_ORIGIN must use https:// in production');
      }
      if (DEV_LOCAL_HOST_RE.test(parsed.hostname)) {
        errors.push('CLIENT_ORIGIN must not point to localhost or a private/local address in production');
      }
    } catch {
      errors.push('CLIENT_ORIGIN must be a valid HTTPS URL');
    }
  }

  // COOKIE_SECURE must not be disabled in production
  const cookieSecureRaw = source.COOKIE_SECURE;
  if (cookieSecureRaw !== undefined && cookieSecureRaw.trim().toLowerCase() === 'false') {
    errors.push('COOKIE_SECURE must not be false in production (HTTPS required)');
  }

  // COOKIE_SAMESITE validation (defaults to strict for same-origin Vercel proxy)
  const sameSiteRaw = (source.COOKIE_SAMESITE || 'strict').trim().toLowerCase();
  if (!['strict', 'lax', 'none'].includes(sameSiteRaw)) {
    errors.push('COOKIE_SAMESITE must be one of: strict, lax, none');
  }
  if (sameSiteRaw === 'none' && cookieSecureRaw !== undefined && cookieSecureRaw.trim().toLowerCase() === 'false') {
    errors.push('COOKIE_SAMESITE=none requires COOKIE_SECURE=true');
  }

  return errors;
}

const nodeEnv = process.env.NODE_ENV || 'development';
if (nodeEnv === 'production') {
  const prodErrors = validateProductionEnv(process.env);
  if (prodErrors.length > 0) {
    throw new Error(`[env] Refusing to start in production: ${prodErrors.join('; ')}`);
  }
}

const cookieSecureEnv = process.env.COOKIE_SECURE;
const cookieSecure =
  cookieSecureEnv !== undefined
    ? cookieSecureEnv.toLowerCase() === 'true'
    : nodeEnv === 'production';

const cookieSameSiteRaw = (process.env.COOKIE_SAMESITE || 'strict').trim().toLowerCase();
const cookieSameSite = ['strict', 'lax', 'none'].includes(cookieSameSiteRaw)
  ? cookieSameSiteRaw
  : 'strict';
if (cookieSameSite === 'none' && !cookieSecure) {
  throw new Error('[env] COOKIE_SAMESITE=none requires COOKIE_SECURE=true.');
}

// Trust proxy configuration for HTTPS reverse proxies (Render, Railway, Nginx, Cloudflare)
const trustProxyRaw = process.env.TRUST_PROXY;
let trustProxy = nodeEnv === 'production' ? 1 : false;
if (trustProxyRaw !== undefined && trustProxyRaw.trim() !== '') {
  const normalized = trustProxyRaw.trim().toLowerCase();
  if (normalized === 'true') trustProxy = true;
  else if (normalized === 'false') trustProxy = false;
  else if (/^\d+$/.test(normalized)) trustProxy = Number(normalized);
  else trustProxy = trustProxyRaw.trim();
}

const primaryClientOrigin = (process.env.CLIENT_ORIGIN || 'http://localhost:5173').replace(/\/+$/, '');
const extraClientOrigins = (process.env.CLIENT_ORIGINS || '')
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);
const clientOrigins = [...new Set([primaryClientOrigin, ...extraClientOrigins])];

export const env = {
  nodeEnv,
  trustProxy,
  host: process.env.HOST || '0.0.0.0',
  port: Number(process.env.PORT) || 5000,
  timezone: process.env.TZ || 'Asia/Kolkata',
  clientOrigin: primaryClientOrigin,
  clientOrigins,
  databaseUrl: process.env.POSTGRES_DATABASE_URL || '',
  defaultCurrency: process.env.DEFAULT_CURRENCY || 'INR',
  defaultGstRate: process.env.DEFAULT_GST_RATE || '5.00',
  defaultServiceChargeRate: process.env.DEFAULT_SERVICE_CHARGE_RATE || '0.00',

  // Auth & JWT
  jwtAccessSecret: process.env.JWT_ACCESS_SECRET || '',
  jwtRefreshSecret: process.env.JWT_REFRESH_SECRET || '',
  jwtIssuer: process.env.JWT_ISSUER || 'spice-courtyard-api',
  jwtAudience: process.env.JWT_AUDIENCE || 'spice-courtyard-staff',
  jwtAccessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
  jwtRefreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',

  // 2FA encryption at rest (64 hex chars = 32 bytes for AES-256-GCM)
  twoFactorEncryptionKey: process.env.TWO_FACTOR_ENCRYPTION_KEY || '',
  twoFactorIssuer: process.env.TWO_FACTOR_ISSUER || 'Spice Courtyard',

  // Cookies, idle timeout, lockout & rate limiting
  cookieSecure,
  cookieSameSite,
  idleTimeoutMinutes: Number(process.env.IDLE_TIMEOUT_MINUTES) || 30,
  maxFailedLoginAttempts: Number(process.env.MAX_FAILED_LOGIN_ATTEMPTS) || 5,
  lockoutDurationMinutes: Number(process.env.LOCKOUT_DURATION_MINUTES) || 15,
  loginRateLimitWindowMs: Number(process.env.LOGIN_RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
  loginRateLimitMax: Number(process.env.LOGIN_RATE_LIMIT_MAX) || 10,
};
