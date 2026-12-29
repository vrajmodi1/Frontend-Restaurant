import prisma from '../config/db.js';
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';
import { getClientIp, writeAuditLog } from '../utils/audit.js';
import { verifyAccessToken } from '../utils/tokens.js';

const IDLE_TIMEOUT_MS = () => env.idleTimeoutMinutes * 60 * 1000;

/**
 * Strip all sensitive fields before attaching user to `req.user` or returning JSON.
 */
export function toSafeUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role,
    active: user.active,
    twoFactorEnabled: user.twoFactorEnabled,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
  };
}

/**
 * Authenticate staff requests via short-lived Bearer JWT.
 * Always re-checks user status, role, lock status, session family revocation & idle expiry in PostgreSQL.
 */
export async function authenticate(req, _res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      throw new AppError('Authentication required.', 401, 'AUTH_REQUIRED');
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      throw new AppError('Authentication required.', 401, 'AUTH_REQUIRED');
    }

    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch (jwtErr) {
      if (jwtErr.name === 'TokenExpiredError') {
        throw new AppError('Access token expired.', 401, 'TOKEN_EXPIRED');
      }
      throw new AppError('Invalid access token.', 401, 'TOKEN_INVALID');
    }

    const userId = Number(payload.sub);
    if (!Number.isInteger(userId) || userId <= 0) {
      throw new AppError('Invalid access token.', 401, 'TOKEN_INVALID');
    }

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.active || (user.employmentStatus && user.employmentStatus !== 'ACTIVE')) {
      throw new AppError('Account is unavailable or inactive.', 401, 'ACCOUNT_INACTIVE');
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new AppError('Account is temporarily locked.', 423, 'ACCOUNT_LOCKED');
    }

    // Verify the session family still has a live, unrevoked, non-idle refresh token
    // so logout or token reuse immediately invalidates access tokens server-side.
    if (payload.fid) {
      const activeFamilyToken = await prisma.refreshToken.findFirst({
        where: {
          userId: user.id,
          familyId: String(payload.fid),
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        orderBy: { lastActivityAt: 'desc' },
      });

      if (!activeFamilyToken) {
        throw new AppError('Session has been revoked or expired.', 401, 'SESSION_REVOKED');
      }

      if (Date.now() - activeFamilyToken.lastActivityAt.getTime() > IDLE_TIMEOUT_MS()) {
        await prisma.refreshToken.updateMany({
          where: { familyId: String(payload.fid), revokedAt: null },
          data: { revokedAt: new Date() },
        });
        throw new AppError('Session expired due to inactivity.', 401, 'SESSION_IDLE_EXPIRED');
      }

      // Throttled activity heartbeat (update at most once per 60s)
      if (Date.now() - activeFamilyToken.lastActivityAt.getTime() > 60 * 1000) {
        const now = new Date();
        await Promise.all([
          prisma.refreshToken.update({
            where: { id: activeFamilyToken.id },
            data: { lastActivityAt: now },
          }),
          prisma.user.update({
            where: { id: user.id },
            data: { lastActivityAt: now },
          }),
        ]);
      }
    }

    req.user = toSafeUser(user);
    req.sessionFamilyId = payload.fid || null;
    return next();
  } catch (err) {
    return next(err);
  }
}

/**
 * Authorize only listed staff roles (strictly server-side using DB role).
 * @param {...('OWNER'|'RECEPTIONIST'|'CHEF'|'WAITER')} allowedRoles
 */
export function requireRole(...allowedRoles) {
  return async (req, _res, next) => {
    if (!req.user) {
      return next(new AppError('Authentication required.', 401, 'AUTH_REQUIRED'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      await writeAuditLog({
        userId: req.user.id,
        action: 'UNAUTHORIZED_ACCESS_ATTEMPT',
        entity: 'auth',
        entityId: req.originalUrl,
        newValue: {
          method: req.method,
          role: req.user.role,
          requiredRoles: allowedRoles,
        },
        ipAddress: getClientIp(req),
      });
      return next(new AppError('You do not have permission to perform this action.', 403, 'FORBIDDEN'));
    }
    return next();
  };
}

/**
 * Ownership guard: allows OWNER or the staff member whose ID matches `req.params[paramName]`.
 * Prevents horizontal privilege escalation (e.g., Waiter A reading Waiter B's tables).
 * @param {string} paramName
 */
export function requireOwnerOrSelf(paramName) {
  return async (req, _res, next) => {
    if (!req.user) {
      return next(new AppError('Authentication required.', 401, 'AUTH_REQUIRED'));
    }
    const targetId = Number(req.params[paramName]);
    if (req.user.role === 'OWNER' || req.user.id === targetId) {
      return next();
    }
    await writeAuditLog({
      userId: req.user.id,
      action: 'UNAUTHORIZED_OWNERSHIP_ATTEMPT',
      entity: 'auth',
      entityId: String(req.params[paramName] || ''),
      newValue: { method: req.method, path: req.originalUrl, role: req.user.role },
      ipAddress: getClientIp(req),
    });
    return next(new AppError('You do not have permission to access this resource.', 403, 'FORBIDDEN'));
  };
}

