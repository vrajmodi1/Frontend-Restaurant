import prisma from '../config/db.js';
import { env } from '../config/env.js';
import {
  emitBillRequested,
  emitSessionClosed,
  emitSessionCreated,
  emitSessionTransferred,
  emitSessionValidationFailed,
  emitTableStatus,
  emitWaiterAssigned,
  emitWaiterCall,
  emitWaiterPending,
} from '../config/socket.js';
import { AppError } from '../utils/AppError.js';
import { writeAuditLog } from '../utils/audit.js';
import {
  decryptSecret,
  encryptSecret,
  generateOpaqueToken,
  sha256Hex,
} from '../utils/crypto.js';
import {
  buildAllQrZipBuffer,
  buildPrintableQrSvg,
  buildQrPreviewDataUrl,
} from '../utils/qrCard.js';

/**
 * Returns today's calendar date in Asia/Kolkata (IST) as a UTC-midnight Date for @db.Date queries.
 */
export function getTodayIstSqlDate() {
  const istMs = Date.now() + (5 * 60 + 30) * 60 * 1000;
  const d = new Date(istMs);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0));
}

function buildGuestQrUrl(rawQrToken) {
  const base = env.clientOrigin.replace(/\/+$/, '');
  return `${base}/t/${encodeURIComponent(rawQrToken)}`;
}

async function getRestaurantName() {
  const setting = await prisma.setting.findFirst({
    orderBy: { id: 'asc' },
    select: { restaurantName: true },
  });
  return setting?.restaurantName || 'Spice Courtyard';
}

function deriveTableStatus(table, openSession) {
  if (!table.active) return 'INACTIVE';
  if (openSession) return 'OCCUPIED';
  return 'AVAILABLE';
}

function formatTableForStaff(table, openSession, viewerRole) {
  const status = deriveTableStatus(table, openSession);
  const canSeeGuestPhone = viewerRole === 'OWNER' || viewerRole === 'RECEPTIONIST';

  return {
    id: table.id,
    number: table.number,
    label: table.label,
    seats: table.seats,
    active: table.active,
    status,
    qrVersion: table.qrVersion,
    qrRotatedAt: table.qrRotatedAt,
    createdAt: table.createdAt,
    updatedAt: table.updatedAt,
    currentSession: openSession
      ? {
          id: openSession.id,
          status: openSession.status,
          guestName: openSession.guestName,
          ...(canSeeGuestPhone ? { guestPhone: openSession.guestPhone } : {}),
          waiterId: openSession.waiterId,
          waiterName: openSession.waiter?.name ?? null,
          pendingWaiterAssignment: openSession.waiterId === null,
          openedAt: openSession.createdAt,
        }
      : null,
  };
}

/**
 * Find eligible active waiters marked PRESENT today (IST) and count their open tables.
 * Uses deterministic tie-breaking: fewest open tables first, then lowest user.id.
 */
export async function listEligibleWaiters(tx = prisma) {
  const todayIst = getTodayIstSqlDate();
  const waiters = await tx.user.findMany({
    where: {
      role: 'WAITER',
      active: true,
      attendanceRecords: {
        some: {
          date: todayIst,
          status: 'PRESENT',
        },
      },
    },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      name: true,
      phone: true,
      _count: {
        select: {
          assignedSessions: {
            where: { status: { not: 'CLOSED' } },
          },
        },
      },
    },
  });

  return waiters
    .map((w) => ({
      id: w.id,
      name: w.name,
      openTablesCount: w._count.assignedSessions,
    }))
    .sort((a, b) => a.openTablesCount - b.openTablesCount || a.id - b.id);
}

async function selectBestWaiter(tx) {
  const eligible = await listEligibleWaiters(tx);
  return eligible.length > 0 ? eligible[0] : null;
}

/**
 * Resolve raw QR token safely for authorized QR preview / download.
 * Never logs the returned raw token.
 */
async function ensureDecryptedQrToken(table) {
  if (table.qrTokenEncrypted) {
    return decryptSecret(table.qrTokenEncrypted, 'TABLE_QR_DECRYPT');
  }
  // Legacy safety fallback (if a row lacked an encrypted copy, rotate safely once)
  const rawToken = generateOpaqueToken(32);
  await prisma.diningTable.update({
    where: { id: table.id },
    data: {
      qrToken: sha256Hex(rawToken),
      qrTokenEncrypted: encryptSecret(rawToken),
      qrVersion: { increment: 1 },
      qrRotatedAt: new Date(),
    },
  });
  return rawToken;
}

// ============================================================================
// TABLE MANAGEMENT (OWNER / RECEPTIONIST; WAITER sees own assigned tables)
// ============================================================================

export async function listTables(query, viewer) {
  const where = {};
  if (!query.includeInactive && query.status !== 'INACTIVE') {
    where.active = true;
  }

  const tables = await prisma.diningTable.findMany({
    where,
    orderBy: { number: 'asc' },
    include: {
      sessions: {
        where: { status: { not: 'CLOSED' } },
        take: 1,
        include: {
          waiter: { select: { id: true, name: true } },
        },
      },
    },
  });

  let formatted = tables.map((t) =>
    formatTableForStaff(t, t.sessions[0] || null, viewer.role)
  );

  // WAITER sees only their own assigned occupied tables
  if (viewer.role === 'WAITER') {
    formatted = formatted.filter(
      (t) => t.currentSession && t.currentSession.waiterId === viewer.id
    );
  }

  if (query.status) {
    formatted = formatted.filter((t) => t.status === query.status);
  }
  if (query.pendingWaiterOnly) {
    formatted = formatted.filter((t) => t.currentSession?.pendingWaiterAssignment);
  }
  if (query.search) {
    const q = query.search.toLowerCase();
    formatted = formatted.filter(
      (t) =>
        `table ${t.number}`.includes(q) ||
        String(t.number).includes(q) ||
        (t.label && t.label.toLowerCase().includes(q)) ||
        (t.currentSession?.waiterName &&
          t.currentSession.waiterName.toLowerCase().includes(q))
    );
  }

  return formatted;
}

export async function getTableById(id, viewer) {
  const table = await prisma.diningTable.findUnique({
    where: { id },
    include: {
      sessions: {
        where: { status: { not: 'CLOSED' } },
        take: 1,
        include: { waiter: { select: { id: true, name: true } } },
      },
    },
  });

  if (!table) {
    throw new AppError('Dining table not found.', 404, 'TABLE_NOT_FOUND');
  }

  const openSession = table.sessions[0] || null;
  if (viewer.role === 'WAITER' && (!openSession || openSession.waiterId !== viewer.id)) {
    throw new AppError('You do not have permission to view this table.', 403, 'FORBIDDEN');
  }

  return formatTableForStaff(table, openSession, viewer.role);
}

export async function createTable(data, { userId, ipAddress, io }) {
  const duplicate = await prisma.diningTable.findUnique({ where: { number: data.number } });
  if (duplicate) {
    throw new AppError(`Table ${data.number} already exists.`, 409, 'DUPLICATE_TABLE_NUMBER');
  }

  const rawQrToken = generateOpaqueToken(32);
  const created = await prisma.diningTable.create({
    data: {
      number: data.number,
      label: data.label ?? null,
      seats: data.seats,
      qrToken: sha256Hex(rawQrToken),
      qrTokenEncrypted: encryptSecret(rawQrToken),
      qrVersion: 1,
      qrRotatedAt: new Date(),
      active: true,
    },
  });

  await writeAuditLog({
    userId,
    action: 'TABLE_CREATED',
    entity: 'dining_tables',
    entityId: created.id,
    newValue: {
      number: created.number,
      label: created.label,
      seats: created.seats,
      active: created.active,
    },
    ipAddress,
  });

  emitTableStatus(io, {
    tableId: created.id,
    tableNumber: created.number,
    status: 'AVAILABLE',
    waiterId: null,
    waiterName: null,
  });

  return formatTableForStaff(created, null, 'OWNER');
}

export async function updateTable(id, data, { userId, ipAddress }) {
  const existing = await prisma.diningTable.findUnique({
    where: { id },
    include: {
      sessions: {
        where: { status: { not: 'CLOSED' } },
        take: 1,
        include: { waiter: { select: { id: true, name: true } } },
      },
    },
  });

  if (!existing) {
    throw new AppError('Dining table not found.', 404, 'TABLE_NOT_FOUND');
  }

  if (data.number !== undefined && data.number !== existing.number) {
    const duplicate = await prisma.diningTable.findUnique({ where: { number: data.number } });
    if (duplicate && duplicate.id !== id) {
      throw new AppError(`Table ${data.number} already exists.`, 409, 'DUPLICATE_TABLE_NUMBER');
    }
  }

  const updated = await prisma.diningTable.update({
    where: { id },
    data: {
      ...(data.number !== undefined ? { number: data.number } : {}),
      ...(data.label !== undefined ? { label: data.label } : {}),
      ...(data.seats !== undefined ? { seats: data.seats } : {}),
    },
  });

  await writeAuditLog({
    userId,
    action: 'TABLE_UPDATED',
    entity: 'dining_tables',
    entityId: updated.id,
    oldValue: { number: existing.number, label: existing.label, seats: existing.seats },
    newValue: { number: updated.number, label: updated.label, seats: updated.seats },
    ipAddress,
  });

  return formatTableForStaff(updated, existing.sessions[0] || null, 'OWNER');
}

export async function setTableStatus(id, active, { userId, ipAddress, io }) {
  const result = await prisma.$transaction(async (tx) => {
    const lockedRows = await tx.$queryRaw`
      SELECT id, number, active FROM dining_tables WHERE id = ${id} FOR UPDATE
    `;
    const existing = Array.isArray(lockedRows) ? lockedRows[0] : null;
    if (!existing) {
      throw new AppError('Dining table not found.', 404, 'TABLE_NOT_FOUND');
    }

    if (!active) {
      const openSession = await tx.tableSession.findFirst({
        where: { tableId: id, status: { not: 'CLOSED' } },
      });
      if (openSession) {
        throw new AppError(
          `Cannot deactivate Table ${existing.number} while it has an open guest session.`,
          409,
          'TABLE_OCCUPIED'
        );
      }
    }

    const updated = await tx.diningTable.update({
      where: { id },
      data: { active },
    });

    await tx.auditLog.create({
      data: {
        userId,
        action: active ? 'TABLE_ACTIVATED' : 'TABLE_DEACTIVATED',
        entity: 'dining_tables',
        entityId: String(id),
        oldValue: { active: Boolean(existing.active) },
        newValue: { active: updated.active },
        ipAddress,
      },
    });

    return updated;
  });

  emitTableStatus(io, {
    tableId: result.id,
    tableNumber: result.number,
    status: result.active ? 'AVAILABLE' : 'INACTIVE',
    waiterId: null,
    waiterName: null,
  });

  return formatTableForStaff(result, null, 'OWNER');
}

// ============================================================================
// QR CODE PREVIEW, DOWNLOAD & ROTATION
// ============================================================================

export async function getTableQrPreview(id) {
  const table = await prisma.diningTable.findUnique({ where: { id } });
  if (!table || !table.active) {
    throw new AppError('Active dining table not found.', 404, 'TABLE_NOT_FOUND');
  }
  const restaurantName = await getRestaurantName();
  const rawToken = await ensureDecryptedQrToken(table);
  const qrUrl = buildGuestQrUrl(rawToken);
  const qrDataUrl = await buildQrPreviewDataUrl(qrUrl);

  return {
    tableId: table.id,
    tableNumber: table.number,
    label: table.label,
    seats: table.seats,
    restaurantName,
    qrVersion: table.qrVersion,
    qrRotatedAt: table.qrRotatedAt,
    qrUrl,
    qrDataUrl,
  };
}

export async function getTableQrDownloadSvg(id) {
  const table = await prisma.diningTable.findUnique({ where: { id } });
  if (!table || !table.active) {
    throw new AppError('Active dining table not found.', 404, 'TABLE_NOT_FOUND');
  }
  const restaurantName = await getRestaurantName();
  const rawToken = await ensureDecryptedQrToken(table);
  const qrUrl = buildGuestQrUrl(rawToken);
  const svg = await buildPrintableQrSvg({
    restaurantName,
    tableNumber: table.number,
    label: table.label,
    seats: table.seats,
    qrUrl,
  });

  return {
    filename: `spice-courtyard-table-${String(table.number).padStart(2, '0')}-qr.svg`,
    svg,
  };
}

export async function getAllTablesQrZip() {
  const tables = await prisma.diningTable.findMany({
    where: { active: true },
    orderBy: { number: 'asc' },
  });
  if (tables.length === 0) {
    throw new AppError('No active dining tables found.', 404, 'NO_ACTIVE_TABLES');
  }

  const restaurantName = await getRestaurantName();
  const cards = [];
  for (const table of tables) {
    const rawToken = await ensureDecryptedQrToken(table);
    cards.push({
      restaurantName,
      tableNumber: table.number,
      label: table.label,
      seats: table.seats,
      qrUrl: buildGuestQrUrl(rawToken),
    });
  }

  const buffer = await buildAllQrZipBuffer(cards);
  return {
    filename: 'spice-courtyard-all-table-qr-codes.zip',
    buffer,
  };
}

export async function regenerateTableQr(id, { userId, ipAddress }) {
  const existing = await prisma.diningTable.findUnique({ where: { id } });
  if (!existing || !existing.active) {
    throw new AppError('Active dining table not found.', 404, 'TABLE_NOT_FOUND');
  }

  const rawToken = generateOpaqueToken(32);
  const updated = await prisma.diningTable.update({
    where: { id },
    data: {
      qrToken: sha256Hex(rawToken),
      qrTokenEncrypted: encryptSecret(rawToken),
      qrVersion: { increment: 1 },
      qrRotatedAt: new Date(),
    },
  });

  await writeAuditLog({
    userId,
    action: 'TABLE_QR_REGENERATED',
    entity: 'dining_tables',
    entityId: updated.id,
    oldValue: { qrVersion: existing.qrVersion },
    newValue: { qrVersion: updated.qrVersion, qrRotatedAt: updated.qrRotatedAt.toISOString() },
    ipAddress,
  });

  const restaurantName = await getRestaurantName();
  const qrUrl = buildGuestQrUrl(rawToken);
  const qrDataUrl = await buildQrPreviewDataUrl(qrUrl);

  return {
    tableId: updated.id,
    tableNumber: updated.number,
    label: updated.label,
    seats: updated.seats,
    restaurantName,
    qrVersion: updated.qrVersion,
    qrRotatedAt: updated.qrRotatedAt,
    qrUrl,
    qrDataUrl,
  };
}

// ============================================================================
// GUEST QR VALIDATION & TABLE SESSIONS
// ============================================================================

export async function validateQrToken(rawQrToken, { io, ipAddress } = {}) {
  if (!rawQrToken || typeof rawQrToken !== 'string' || rawQrToken.trim().length < 16) {
    emitSessionValidationFailed(io, { reason: 'malformed_qr', at: new Date().toISOString() });
    throw new AppError('This QR code is invalid or expired.', 404, 'INVALID_QR');
  }

  const qrHash = sha256Hex(rawQrToken.trim());
  const table = await prisma.diningTable.findUnique({
    where: { qrToken: qrHash },
    include: {
      sessions: {
        where: { status: { not: 'CLOSED' } },
        take: 1,
        include: { waiter: { select: { name: true } } },
      },
    },
  });

  if (!table || !table.active) {
    emitSessionValidationFailed(io, {
      reason: table ? 'inactive_table' : 'unknown_or_revoked_qr',
      at: new Date().toISOString(),
    });
    await writeAuditLog({
      action: 'QR_VALIDATION_FAILED',
      entity: 'dining_tables',
      entityId: table ? table.id : null,
      newValue: { reason: table ? 'inactive_table' : 'unknown_or_revoked_qr' },
      ipAddress,
    });
    throw new AppError('This QR code is invalid, revoked, or no longer active.', 404, 'INVALID_QR');
  }

  const restaurantName = await getRestaurantName();
  const openSession = table.sessions[0] || null;

  return {
    valid: true,
    restaurantName,
    tableNumber: table.number,
    tableLabel: table.label,
    seats: table.seats,
    status: openSession ? 'OCCUPIED' : 'AVAILABLE',
    waiterAssigned: Boolean(openSession?.waiterId),
  };
}

/**
 * Open a guest table session (or safely connect if table already has an open session).
 * Uses PostgreSQL row-level `FOR UPDATE` locking + partial UNIQUE index `table_sessions_active_table_id_key`
 * to prevent duplicate open sessions even under concurrent requests.
 */
export async function openGuestSession({ qrToken, guestName, guestPhone, ipAddress, io }) {
  const qrHash = sha256Hex(qrToken.trim());
  const candidateTable = await prisma.diningTable.findUnique({
    where: { qrToken: qrHash },
    select: { id: true, active: true },
  });

  if (!candidateTable || !candidateTable.active) {
    emitSessionValidationFailed(io, { reason: 'invalid_qr_on_open', at: new Date().toISOString() });
    throw new AppError('This QR code is invalid, revoked, or no longer active.', 404, 'INVALID_QR');
  }

  const restaurantName = await getRestaurantName();
  const txResult = await prisma.$transaction(async (tx) => {
    // Lock table row to serialize concurrent check-ins for the same dining table
    const lockedRows = await tx.$queryRaw`
      SELECT id, number, label, seats, active, qr_token
      FROM dining_tables
      WHERE id = ${candidateTable.id}
      FOR UPDATE
    `;
    const table = Array.isArray(lockedRows) ? lockedRows[0] : null;
    if (!table || !table.active || table.qr_token !== qrHash) {
      throw new AppError('This QR code is invalid, revoked, or no longer active.', 404, 'INVALID_QR');
    }

    const existingOpen = await tx.tableSession.findFirst({
      where: { tableId: table.id, status: { not: 'CLOSED' } },
      include: { waiter: { select: { id: true, name: true } } },
    });

    if (existingOpen) {
      // Do NOT create duplicate open session and do NOT leak the existing guest's phone number.
      const phoneMatches = existingOpen.guestPhone === guestPhone;
      return {
        created: false,
        alreadyOccupied: true,
        phoneMatches,
        table,
        session: existingOpen,
        rawSessionToken: null,
        assignedWaiter: existingOpen.waiter || null,
      };
    }

    // Atomic least-loaded present waiter assignment
    const bestWaiter = await selectBestWaiter(tx);
    const rawSessionToken = generateOpaqueToken(32);

    const createdSession = await tx.tableSession.create({
      data: {
        tableId: table.id,
        waiterId: bestWaiter ? bestWaiter.id : null,
        guestName,
        guestPhone,
        sessionTokenHash: sha256Hex(rawSessionToken),
        status: 'OPEN',
      },
      include: { waiter: { select: { id: true, name: true } } },
    });

    await tx.auditLog.create({
      data: {
        action: 'SESSION_OPENED',
        entity: 'table_sessions',
        entityId: String(createdSession.id),
        newValue: {
          tableId: table.id,
          tableNumber: table.number,
          waiterId: bestWaiter ? bestWaiter.id : null,
          pendingWaiterAssignment: !bestWaiter,
        },
        ipAddress,
      },
    });

    if (bestWaiter) {
      await tx.auditLog.create({
        data: {
          action: 'WAITER_ASSIGNED',
          entity: 'table_sessions',
          entityId: String(createdSession.id),
          newValue: {
            tableNumber: table.number,
            waiterId: bestWaiter.id,
            waiterName: bestWaiter.name,
            assignmentMode: 'auto_least_loaded',
            openTablesBefore: bestWaiter.openTablesCount,
          },
          ipAddress,
        },
      });
    } else {
      await tx.auditLog.create({
        data: {
          action: 'WAITER_ASSIGNMENT_PENDING',
          entity: 'table_sessions',
          entityId: String(createdSession.id),
          newValue: {
            tableNumber: table.number,
            reason: 'no_eligible_present_waiter',
          },
          ipAddress,
        },
      });
    }

    return {
      created: true,
      alreadyOccupied: false,
      phoneMatches: true,
      table,
      session: createdSession,
      rawSessionToken,
      assignedWaiter: bestWaiter,
    };
  });

  if (txResult.created) {
    const safeEvent = {
      sessionId: txResult.session.id,
      tableId: txResult.table.id,
      tableNumber: txResult.table.number,
      status: 'OCCUPIED',
      waiterId: txResult.assignedWaiter?.id ?? null,
      waiterName: txResult.assignedWaiter?.name ?? null,
      pendingWaiterAssignment: !txResult.assignedWaiter,
      openedAt: txResult.session.createdAt,
    };
    emitSessionCreated(io, safeEvent);
    emitTableStatus(io, {
      tableId: txResult.table.id,
      tableNumber: txResult.table.number,
      status: 'OCCUPIED',
      waiterId: txResult.assignedWaiter?.id ?? null,
      waiterName: txResult.assignedWaiter?.name ?? null,
    });
    if (txResult.assignedWaiter) {
      emitWaiterAssigned(io, safeEvent);
    } else {
      emitWaiterPending(io, safeEvent);
    }
  }

  return {
    restaurantName,
    created: txResult.created,
    alreadyOccupied: txResult.alreadyOccupied,
    sessionToken: txResult.rawSessionToken,
    session: {
      tableNumber: txResult.table.number,
      tableLabel: txResult.table.label,
      seats: txResult.table.seats,
      status: txResult.session.status,
      waiterName: txResult.assignedWaiter?.name ?? null,
      pendingWaiterAssignment: !txResult.assignedWaiter,
      openedAt: txResult.session.createdAt,
      ...(txResult.created ? { guestName: txResult.session.guestName } : {}),
    },
  };
}

export async function getCurrentGuestSession(rawSessionToken, { io } = {}) {
  if (!rawSessionToken || typeof rawSessionToken !== 'string' || rawSessionToken.trim().length < 16) {
    throw new AppError('Valid session token is required.', 401, 'SESSION_INVALID');
  }

  const sessionHash = sha256Hex(rawSessionToken.trim());
  const session = await prisma.tableSession.findUnique({
    where: { sessionTokenHash: sessionHash },
    include: {
      table: { select: { number: true, label: true, seats: true, active: true } },
      waiter: { select: { name: true } },
    },
  });

  if (!session) {
    emitSessionValidationFailed(io, { reason: 'unknown_session_token', at: new Date().toISOString() });
    throw new AppError('Invalid guest session token.', 401, 'SESSION_INVALID');
  }

  if (session.status === 'CLOSED') {
    throw new AppError(
      'This table session has been closed. Please scan the table QR code again for a new visit.',
      401,
      'SESSION_CLOSED'
    );
  }

  const restaurantName = await getRestaurantName();
  return {
    restaurantName,
    session: {
      tableNumber: session.table.number,
      tableLabel: session.table.label,
      seats: session.table.seats,
      status: session.status,
      guestName: session.guestName,
      waiterName: session.waiter?.name ?? null,
      pendingWaiterAssignment: !session.waiterId,
      openedAt: session.createdAt,
    },
  };
}

export async function assignWaiterToSession(sessionId, waiterId, { actor, ipAddress, io }) {
  const result = await prisma.$transaction(async (tx) => {
    const session = await tx.tableSession.findUnique({
      where: { id: sessionId },
      include: {
        table: { select: { id: true, number: true } },
        waiter: { select: { id: true, name: true } },
      },
    });
    if (!session) {
      throw new AppError('Table session not found.', 404, 'SESSION_NOT_FOUND');
    }
    if (session.status === 'CLOSED') {
      throw new AppError('Cannot assign a waiter to a closed session.', 409, 'SESSION_CLOSED');
    }

    const todayIst = getTodayIstSqlDate();
    const waiter = await tx.user.findUnique({
      where: { id: waiterId },
      include: {
        attendanceRecords: {
          where: { date: todayIst, status: 'PRESENT' },
          take: 1,
        },
      },
    });

    if (
      !waiter ||
      waiter.role !== 'WAITER' ||
      !waiter.active ||
      waiter.attendanceRecords.length === 0
    ) {
      throw new AppError(
        'Selected waiter is inactive or not marked PRESENT today.',
        400,
        'WAITER_NOT_ELIGIBLE'
      );
    }

    const updated = await tx.tableSession.update({
      where: { id: sessionId },
      data: { waiterId: waiter.id },
      include: {
        table: { select: { id: true, number: true } },
        waiter: { select: { id: true, name: true } },
      },
    });

    await tx.auditLog.create({
      data: {
        userId: actor.id,
        action: 'WAITER_ASSIGNED',
        entity: 'table_sessions',
        entityId: String(sessionId),
        oldValue: { waiterId: session.waiterId, waiterName: session.waiter?.name ?? null },
        newValue: {
          waiterId: waiter.id,
          waiterName: waiter.name,
          assignmentMode: 'manual',
          tableNumber: session.table.number,
        },
        ipAddress,
      },
    });

    return updated;
  });

  emitWaiterAssigned(io, {
    sessionId: result.id,
    tableId: result.table.id,
    tableNumber: result.table.number,
    waiterId: result.waiter.id,
    waiterName: result.waiter.name,
    pendingWaiterAssignment: false,
  });
  emitTableStatus(io, {
    tableId: result.table.id,
    tableNumber: result.table.number,
    status: 'OCCUPIED',
    waiterId: result.waiter.id,
    waiterName: result.waiter.name,
  });

  return {
    sessionId: result.id,
    tableId: result.table.id,
    tableNumber: result.table.number,
    waiterId: result.waiter.id,
    waiterName: result.waiter.name,
  };
}

const ACTIVE_ORDER_STATUSES = ['PENDING_APPROVAL', 'WAITING', 'PREPARING', 'READY'];

export async function closeTableSession(sessionId, { rotateQr = false, actor, ipAddress, io }) {
  const result = await prisma.$transaction(async (tx) => {
    const lockedRows = await tx.$queryRaw`
      SELECT id, status, table_id, waiter_id FROM table_sessions WHERE id = ${sessionId} FOR UPDATE
    `;
    const locked = Array.isArray(lockedRows) ? lockedRows[0] : null;
    if (!locked) {
      throw new AppError('Table session not found.', 404, 'SESSION_NOT_FOUND');
    }

    // RBAC / ownership: only OWNER, RECEPTIONIST, or the assigned WAITER can close
    if (!['OWNER', 'RECEPTIONIST', 'WAITER'].includes(actor.role)) {
      throw new AppError('You do not have permission to close sessions.', 403, 'FORBIDDEN');
    }
    if (actor.role === 'WAITER' && locked.waiter_id !== actor.id) {
      throw new AppError('You can only close sessions assigned to you.', 403, 'FORBIDDEN');
    }
    if (locked.status === 'CLOSED') {
      throw new AppError('This session is already closed.', 409, 'SESSION_ALREADY_CLOSED');
    }

    const session = await tx.tableSession.findUnique({
      where: { id: sessionId },
      include: {
        table: { select: { id: true, number: true, qrVersion: true } },
        bill: { select: { id: true, status: true, billNumber: true } },
        orders: {
          where: { status: { not: 'CANCELLED' } },
          select: { id: true, status: true },
        },
      },
    });

    // Block closing while any order is still pending approval, waiting, preparing, or ready
    const activeOrders = session.orders.filter((o) => ACTIVE_ORDER_STATUSES.includes(o.status));
    if (activeOrders.length > 0) {
      const counts = activeOrders.reduce((acc, o) => {
        acc[o.status] = (acc[o.status] || 0) + 1;
        return acc;
      }, {});
      const breakdown = Object.entries(counts)
        .map(([status, count]) => `${count} ${status}`)
        .join(', ');
      throw new AppError(
        `Cannot close Table ${session.table.number} while ${activeOrders.length} active order(s) remain open (${breakdown}). Complete or cancel them first.`,
        409,
        'ACTIVE_ORDERS'
      );
    }

    // Block closing while a bill is unpaid
    if (session.bill && session.bill.status === 'PENDING') {
      throw new AppError(
        `Cannot close Table ${session.table.number} while Bill ${session.bill.billNumber} is unpaid.`,
        409,
        'UNPAID_BILL'
      );
    }

    // Block closing when SERVED orders lack a PAID bill (no bill OR cancelled bill)
    const servedOrders = session.orders.filter((o) => o.status === 'SERVED');
    if (servedOrders.length > 0) {
      if (!session.bill) {
        throw new AppError(
          `Cannot close Table ${session.table.number} while served orders have not been billed and paid.`,
          409,
          'UNPAID_BILL'
        );
      }
      if (session.bill.status === 'CANCELLED') {
        throw new AppError(
          `Cannot close Table ${session.table.number} while served orders only have a cancelled bill (${session.bill.billNumber}). Generate a new bill and collect payment first.`,
          409,
          'UNPAID_BILL'
        );
      }
    }

    const closed = await tx.tableSession.update({
      where: { id: sessionId },
      data: {
        status: 'CLOSED',
        closedById: actor.id,
        closedAt: new Date(),
      },
    });

    if (rotateQr) {
      const nextRaw = generateOpaqueToken(32);
      await tx.diningTable.update({
        where: { id: session.tableId },
        data: {
          qrToken: sha256Hex(nextRaw),
          qrTokenEncrypted: encryptSecret(nextRaw),
          qrVersion: { increment: 1 },
          qrRotatedAt: new Date(),
        },
      });
    }

    await tx.auditLog.create({
      data: {
        userId: actor.id,
        action: 'SESSION_CLOSED',
        entity: 'table_sessions',
        entityId: String(sessionId),
        oldValue: { status: session.status },
        newValue: {
          status: 'CLOSED',
          tableNumber: session.table.number,
          qrRotated: rotateQr,
        },
        ipAddress,
      },
    });

    return { closed, table: session.table, waiterId: session.waiterId };
  });

  emitSessionClosed(io, {
    sessionId: result.closed.id,
    tableId: result.table.id,
    tableNumber: result.table.number,
    waiterId: result.waiterId,
    status: 'CLOSED',
  });
  emitTableStatus(io, {
    tableId: result.table.id,
    tableNumber: result.table.number,
    status: 'AVAILABLE',
    waiterId: null,
    waiterName: null,
  });

  return {
    sessionId: result.closed.id,
    tableId: result.table.id,
    tableNumber: result.table.number,
    status: 'CLOSED',
    closedAt: result.closed.closedAt,
    qrRotated: rotateQr,
  };
}

/**
 * Guest "Call Waiter" alert — emits targeted Socket.IO event & logs to audit_logs.
 */
export async function callWaiterForSession(rawSessionToken, note, { ipAddress, io }) {
  if (!rawSessionToken || typeof rawSessionToken !== 'string' || rawSessionToken.trim().length < 16) {
    throw new AppError('Valid session token is required.', 401, 'SESSION_INVALID');
  }

  const sessionHash = sha256Hex(rawSessionToken.trim());
  const session = await prisma.tableSession.findUnique({
    where: { sessionTokenHash: sessionHash },
    include: {
      table: { select: { id: true, number: true } },
      waiter: { select: { id: true, name: true } },
    },
  });

  if (!session) {
    throw new AppError('Invalid guest session token.', 401, 'SESSION_INVALID');
  }
  if (session.status === 'CLOSED') {
    throw new AppError('This table session has been closed.', 401, 'SESSION_CLOSED');
  }

  const cleanNote = note ? String(note).trim().slice(0, 200) : null;
  await writeAuditLog({
    action: 'WAITER_CALLED',
    entity: 'table_sessions',
    entityId: String(session.id),
    newValue: {
      tableNumber: session.table.number,
      waiterId: session.waiterId,
      note: cleanNote,
    },
    ipAddress,
  });

  emitWaiterCall(io, {
    sessionId: session.id,
    tableId: session.table.id,
    tableNumber: session.table.number,
    waiterId: session.waiterId,
    waiterName: session.waiter?.name ?? null,
    note: cleanNote,
    at: new Date().toISOString(),
  });

  return {
    called: true,
    tableNumber: session.table.number,
    waiterName: session.waiter?.name ?? null,
  };
}

/**
 * Guest "Request Bill" action — moves session OPEN -> BILL_REQUESTED & notifies staff.
 */
export async function requestBillForSession(rawSessionToken, { ipAddress, io }) {
  if (!rawSessionToken || typeof rawSessionToken !== 'string' || rawSessionToken.trim().length < 16) {
    throw new AppError('Valid session token is required.', 401, 'SESSION_INVALID');
  }

  const sessionHash = sha256Hex(rawSessionToken.trim());
  const session = await prisma.tableSession.findUnique({
    where: { sessionTokenHash: sessionHash },
    include: {
      table: { select: { id: true, number: true } },
      waiter: { select: { id: true, name: true } },
    },
  });

  if (!session) {
    throw new AppError('Invalid guest session token.', 401, 'SESSION_INVALID');
  }
  if (session.status === 'CLOSED') {
    throw new AppError('This table session has been closed.', 401, 'SESSION_CLOSED');
  }

  const updated =
    session.status === 'BILL_REQUESTED'
      ? session
      : await prisma.tableSession.update({
          where: { id: session.id },
          data: { status: 'BILL_REQUESTED' },
          include: {
            table: { select: { id: true, number: true } },
            waiter: { select: { id: true, name: true } },
          },
        });

  if (session.status !== 'BILL_REQUESTED') {
    await writeAuditLog({
      action: 'BILL_REQUESTED',
      entity: 'table_sessions',
      entityId: String(session.id),
      oldValue: { status: session.status },
      newValue: { status: 'BILL_REQUESTED', tableNumber: session.table.number },
      ipAddress,
    });
  }

  emitBillRequested(io, {
    sessionId: updated.id,
    tableId: updated.table.id,
    tableNumber: updated.table.number,
    waiterId: updated.waiterId,
    waiterName: updated.waiter?.name ?? null,
    status: 'BILL_REQUESTED',
    at: new Date().toISOString(),
  });

  return {
    requested: true,
    status: 'BILL_REQUESTED',
    tableNumber: updated.table.number,
    waiterName: updated.waiter?.name ?? null,
  };
}

/**
 * Safely transfer an active guest session from its current table to an available active table.
 * Locks both rows with FOR UPDATE; preserves all orders, bills, payments, and session token.
 */
export async function transferTableSession(
  sessionId,
  targetTableId,
  { reason = null, actor, ipAddress, io }
) {
  let result;
  try {
    result = await prisma.$transaction(async (tx) => {
      const lockedSessionRows = await tx.$queryRaw`
        SELECT id, table_id, status, waiter_id FROM table_sessions WHERE id = ${sessionId} FOR UPDATE
      `;
      const lockedSession = Array.isArray(lockedSessionRows) ? lockedSessionRows[0] : null;
      if (!lockedSession) {
        throw new AppError('Table session not found.', 404, 'SESSION_NOT_FOUND');
      }
      if (lockedSession.status === 'CLOSED') {
        throw new AppError('Cannot transfer a closed session.', 409, 'SESSION_CLOSED');
      }
      if (lockedSession.table_id === targetTableId) {
        throw new AppError('Session is already seated at that table.', 400, 'SAME_TABLE');
      }

      // Lock both tables in deterministic ID order to avoid deadlocks
      const [firstId, secondId] =
        lockedSession.table_id < targetTableId
          ? [lockedSession.table_id, targetTableId]
          : [targetTableId, lockedSession.table_id];
      await tx.$queryRaw`
        SELECT id FROM dining_tables WHERE id IN (${firstId}, ${secondId}) ORDER BY id FOR UPDATE
      `;

      const [sourceTable, targetTable, targetOpen] = await Promise.all([
        tx.diningTable.findUnique({ where: { id: lockedSession.table_id }, select: { id: true, number: true } }),
        tx.diningTable.findUnique({ where: { id: targetTableId }, select: { id: true, number: true, active: true } }),
        tx.tableSession.findFirst({ where: { tableId: targetTableId, status: { not: 'CLOSED' } }, select: { id: true } }),
      ]);

      if (!targetTable) {
        throw new AppError('Target table not found.', 404, 'TABLE_NOT_FOUND');
      }
      if (!targetTable.active) {
        throw new AppError(`Table ${targetTable.number} is inactive and cannot accept guests.`, 409, 'TABLE_INACTIVE');
      }
      if (targetOpen) {
        throw new AppError(
          `Table ${targetTable.number} is already occupied.`,
          409,
          'TARGET_TABLE_OCCUPIED'
        );
      }

      const updated = await tx.tableSession.update({
        where: { id: sessionId },
        data: { tableId: targetTable.id },
        include: {
          waiter: { select: { id: true, name: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          userId: actor.id,
          action: 'SESSION_TRANSFERRED',
          entity: 'table_sessions',
          entityId: String(sessionId),
          oldValue: { tableId: sourceTable.id, tableNumber: sourceTable.number },
          newValue: {
            tableId: targetTable.id,
            tableNumber: targetTable.number,
            reason: reason ? reason.trim() : null,
          },
          ipAddress,
        },
      });

      return { session: updated, sourceTable, targetTable };
    });
  } catch (err) {
    if (err?.code === 'P2002') {
      throw new AppError('Target table already has an active session.', 409, 'TARGET_TABLE_OCCUPIED');
    }
    throw err;
  }

  emitTableStatus(io, {
    tableId: result.sourceTable.id,
    tableNumber: result.sourceTable.number,
    status: 'AVAILABLE',
    waiterId: null,
    waiterName: null,
  });
  emitTableStatus(io, {
    tableId: result.targetTable.id,
    tableNumber: result.targetTable.number,
    status: 'OCCUPIED',
    waiterId: result.session.waiterId,
    waiterName: result.session.waiter?.name ?? null,
  });
  emitSessionTransferred(io, {
    sessionId: result.session.id,
    fromTableId: result.sourceTable.id,
    fromTableNumber: result.sourceTable.number,
    toTableId: result.targetTable.id,
    toTableNumber: result.targetTable.number,
    waiterId: result.session.waiterId,
    waiterName: result.session.waiter?.name ?? null,
    at: new Date().toISOString(),
  });

  return {
    sessionId: result.session.id,
    fromTableNumber: result.sourceTable.number,
    toTableNumber: result.targetTable.number,
    tableId: result.targetTable.id,
    waiterName: result.session.waiter?.name ?? null,
  };
}

