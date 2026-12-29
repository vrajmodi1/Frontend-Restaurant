import crypto from 'crypto';
import { env } from '../config/env.js';
import { AppError } from './AppError.js';

/**
 * Generate a cryptographically secure random hex token.
 * @param {number} [bytes=48]
 * @returns {string}
 */
export function generateOpaqueToken(bytes = 48) {
  return crypto.randomBytes(bytes).toString('hex');
}

/**
 * SHA-256 hash for opaque tokens (refresh tokens, session tokens).
 * @param {string} value
 * @returns {string}
 */
export function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

/**
 * Timing-safe string equality comparison to prevent timing side-channels.
 * @param {string} a
 * @param {string} b
 * @returns {boolean}
 */
export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function getAesKey() {
  const raw = env.twoFactorEncryptionKey;
  if (!raw || raw.length < 32) {
    throw new Error('TWO_FACTOR_ENCRYPTION_KEY is missing or too short.');
  }
  // Accept either a 64-char hex key (32 raw bytes) or derive a 32-byte key via SHA-256
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, 'hex');
  }
  return crypto.createHash('sha256').update(raw).digest();
}

/**
 * Encrypt sensitive text (e.g. TOTP secret) at rest using AES-256-GCM.
 * Returns format: `v1:<ivHex>:<authTagHex>:<ciphertextHex>`.
 * @param {string} plaintext
 * @returns {string}
 */
export function encryptSecret(plaintext) {
  const key = getAesKey();
  const iv = crypto.randomBytes(12); // 96-bit GCM nonce
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

/**
 * Decrypt AES-256-GCM payload produced by `encryptSecret`.
 * Never logs keys, ciphertexts, nonces, tags, or plaintext values.
 * @param {string} payload
 * @param {string} [context='unknown']
 * @returns {string}
 */
export function decryptSecret(payload, context = 'unknown') {
  if (!payload || typeof payload !== 'string') {
    throw new AppError('Encrypted secret payload is missing or invalid.', 500, 'CRYPTO_INVALID_PAYLOAD');
  }
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new AppError('Unsupported encrypted secret format.', 500, 'CRYPTO_UNSUPPORTED_FORMAT');
  }
  const [, ivHex, authTagHex, ciphertextHex] = parts;
  const key = getAesKey();
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(ciphertextHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    const rawKey = env.twoFactorEncryptionKey || '';
    const keyIs64Hex = /^[0-9a-fA-F]{64}$/.test(rawKey);
    const keyFingerprint = rawKey
      ? crypto.createHash('sha256').update(rawKey).digest('hex').slice(0, 12)
      : 'MISSING';
    console.error(
      `[crypto] AES-256-GCM decryption failed (context=${context}, payloadVersion=${parts[0]}, keyLength=${rawKey.length}, keyIs64Hex=${keyIs64Hex}, keyFingerprint=${keyFingerprint}). Check that TWO_FACTOR_ENCRYPTION_KEY matches the key originally used to encrypt stored data.`
    );
    throw new AppError(
      'Unable to verify encrypted security data. Please contact the administrator.',
      500,
      'CRYPTO_DECRYPT_FAILED'
    );
  }
}
