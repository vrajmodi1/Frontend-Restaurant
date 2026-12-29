import crypto from 'crypto';
import argon2 from 'argon2';
import * as OTPAuth from 'otpauth';
import QRCode from 'qrcode';
import { env } from '../config/env.js';

export const TWO_FACTOR_ELIGIBLE_ROLES = new Set(['OWNER', 'RECEPTIONIST']);

/**
 * Generate a new RFC 6238 TOTP secret, otpauth URI, and QR data URL.
 * @param {{ email: string }} user
 */
export async function generateTotpSetup(user) {
  const secret = new OTPAuth.Secret({ size: 20 });
  const totp = new OTPAuth.TOTP({
    issuer: env.twoFactorIssuer,
    label: user.email,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret,
  });

  const otpauthUri = totp.toString();
  const qrDataUrl = await QRCode.toDataURL(otpauthUri, {
    width: 240,
    margin: 2,
    errorCorrectionLevel: 'M',
  });

  return {
    base32Secret: secret.base32,
    otpauthUri,
    qrDataUrl,
  };
}

/**
 * Verify a 6-digit TOTP code against a base32 secret (±1 time step for minor clock drift).
 * @param {string} base32Secret
 * @param {string} code
 * @returns {boolean}
 */
export function verifyTotpCode(base32Secret, code) {
  const normalized = String(code || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(normalized)) {
    return false;
  }
  const totp = new OTPAuth.TOTP({
    issuer: env.twoFactorIssuer,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(base32Secret),
  });
  const delta = totp.validate({ token: normalized, window: 1 });
  return delta !== null;
}

/**
 * Generate 8 single-use recovery codes and store only Argon2id hashes.
 * Plaintext codes are returned ONCE at 2FA enablement.
 * @returns {Promise<{ plainCodes: string[], hashedEntries: Array<{ hash: string, used: boolean, usedAt: string|null }> }>}
 */
export async function generateRecoveryCodes(count = 8) {
  const plainCodes = [];
  const hashedEntries = [];

  for (let i = 0; i < count; i++) {
    const raw = crypto.randomBytes(5).toString('hex').toUpperCase(); // 10 hex chars
    const formatted = `${raw.slice(0, 5)}-${raw.slice(5, 10)}`;
    plainCodes.push(formatted);
    const hash = await argon2.hash(raw, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    });
    hashedEntries.push({ hash, used: false, usedAt: null });
  }

  return { plainCodes, hashedEntries };
}

/**
 * Verify and consume a single-use recovery code.
 * @param {Array<{ hash: string, used: boolean, usedAt: string|null }>} entries
 * @param {string} candidateCode
 * @returns {Promise<{ valid: boolean, updatedEntries?: Array<{ hash: string, used: boolean, usedAt: string|null }> }>}
 */
export async function consumeRecoveryCode(entries, candidateCode) {
  if (!Array.isArray(entries) || entries.length === 0) {
    return { valid: false };
  }
  const normalized = String(candidateCode || '')
    .trim()
    .replace(/[^a-fA-F0-9]/g, '')
    .toUpperCase();

  if (normalized.length !== 10) {
    return { valid: false };
  }

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (!entry || entry.used || typeof entry.hash !== 'string') continue;
    const match = await argon2.verify(entry.hash, normalized);
    if (match) {
      const updatedEntries = entries.map((item, idx) =>
        idx === i ? { ...item, used: true, usedAt: new Date().toISOString() } : item
      );
      return { valid: true, updatedEntries };
    }
  }

  return { valid: false };
}

