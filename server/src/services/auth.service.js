import crypto from 'crypto';
import { Prisma } from '../../generated/postgresql/index.js';
import argon2 from 'argon2';
import prisma from '../config/db.js';
import { env } from '../config/env.js';
import { toSafeUser } from '../middleware/auth.js';
import { AppError } from '../utils/AppError.js';
import { writeAuditLog } from '../utils/audit.js';
import { decryptSecret, encryptSecret, generateOpaqueToken, sha256Hex } from '../utils/crypto.js';
import {
  getRefreshExpiryDate,
  signAccessToken,
  signTwoFactorChallenge,
  verifyTwoFactorChallenge,
} from '../utils/tokens.js';
import {
  TWO_FACTOR_ELIGIBLE_ROLES,
  consumeRecoveryCode,
  generateRecoveryCodes,
  generateTotpSetup,
  verifyTotpCode,
} from '../utils/totp.js';

// Precomputed dummy Argon2id hash to equalize timing when identifier does not exist
let dummyHashPromise = null;
function getDummyHash() {
  if (!dummyHashPromise) {
    dummyHashPromise = argon2.hash(crypto.randomBytes(24).toString('hex'), {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    });
  }
  return dummyHashPromise;
}

const GENERIC_INVALID_CREDENTIALS = 'Invalid email/phone or password.';

function getIdleTimeoutMs() {
  return env.idleTimeoutMinutes * 60 * 1000;
}

async function createSessionTokens(tx, user, { userAgent, ipAddress, familyId }) {
  const fid = familyId || crypto.randomUUID();
  const rawRefreshToken = generateOpaqueToken(48);
  const tokenHash = sha256Hex(rawRefreshToken);
  const expiresAt = getRefreshExpiryDate();
  const now = new Date();

  await tx.refreshToken.create({
    data: {
      userId: user.id,
      familyId: fid,
      tokenHash,
      expiresAt,
      lastActivityAt: now,
      userAgent: userAgent ? String(userAgent).slice(0, 255) : null,
      ipAddress: ipAddress ? String(ipAddress).slice(0, 45) : null,
    },
  });

  await tx.user.update({
    where: { id: user.id },
    data: {
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: now,
      lastActivityAt: now,
    },
  });

  const accessToken = signAccessToken(user, fid);
  return { accessToken, rawRefreshToken, tokenHash, familyId: fid, expiresAt };
}

/**
 * Staff login via email OR phone + password.
 */
export async function loginStaff({ identifier, password, userAgent, ipAddress }) {
  const trimmed = identifier.trim();
  const normalizedEmail = trimmed.toLowerCase();

  const user = await prisma.user.findFirst({
    where: {
      OR: [
        { email: { equals: normalizedEmail, mode: 'insensitive' } },
        { phone: trimmed },
      ],
    },
  });

  if (!user) {
    // Perform dummy Argon2id verification to mitigate user-enumeration timing attacks
    await argon2.verify(await getDummyHash(), password).catch(() => false);
    await writeAuditLog({
      action: 'LOGIN_FAILED',
      entity: 'users',
      newValue: { reason: 'unknown_identifier' },
      ipAddress,
    });
    throw new AppError(GENERIC_INVALID_CREDENTIALS, 401, 'INVALID_CREDENTIALS');
  }

  if (!user.active || (user.employmentStatus && user.employmentStatus !== 'ACTIVE')) {
    await writeAuditLog({
      userId: user.id,
      action: 'LOGIN_FAILED',
      entity: 'users',
      entityId: user.id,
      newValue: { reason: 'inactive_account', employmentStatus: user.employmentStatus },
      ipAddress,
    });
    throw new AppError('This account is inactive. Please contact the owner.', 403, 'ACCOUNT_INACTIVE');
  }

  const now = new Date();
  if (user.lockedUntil && user.lockedUntil > now) {
    await writeAuditLog({
      userId: user.id,
      action: 'LOGIN_FAILED',
      entity: 'users',
      entityId: user.id,
      newValue: { reason: 'account_locked' },
      ipAddress,
    });
    throw new AppError(
      'Account is temporarily locked due to repeated failed attempts. Try again later.',
      423,
      'ACCOUNT_LOCKED'
    );
  }

  const passwordValid = await argon2.verify(user.passwordHash, password).catch(() => false);
  if (!passwordValid) {
    const nextAttempts = (user.lockedUntil && user.lockedUntil <= now ? 0 : user.failedLoginAttempts) + 1;
    const shouldLock = nextAttempts >= env.maxFailedLoginAttempts;
    const lockedUntil = shouldLock
      ? new Date(Date.now() + env.lockoutDurationMinutes * 60 * 1000)
      : null;

    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: nextAttempts,
        lockedUntil,
      },
    });

    await writeAuditLog({
      userId: user.id,
      action: shouldLock ? 'ACCOUNT_LOCKED' : 'LOGIN_FAILED',
      entity: 'users',
      entityId: user.id,
      newValue: { attempts: nextAttempts, locked: shouldLock },
      ipAddress,
    });

    if (shouldLock) {
      throw new AppError(
        `Account locked for ${env.lockoutDurationMinutes} minutes due to too many failed login attempts.`,
        423,
        'ACCOUNT_LOCKED'
      );
    }

    throw new AppError(GENERIC_INVALID_CREDENTIALS, 401, 'INVALID_CREDENTIALS');
  }

  // Require 2FA step if enabled for OWNER / RECEPTIONIST
  if (user.twoFactorEnabled && TWO_FACTOR_ELIGIBLE_ROLES.has(user.role)) {
    const challengeToken = signTwoFactorChallenge(user);
    return {
      requires2FA: true,
      challengeToken,
      user: {
        role: user.role,
        name: user.name,
      },
    };
  }

  // Issue session tokens directly (if OWNER/RECEPTIONIST hasn't enabled 2FA yet, flag setup recommended/required)
  const session = await prisma.$transaction((tx) =>
    createSessionTokens(tx, user, { userAgent, ipAddress })
  );

  await writeAuditLog({
    userId: user.id,
    action: 'LOGIN_SUCCESS',
    entity: 'users',
    entityId: user.id,
    newValue: { role: user.role, twoFactorEnabled: user.twoFactorEnabled },
    ipAddress,
  });

  return {
    requires2FA: false,
    requires2FASetup: TWO_FACTOR_ELIGIBLE_ROLES.has(user.role) && !user.twoFactorEnabled,
    accessToken: session.accessToken,
    rawRefreshToken: session.rawRefreshToken,
    refreshExpiresAt: session.expiresAt,
    user: toSafeUser(user),
  };
}

/**
 * Complete 2FA login verification using TOTP code OR single-use recovery code.
 */
export async function verifyTwoFactorLogin({
  challengeToken,
  code,
  recoveryCode,
  userAgent,
  ipAddress,
}) {
  let payload;
  try {
    payload = verifyTwoFactorChallenge(challengeToken);
  } catch {
    throw new AppError('2FA verification session expired. Please sign in again.', 401, 'CHALLENGE_EXPIRED');
  }

  const user = await prisma.user.findUnique({ where: { id: Number(payload.sub) } });
  if (
    !user ||
    !user.active ||
    (user.employmentStatus && user.employmentStatus !== 'ACTIVE') ||
    !user.twoFactorEnabled ||
    !user.twoFactorSecret
  ) {
    throw new AppError('Unable to complete 2FA verification.', 401, 'INVALID_2FA_STATE');
  }

  if (user.lockedUntil && user.lockedUntil > new Date()) {
    throw new AppError('Account is temporarily locked.', 423, 'ACCOUNT_LOCKED');
  }

  let verified = false;
  let usedRecovery = false;
  let updatedRecoveryEntries = null;

  if (code) {
    const base32 = decryptSecret(user.twoFactorSecret, '2FA_TOTP_LOGIN');
    verified = verifyTotpCode(base32, code);
  } else if (recoveryCode) {
    const result = await consumeRecoveryCode(user.twoFactorRecoveryCodes, recoveryCode);
    verified = result.valid;
    if (result.valid) {
      usedRecovery = true;
      updatedRecoveryEntries = result.updatedEntries;
    }
  }

  if (!verified) {
    const nextAttempts = user.failedLoginAttempts + 1;
    const shouldLock = nextAttempts >= env.maxFailedLoginAttempts;
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: nextAttempts,
        lockedUntil: shouldLock
          ? new Date(Date.now() + env.lockoutDurationMinutes * 60 * 1000)
          : null,
      },
    });
    await writeAuditLog({
      userId: user.id,
      action: shouldLock ? 'ACCOUNT_LOCKED' : '2FA_LOGIN_FAILED',
      entity: 'users',
      entityId: user.id,
      newValue: { method: code ? 'totp' : 'recovery', attempts: nextAttempts },
      ipAddress,
    });
    throw new AppError(
      shouldLock
        ? 'Account locked due to too many failed verification attempts.'
        : 'Invalid verification code.',
      shouldLock ? 423 : 401,
      shouldLock ? 'ACCOUNT_LOCKED' : 'INVALID_2FA_CODE'
    );
  }

  const session = await prisma.$transaction(async (tx) => {
    if (usedRecovery && updatedRecoveryEntries) {
      await tx.user.update({
        where: { id: user.id },
        data: { twoFactorRecoveryCodes: updatedRecoveryEntries },
      });
    }
    return createSessionTokens(tx, user, { userAgent, ipAddress });
  });

  await writeAuditLog({
    userId: user.id,
    action: usedRecovery ? '2FA_RECOVERY_USED' : 'LOGIN_SUCCESS',
    entity: 'users',
    entityId: user.id,
    newValue: { role: user.role, twoFactorVerified: true, usedRecovery },
    ipAddress,
  });

  return {
    accessToken: session.accessToken,
    rawRefreshToken: session.rawRefreshToken,
    refreshExpiresAt: session.expiresAt,
    user: toSafeUser(user),
    usedRecovery,
  };
}

/**
 * Rotate refresh token with strict reuse detection & idle-session timeout enforcement.
 */
export async function rotateRefreshToken({ rawRefreshToken, userAgent, ipAddress }) {
  if (!rawRefreshToken) {
    throw new AppError('Refresh token missing.', 401, 'REFRESH_MISSING');
  }

  const tokenHash = sha256Hex(rawRefreshToken);
  const existing = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    include: { user: true },
  });

  if (!existing) {
    throw new AppError('Invalid refresh token.', 401, 'REFRESH_INVALID');
  }

  const now = new Date();
  const ROTATION_GRACE_MS = 10 * 1000;
  const reqUserAgent = userAgent ? String(userAgent).slice(0, 255) : null;
  const reqIpAddress = ipAddress ? String(ipAddress).slice(0, 45) : null;

  // Reuse detection with narrow 10s same-client grace window to avoid false-positive
  // session revocations during concurrent multi-tab refreshes or slow reload races.
  if (existing.revokedAt !== null) {
    const withinGrace =
      now.getTime() - existing.revokedAt.getTime() <= ROTATION_GRACE_MS &&
      Boolean(existing.replacedByHash) &&
      existing.userAgent === reqUserAgent &&
      existing.ipAddress === reqIpAddress;

    if (withinGrace) {
      const successor = await prisma.refreshToken.findUnique({
        where: { tokenHash: existing.replacedByHash },
        select: { userId: true, familyId: true, revokedAt: true, expiresAt: true },
      });
      if (
        successor &&
        successor.userId === existing.userId &&
        successor.familyId === existing.familyId &&
        successor.revokedAt === null &&
        successor.expiresAt > now
      ) {
        throw new AppError(
          'Session refresh already in progress. Please retry momentarily.',
          409,
          'REFRESH_IN_PROGRESS'
        );
      }
    }

    await prisma.refreshToken.updateMany({
      where: { familyId: existing.familyId, revokedAt: null },
      data: { revokedAt: now },
    });
    await writeAuditLog({
      userId: existing.userId,
      action: 'REFRESH_TOKEN_REUSE_DETECTED',
      entity: 'refresh_tokens',
      entityId: existing.familyId,
      newValue: { revokedEntireFamily: true },
      ipAddress,
    });
    throw new AppError('Session invalidated for security reasons. Please sign in again.', 401, 'TOKEN_REUSE_DETECTED');
  }

  if (existing.expiresAt <= now) {
    await prisma.refreshToken.update({
      where: { id: existing.id },
      data: { revokedAt: now },
    });
    throw new AppError('Refresh token expired. Please sign in again.', 401, 'REFRESH_EXPIRED');
  }

  if (now.getTime() - existing.lastActivityAt.getTime() > getIdleTimeoutMs()) {
    await prisma.refreshToken.updateMany({
      where: { familyId: existing.familyId, revokedAt: null },
      data: { revokedAt: now },
    });
    throw new AppError('Session expired due to inactivity. Please sign in again.', 401, 'SESSION_IDLE_EXPIRED');
  }

  if (!existing.user || !existing.user.active || (existing.user.employmentStatus && existing.user.employmentStatus !== 'ACTIVE')) {
    await prisma.refreshToken.updateMany({
      where: { familyId: existing.familyId, revokedAt: null },
      data: { revokedAt: now },
    });
    throw new AppError('Account is inactive.', 403, 'ACCOUNT_INACTIVE');
  }

  if (existing.user.lockedUntil && existing.user.lockedUntil > now) {
    throw new AppError('Account is temporarily locked.', 423, 'ACCOUNT_LOCKED');
  }

  const newRawRefreshToken = generateOpaqueToken(48);
  const newTokenHash = sha256Hex(newRawRefreshToken);
  const newExpiresAt = getRefreshExpiryDate();

  await prisma.$transaction(async (tx) => {
    const updateResult = await tx.refreshToken.updateMany({
      where: { id: existing.id, revokedAt: null },
      data: { revokedAt: now, replacedByHash: newTokenHash },
    });
    if (updateResult.count === 0) {
      // Check if an identical concurrent request just rotated this token (same client within grace window)
      const latest = await tx.refreshToken.findUnique({
        where: { id: existing.id },
        select: { revokedAt: true, replacedByHash: true, userAgent: true, ipAddress: true },
      });
      if (
        latest?.revokedAt &&
        latest.replacedByHash &&
        now.getTime() - latest.revokedAt.getTime() <= ROTATION_GRACE_MS &&
        latest.userAgent === reqUserAgent &&
        latest.ipAddress === reqIpAddress
      ) {
        const successor = await tx.refreshToken.findUnique({
          where: { tokenHash: latest.replacedByHash },
          select: { userId: true, familyId: true, revokedAt: true, expiresAt: true },
        });
        if (
          successor &&
          successor.userId === existing.userId &&
          successor.familyId === existing.familyId &&
          successor.revokedAt === null &&
          successor.expiresAt > now
        ) {
          throw new AppError(
            'Session refresh already in progress. Please retry momentarily.',
            409,
            'REFRESH_IN_PROGRESS'
          );
        }
      }

      await tx.refreshToken.updateMany({
        where: { familyId: existing.familyId, revokedAt: null },
        data: { revokedAt: now },
      });
      throw new AppError('Refresh token already used.', 401, 'TOKEN_REUSE_DETECTED');
    }

    await tx.refreshToken.create({
      data: {
        userId: existing.userId,
        familyId: existing.familyId,
        tokenHash: newTokenHash,
        expiresAt: newExpiresAt,
        lastActivityAt: now,
        userAgent: userAgent ? String(userAgent).slice(0, 255) : null,
        ipAddress: ipAddress ? String(ipAddress).slice(0, 45) : null,
      },
    });

    await tx.user.update({
      where: { id: existing.userId },
      data: { lastActivityAt: now },
    });
  });

  const accessToken = signAccessToken(existing.user, existing.familyId);
  return {
    accessToken,
    rawRefreshToken: newRawRefreshToken,
    refreshExpiresAt: newExpiresAt,
    user: toSafeUser(existing.user),
  };
}

/**
 * Revoke the refresh token family on logout.
 */
export async function logoutStaff({ rawRefreshToken, ipAddress }) {
  if (!rawRefreshToken) return;
  const tokenHash = sha256Hex(rawRefreshToken);
  const existing = await prisma.refreshToken.findUnique({ where: { tokenHash } });
  if (!existing) return;

  await prisma.refreshToken.updateMany({
    where: { familyId: existing.familyId, revokedAt: null },
    data: { revokedAt: new Date() },
  });

  await writeAuditLog({
    userId: existing.userId,
    action: 'LOGOUT',
    entity: 'users',
    entityId: existing.userId,
    ipAddress,
  });
}

/**
 * Generate a pending TOTP secret & QR code for OWNER or RECEPTIONIST.
 * Does NOT enable 2FA until verified by `enableTwoFactor`.
 */
export async function setupTwoFactor({ userId, ipAddress }) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !TWO_FACTOR_ELIGIBLE_ROLES.has(user.role)) {
    throw new AppError('Two-factor authentication is only configured for OWNER and RECEPTIONIST.', 403, 'FORBIDDEN');
  }
  if (user.twoFactorEnabled) {
    throw new AppError('Two-factor authentication is already enabled. Disable it first to reconfigure.', 409, 'ALREADY_ENABLED');
  }

  const setup = await generateTotpSetup(user);
  const encrypted = encryptSecret(setup.base32Secret);

  await prisma.user.update({
    where: { id: user.id },
    data: { twoFactorSecret: encrypted, twoFactorEnabled: false },
  });

  await writeAuditLog({
    userId: user.id,
    action: '2FA_SETUP_INITIATED',
    entity: 'users',
    entityId: user.id,
    ipAddress,
  });

  return {
    qrDataUrl: setup.qrDataUrl,
    manualEntryKey: setup.base32Secret,
    issuer: env.twoFactorIssuer,
    accountLabel: user.email,
  };
}

/**
 * Verify a valid TOTP code, enable 2FA, and return single-use recovery codes ONCE.
 */
export async function enableTwoFactor({ userId, code, ipAddress }) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !TWO_FACTOR_ELIGIBLE_ROLES.has(user.role)) {
    throw new AppError('Two-factor authentication is only available for OWNER and RECEPTIONIST.', 403, 'FORBIDDEN');
  }
  if (user.twoFactorEnabled) {
    throw new AppError('Two-factor authentication is already enabled.', 409, 'ALREADY_ENABLED');
  }
  if (!user.twoFactorSecret) {
    throw new AppError('Initiate 2FA setup first before verifying a code.', 400, 'SETUP_REQUIRED');
  }

  const base32 = decryptSecret(user.twoFactorSecret, '2FA_ENABLE');
  if (!verifyTotpCode(base32, code)) {
    throw new AppError('Invalid authenticator code. Please check your app clock and try again.', 400, 'INVALID_2FA_CODE');
  }

  const { plainCodes, hashedEntries } = await generateRecoveryCodes(8);

  await prisma.user.update({
    where: { id: user.id },
    data: {
      twoFactorEnabled: true,
      twoFactorRecoveryCodes: hashedEntries,
    },
  });

  await writeAuditLog({
    userId: user.id,
    action: '2FA_ENABLED',
    entity: 'users',
    entityId: user.id,
    ipAddress,
  });

  return {
    twoFactorEnabled: true,
    recoveryCodes: plainCodes,
  };
}

/**
 * Disable 2FA (requires both current password and a valid TOTP code).
 */
export async function disableTwoFactor({ userId, password, code, ipAddress }) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.twoFactorEnabled || !user.twoFactorSecret) {
    throw new AppError('Two-factor authentication is not currently enabled.', 400, 'NOT_ENABLED');
  }

  const passwordOk = await argon2.verify(user.passwordHash, password).catch(() => false);
  if (!passwordOk) {
    throw new AppError('Current password is incorrect.', 401, 'INVALID_CREDENTIALS');
  }

  const base32 = decryptSecret(user.twoFactorSecret, '2FA_DISABLE');
  if (!verifyTotpCode(base32, code)) {
    throw new AppError('Invalid authenticator code.', 400, 'INVALID_2FA_CODE');
  }

  await prisma.user.update({
    where: { id: user.id },
    data: {
      twoFactorEnabled: false,
      twoFactorSecret: null,
      twoFactorRecoveryCodes: Prisma.DbNull,
    },
  });

  await writeAuditLog({
    userId: user.id,
    action: '2FA_DISABLED',
    entity: 'users',
    entityId: user.id,
    ipAddress,
  });

  return { twoFactorEnabled: false };
}
