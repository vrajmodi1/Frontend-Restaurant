import { Server } from 'socket.io';
import prisma from './db.js';
import { env } from './env.js';
import { sha256Hex } from '../utils/crypto.js';
import { isSessionIdleExpired, verifyAccessToken } from '../utils/tokens.js';

/**
 * Initialize Socket.IO with strict server-side authentication & room scoping.
 *
 * - Staff clients must pass `{ auth: { token: '<JWT access token>' } }`
 *   and are placed ONLY in rooms permitted by their DB-verified role.
 * - Guest clients must pass `{ auth: { sessionToken: '<opaque session token>' } }`
 *   and are placed ONLY in their own `session:<id>` room (zero staff rooms, zero PII broadcasts).
 * - Unauthenticated or invalid connections are rejected during the handshake.
 */
export function initSocketServer(httpServer) {
  const io = new Server(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (!origin || env.clientOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(new Error('Origin not allowed by Socket.IO CORS'), false);
      },
      credentials: true,
      methods: ['GET', 'POST'],
    },
  });

  io.use(async (socket, next) => {
    try {
      const staffToken = socket.handshake.auth?.token;
      const guestSessionToken = socket.handshake.auth?.sessionToken;

      if (staffToken && typeof staffToken === 'string') {
        const payload = verifyAccessToken(staffToken);
        const userId = Number(payload.sub);
        if (!Number.isInteger(userId) || userId <= 0) {
          return next(new Error('UNAUTHORIZED'));
        }
        const user = await prisma.user.findUnique({ where: { id: userId } });
        if (!user || !user.active || (user.employmentStatus && user.employmentStatus !== 'ACTIVE') || (user.lockedUntil && user.lockedUntil > new Date())) {
          return next(new Error('UNAUTHORIZED'));
        }

        if (payload.fid) {
          const liveToken = await prisma.refreshToken.findFirst({
            where: {
              userId: user.id,
              familyId: String(payload.fid),
              revokedAt: null,
              expiresAt: { gt: new Date() },
            },
            orderBy: { lastActivityAt: 'desc' },
          });
          if (!liveToken) {
            return next(new Error('SESSION_REVOKED'));
          }
          if (isSessionIdleExpired(liveToken.lastActivityAt)) {
            return next(new Error('SESSION_IDLE_EXPIRED'));
          }
        }

        socket.data.principal = {
          kind: 'staff',
          userId: user.id,
          role: user.role,
          name: user.name,
        };
        return next();
      }

      if (guestSessionToken && typeof guestSessionToken === 'string') {
        const sessionHash = sha256Hex(guestSessionToken);
        const session = await prisma.tableSession.findUnique({
          where: { sessionTokenHash: sessionHash },
          select: { id: true, tableId: true, status: true },
        });
        if (!session || session.status === 'CLOSED') {
          return next(new Error('SESSION_INVALID'));
        }
        socket.data.principal = {
          kind: 'guest',
          sessionId: session.id,
          tableId: session.tableId,
        };
        return next();
      }

      return next(new Error('AUTH_REQUIRED'));
    } catch {
      return next(new Error('UNAUTHORIZED'));
    }
  });

  io.on('connection', (socket) => {
    const p = socket.data.principal;

    if (p?.kind === 'staff') {
      socket.join(`role:${p.role}`);
      socket.join(`user:${p.userId}`);
      if (p.role === 'OWNER') {
        // Owner can observe operational alerts across roles
        socket.join('role:RECEPTIONIST');
        socket.join('role:CHEF');
        socket.join('role:WAITER');
      }
      if (env.nodeEnv === 'development') {
        console.log(`[socket] Staff connected: ${socket.id} (${p.role})`);
      }
    } else if (p?.kind === 'guest') {
      socket.join(`session:${p.sessionId}`);
      if (env.nodeEnv === 'development') {
        console.log(`[socket] Guest connected: ${socket.id} (session ${p.sessionId})`);
      }
    }

    socket.on('disconnect', () => {
      if (env.nodeEnv === 'development') {
        console.log(`[socket] Disconnected: ${socket.id}`);
      }
    });
  });

  return io;
}

// Safe room-targeted emitters (never broadcast private guest phone numbers!)

export function emitTableStatus(io, payload) {
  if (!io) return;
  io.to('role:RECEPTIONIST').to('role:OWNER').to('role:WAITER').emit('table:status', payload);
}

export function emitSessionCreated(io, payload) {
  if (!io) return;
  let target = io.to('role:RECEPTIONIST').to('role:OWNER');
  if (payload.waiterId) {
    target = target.to(`user:${payload.waiterId}`);
  }
  target.emit('session:created', payload);
}

export function emitWaiterAssigned(io, payload) {
  if (!io) return;
  let target = io.to('role:RECEPTIONIST').to('role:OWNER');
  if (payload.waiterId) {
    target = target.to(`user:${payload.waiterId}`);
  }
  target.emit('waiter:assigned', payload);
  if (payload.sessionId) {
    io.to(`session:${payload.sessionId}`).emit('waiter:assigned', {
      sessionId: payload.sessionId,
      tableNumber: payload.tableNumber,
      waiterName: payload.waiterName,
    });
  }
}

export function emitWaiterPending(io, payload) {
  if (!io) return;
  io.to('role:RECEPTIONIST').to('role:OWNER').emit('waiter:assignment_pending', payload);
}

export function emitSessionClosed(io, payload) {
  if (!io) return;
  let target = io.to('role:RECEPTIONIST').to('role:OWNER');
  if (payload.waiterId) {
    target = target.to(`user:${payload.waiterId}`);
  }
  target.emit('session:closed', payload);
  io.to(`session:${payload.sessionId}`).emit('session:closed', {
    sessionId: payload.sessionId,
    tableNumber: payload.tableNumber,
    status: 'CLOSED',
  });
}

export function emitSessionValidationFailed(io, payload) {
  if (!io) return;
  io.to('role:RECEPTIONIST').to('role:OWNER').emit('session:validation_failed', payload);
}

// Phase 5 order lifecycle emitters (strictly room-scoped, no private guest phone broadcasts)

function orderStaffTarget(io, payload, { includeChef = false } = {}) {
  let target = io.to('role:RECEPTIONIST').to('role:OWNER');
  if (includeChef) {
    target = target.to('role:CHEF');
  }
  if (payload.waiterId) {
    target = target.to(`user:${payload.waiterId}`);
  }
  if (payload.sessionId) {
    target = target.to(`session:${payload.sessionId}`);
  }
  return target;
}

export function emitOrderCreated(io, payload) {
  if (!io) return;
  const includeChef = payload.status === 'WAITING';
  orderStaffTarget(io, payload, { includeChef }).emit('order:created', payload);
}

export function emitOrderApproved(io, payload) {
  if (!io) return;
  orderStaffTarget(io, payload, { includeChef: true }).emit('order:approved', payload);
}

export function emitOrderStatusChanged(io, payload) {
  if (!io) return;
  orderStaffTarget(io, payload, { includeChef: true }).emit('order:status_changed', payload);
}

export function emitOrderCancelled(io, payload) {
  if (!io) return;
  const includeChef = payload.previousStatus !== 'PENDING_APPROVAL';
  orderStaffTarget(io, payload, { includeChef }).emit('order:cancelled', payload);
}

export function emitOrderReady(io, payload) {
  if (!io) return;
  orderStaffTarget(io, payload, { includeChef: true }).emit('order:ready', payload);
}

export function emitWaiterCall(io, payload) {
  if (!io) return;
  let target = io.to('role:RECEPTIONIST').to('role:OWNER');
  if (payload.waiterId) {
    target = target.to(`user:${payload.waiterId}`);
  }
  target.emit('waiter:call', payload);
}

export function emitBillRequested(io, payload) {
  if (!io) return;
  let target = io.to('role:RECEPTIONIST').to('role:OWNER');
  if (payload.waiterId) {
    target = target.to(`user:${payload.waiterId}`);
  }
  if (payload.sessionId) {
    target = target.to(`session:${payload.sessionId}`);
  }
  target.emit('bill:requested', payload);
}

// Phase 7 billing, payment & feedback emitters (room-scoped, zero sensitive leak)

function billTarget(io, payload) {
  let target = io.to('role:RECEPTIONIST').to('role:OWNER');
  if (payload.waiterId) {
    target = target.to(`user:${payload.waiterId}`);
  }
  if (payload.sessionId) {
    target = target.to(`session:${payload.sessionId}`);
  }
  return target;
}

export function emitBillGenerated(io, payload) {
  if (!io) return;
  billTarget(io, payload).emit('bill:generated', payload);
}

export function emitPaymentReceived(io, payload) {
  if (!io) return;
  billTarget(io, payload).emit('payment:received', payload);
}

export function emitBillPaid(io, payload) {
  if (!io) return;
  billTarget(io, payload).emit('bill:paid', payload);
}

export function emitFeedbackSubmitted(io, payload) {
  if (!io) return;
  io.to('role:RECEPTIONIST').to('role:OWNER').emit('feedback:submitted', payload);
}

// Phase 8 attendance & table transfer emitters (strictly room-scoped)

export function emitAttendanceUpdated(io, payload) {
  if (!io) return;
  let target = io.to('role:RECEPTIONIST').to('role:OWNER');
  if (payload.userId) {
    target = target.to(`user:${payload.userId}`);
  }
  target.emit('attendance:updated', payload);
}

export function emitSessionTransferred(io, payload) {
  if (!io) return;
  let target = io.to('role:RECEPTIONIST').to('role:OWNER');
  if (payload.waiterId) {
    target = target.to(`user:${payload.waiterId}`);
  }
  if (payload.sessionId) {
    target = target.to(`session:${payload.sessionId}`);
  }
  target.emit('session:transferred', payload);
}

