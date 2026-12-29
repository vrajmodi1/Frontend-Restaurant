import prisma from '../config/db.js';
import { emitAttendanceUpdated } from '../config/socket.js';
import { AppError } from '../utils/AppError.js';
import { writeAuditLog } from '../utils/audit.js';

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

export function formatSqlDate(dateObj) {
  const y = dateObj.getUTCFullYear();
  const m = String(dateObj.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTodayIstDateString() {
  return formatSqlDate(new Date(Date.now() + IST_OFFSET_MS));
}

export function parseIstDateToSqlDate(dateStr) {
  const str = dateStr || getTodayIstDateString();
  const [y, m, d] = str.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 0, 0, 0));
}

export function getCurrentIstMonthString() {
  return getTodayIstDateString().slice(0, 7);
}

export function getIstMonthBounds(monthStr) {
  const mStr = monthStr || getCurrentIstMonthString();
  const [y, m] = mStr.split('-').map(Number);
  const start = new Date(Date.UTC(y, m - 1, 1, 0, 0, 0));
  const end = new Date(Date.UTC(y, m, 0, 0, 0, 0)); // Last calendar day of month
  const daysInMonth = end.getUTCDate();
  return { month: mStr, start, end, daysInMonth };
}

/**
 * Parses either `HH:mm` / `HH:mm:ss` (interpreted in Asia/Kolkata on `dateStr`)
 * or a full ISO-8601 datetime string into a UTC Date.
 */
export function parseAttendanceTimestamp(raw, dateStr) {
  if (raw === undefined || raw === null || raw === '') return null;
  if (/^\d{2}:\d{2}(:\d{2})?$/.test(raw)) {
    const parts = raw.split(':').map(Number);
    const [hh, mm, ss = 0] = parts;
    if (hh > 23 || mm > 59 || ss > 59) {
      throw new AppError('Invalid time value. Hours must be 00–23 and minutes 00–59.', 400, 'INVALID_TIME');
    }
    const [y, m, d] = dateStr.split('-').map(Number);
    // Subtract IST offset (+05:30) to convert IST wall time into UTC Date
    const utcMs = Date.UTC(y, m - 1, d, hh, mm, ss) - IST_OFFSET_MS;
    return new Date(utcMs);
  }

  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    throw new AppError('Invalid timestamp format.', 400, 'INVALID_TIME');
  }
  return parsed;
}

function validateCheckInOutOrder(checkInAt, checkOutAt, status) {
  if (status === 'ABSENT' && (checkInAt || checkOutAt)) {
    throw new AppError(
      'An ABSENT attendance record cannot have check-in or check-out times.',
      400,
      'INVALID_ATTENDANCE_TIMES'
    );
  }
  if (checkOutAt && !checkInAt) {
    throw new AppError(
      'Cannot record check-out without a check-in time.',
      400,
      'CHECKIN_REQUIRED_FOR_CHECKOUT'
    );
  }
  if (checkInAt && checkOutAt && checkOutAt.getTime() < checkInAt.getTime()) {
    throw new AppError(
      'Check-out time cannot be earlier than check-in time.',
      400,
      'INVALID_CHECKOUT_TIME'
    );
  }
}

function formatAttendanceRecord(row) {
  const missingCheckout =
    row.status === 'PRESENT' && row.checkInAt !== null && row.checkOutAt === null;
  let workedMinutes = null;
  if (row.checkInAt && row.checkOutAt) {
    workedMinutes = Math.max(
      0,
      Math.round((row.checkOutAt.getTime() - row.checkInAt.getTime()) / 60000)
    );
  }

  return {
    id: row.id,
    userId: row.userId,
    userName: row.user?.name ?? null,
    userRole: row.user?.role ?? null,
    userActive: row.user?.active ?? null,
    date: formatSqlDate(row.date),
    status: row.status,
    checkInAt: row.checkInAt,
    checkOutAt: row.checkOutAt,
    missingCheckout,
    workedMinutes,
    correctionReason: row.correctionReason,
    markedById: row.markedById,
    markedByName: row.markedBy?.name ?? null,
    updatedById: row.updatedById,
    updatedByName: row.updatedBy?.name ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

const ATTENDANCE_INCLUDE = {
  user: { select: { id: true, name: true, role: true, active: true } },
  markedBy: { select: { id: true, name: true } },
  updatedBy: { select: { id: true, name: true } },
};

async function requireStaffUser(tx, userId) {
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, role: true, active: true },
  });
  if (!user) {
    throw new AppError('Staff member not found.', 404, 'USER_NOT_FOUND');
  }
  return user;
}

// ============================================================================
// TODAY'S OVERVIEW (never auto-marks unmarked staff as ABSENT)
// ============================================================================

export async function getAttendanceOverview(query = {}) {
  const dateStr = query.date || getTodayIstDateString();
  const sqlDate = parseIstDateToSqlDate(dateStr);

  const userWhere = { active: true };
  if (query.role) {
    userWhere.role = query.role;
  }

  const [staff, records] = await Promise.all([
    prisma.user.findMany({
      where: userWhere,
      orderBy: [{ role: 'asc' }, { name: 'asc' }],
      select: { id: true, name: true, email: true, phone: true, role: true, active: true },
    }),
    prisma.attendance.findMany({
      where: { date: sqlDate },
      include: ATTENDANCE_INCLUDE,
    }),
  ]);

  const recordByUserId = new Map(records.map((r) => [r.userId, r]));

  let rows = staff.map((member) => {
    const rec = recordByUserId.get(member.id) || null;
    const formatted = rec ? formatAttendanceRecord(rec) : null;
    return {
      userId: member.id,
      name: member.name,
      email: member.email,
      role: member.role,
      active: member.active,
      attendanceId: formatted?.id ?? null,
      status: formatted?.status ?? null, // null === UNMARKED (never auto-marked ABSENT!)
      checkInAt: formatted?.checkInAt ?? null,
      checkOutAt: formatted?.checkOutAt ?? null,
      missingCheckout: formatted?.missingCheckout ?? false,
      workedMinutes: formatted?.workedMinutes ?? null,
      correctionReason: formatted?.correctionReason ?? null,
      markedByName: formatted?.markedByName ?? null,
      updatedByName: formatted?.updatedByName ?? null,
      updatedAt: formatted?.updatedAt ?? null,
    };
  });

  if (query.missingCheckoutOnly) {
    rows = rows.filter((r) => r.missingCheckout);
  }
  if (query.search) {
    const q = query.search.toLowerCase();
    rows = rows.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.role.toLowerCase().includes(q) ||
        r.email.toLowerCase().includes(q)
    );
  }

  const allMapped = staff.map((m) => recordByUserId.get(m.id) || null);
  const summary = {
    date: dateStr,
    totalStaff: staff.length,
    presentCount: allMapped.filter((r) => r?.status === 'PRESENT').length,
    absentCount: allMapped.filter((r) => r?.status === 'ABSENT').length,
    unmarkedCount: allMapped.filter((r) => !r).length,
    missingCheckoutCount: allMapped.filter(
      (r) => r?.status === 'PRESENT' && r.checkInAt !== null && r.checkOutAt === null
    ).length,
  };

  return { date: dateStr, summary, staff: rows };
}

// ============================================================================
// MARK ATTENDANCE (prevents duplicate entry per staff member + date)
// ============================================================================

export async function markAttendance(data, { actor, ipAddress, io }) {
  const dateStr = data.date || getTodayIstDateString();
  const sqlDate = parseIstDateToSqlDate(dateStr);
  const checkInAt = parseAttendanceTimestamp(data.checkInAt, dateStr);
  const checkOutAt = parseAttendanceTimestamp(data.checkOutAt, dateStr);

  validateCheckInOutOrder(checkInAt, checkOutAt, data.status);

  let created;
  try {
    created = await prisma.$transaction(async (tx) => {
      const targetUser = await requireStaffUser(tx, data.userId);
      const existing = await tx.attendance.findUnique({
        where: { userId_date: { userId: data.userId, date: sqlDate } },
      });
      if (existing) {
        throw new AppError(
          `Attendance for ${targetUser.name} on ${dateStr} is already recorded. Use Correction with a reason to update it.`,
          409,
          'ATTENDANCE_ALREADY_EXISTS'
        );
      }

      const row = await tx.attendance.create({
        data: {
          userId: data.userId,
          date: sqlDate,
          status: data.status,
          checkInAt,
          checkOutAt,
          markedById: actor.id,
        },
        include: ATTENDANCE_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          userId: actor.id,
          action: 'ATTENDANCE_MARKED',
          entity: 'attendance',
          entityId: String(row.id),
          newValue: {
            targetUserId: row.userId,
            targetUserName: targetUser.name,
            date: dateStr,
            status: row.status,
            checkInAt: row.checkInAt,
            checkOutAt: row.checkOutAt,
          },
          ipAddress,
        },
      });

      return row;
    });
  } catch (err) {
    if (err?.code === 'P2002') {
      throw new AppError(
        `Attendance for this staff member on ${dateStr} already exists.`,
        409,
        'ATTENDANCE_ALREADY_EXISTS'
      );
    }
    throw err;
  }

  const formatted = formatAttendanceRecord(created);
  emitAttendanceUpdated(io, {
    attendanceId: formatted.id,
    userId: formatted.userId,
    userName: formatted.userName,
    userRole: formatted.userRole,
    date: formatted.date,
    status: formatted.status,
    checkInAt: formatted.checkInAt,
    checkOutAt: formatted.checkOutAt,
    action: 'MARKED',
  });

  return formatted;
}

// ============================================================================
// CHECK-IN & CHECK-OUT
// ============================================================================

export async function checkInStaff(data, { actor, ipAddress, io }) {
  const dateStr = data.date || getTodayIstDateString();
  const sqlDate = parseIstDateToSqlDate(dateStr);
  const checkInAt = data.checkInAt ? parseAttendanceTimestamp(data.checkInAt, dateStr) : new Date();

  let updated;
  try {
    updated = await prisma.$transaction(async (tx) => {
      const targetUser = await requireStaffUser(tx, data.userId);
      if (!targetUser.active) {
        throw new AppError('Cannot check in an inactive staff account.', 409, 'USER_INACTIVE');
      }

      const existing = await tx.attendance.findUnique({
        where: { userId_date: { userId: data.userId, date: sqlDate } },
      });

      if (existing) {
        if (existing.status === 'ABSENT') {
          throw new AppError(
            `${targetUser.name} is marked ABSENT on ${dateStr}. Use Correction with a reason to change it.`,
            409,
            'ATTENDANCE_MARKED_ABSENT'
          );
        }
        if (existing.checkInAt) {
          throw new AppError(
            `${targetUser.name} is already checked in on ${dateStr}.`,
            409,
            'ALREADY_CHECKED_IN'
          );
        }
        const row = await tx.attendance.update({
          where: { id: existing.id },
          data: { checkInAt, updatedById: actor.id },
          include: ATTENDANCE_INCLUDE,
        });
        await tx.auditLog.create({
          data: {
            userId: actor.id,
            action: 'ATTENDANCE_CHECKED_IN',
            entity: 'attendance',
            entityId: String(row.id),
            oldValue: { checkInAt: null, status: existing.status },
            newValue: { checkInAt: row.checkInAt, status: row.status, date: dateStr },
            ipAddress,
          },
        });
        return row;
      }

      const row = await tx.attendance.create({
        data: {
          userId: data.userId,
          date: sqlDate,
          status: 'PRESENT',
          checkInAt,
          markedById: actor.id,
        },
        include: ATTENDANCE_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          userId: actor.id,
          action: 'ATTENDANCE_CHECKED_IN',
          entity: 'attendance',
          entityId: String(row.id),
          newValue: {
            targetUserId: row.userId,
            targetUserName: targetUser.name,
            date: dateStr,
            status: 'PRESENT',
            checkInAt: row.checkInAt,
          },
          ipAddress,
        },
      });
      return row;
    });
  } catch (err) {
    if (err?.code === 'P2002') {
      throw new AppError('Attendance check-in already recorded for this date.', 409, 'ALREADY_CHECKED_IN');
    }
    throw err;
  }

  const formatted = formatAttendanceRecord(updated);
  emitAttendanceUpdated(io, {
    attendanceId: formatted.id,
    userId: formatted.userId,
    userName: formatted.userName,
    userRole: formatted.userRole,
    date: formatted.date,
    status: formatted.status,
    checkInAt: formatted.checkInAt,
    checkOutAt: formatted.checkOutAt,
    action: 'CHECK_IN',
  });
  return formatted;
}

export async function checkOutStaff(data, { actor, ipAddress, io }) {
  const dateStr = data.date || getTodayIstDateString();
  const sqlDate = parseIstDateToSqlDate(dateStr);
  const checkOutAt = data.checkOutAt ? parseAttendanceTimestamp(data.checkOutAt, dateStr) : new Date();

  const updated = await prisma.$transaction(async (tx) => {
    const targetUser = await requireStaffUser(tx, data.userId);
    const existing = await tx.attendance.findUnique({
      where: { userId_date: { userId: data.userId, date: sqlDate } },
    });

    if (!existing) {
      throw new AppError(
        `${targetUser.name} has not checked in on ${dateStr}.`,
        400,
        'CHECKIN_REQUIRED_FOR_CHECKOUT'
      );
    }
    if (existing.status !== 'PRESENT' || !existing.checkInAt) {
      throw new AppError(
        `Cannot check out ${targetUser.name} without a PRESENT check-in record.`,
        400,
        'CHECKIN_REQUIRED_FOR_CHECKOUT'
      );
    }
    if (existing.checkOutAt) {
      throw new AppError(
        `${targetUser.name} has already checked out on ${dateStr}. Use Correction with a reason to adjust it.`,
        409,
        'ALREADY_CHECKED_OUT'
      );
    }
    if (checkOutAt.getTime() < existing.checkInAt.getTime()) {
      throw new AppError(
        'Check-out time cannot be earlier than check-in time.',
        400,
        'INVALID_CHECKOUT_TIME'
      );
    }

    const row = await tx.attendance.update({
      where: { id: existing.id },
      data: { checkOutAt, updatedById: actor.id },
      include: ATTENDANCE_INCLUDE,
    });

    await tx.auditLog.create({
      data: {
        userId: actor.id,
        action: 'ATTENDANCE_CHECKED_OUT',
        entity: 'attendance',
        entityId: String(row.id),
        oldValue: { checkOutAt: null },
        newValue: {
          targetUserId: row.userId,
          targetUserName: targetUser.name,
          date: dateStr,
          checkInAt: row.checkInAt,
          checkOutAt: row.checkOutAt,
        },
        ipAddress,
      },
    });
    return row;
  });

  const formatted = formatAttendanceRecord(updated);
  emitAttendanceUpdated(io, {
    attendanceId: formatted.id,
    userId: formatted.userId,
    userName: formatted.userName,
    userRole: formatted.userRole,
    date: formatted.date,
    status: formatted.status,
    checkInAt: formatted.checkInAt,
    checkOutAt: formatted.checkOutAt,
    action: 'CHECK_OUT',
  });
  return formatted;
}

// ============================================================================
// ATTENDANCE CORRECTION (mandatory reason, full old/new audit log)
// ============================================================================

export async function correctAttendance(attendanceId, data, { actor, ipAddress, io }) {
  const existing = await prisma.attendance.findUnique({
    where: { id: attendanceId },
    include: ATTENDANCE_INCLUDE,
  });
  if (!existing) {
    throw new AppError('Attendance record not found.', 404, 'ATTENDANCE_NOT_FOUND');
  }

  const dateStr = formatSqlDate(existing.date);
  const nextStatus = data.status ?? existing.status;

  let nextCheckInAt = existing.checkInAt;
  if (Object.prototype.hasOwnProperty.call(data, 'checkInAt')) {
    nextCheckInAt = parseAttendanceTimestamp(data.checkInAt, dateStr);
  }
  let nextCheckOutAt = existing.checkOutAt;
  if (Object.prototype.hasOwnProperty.call(data, 'checkOutAt')) {
    nextCheckOutAt = parseAttendanceTimestamp(data.checkOutAt, dateStr);
  }

  // If corrected to ABSENT and caller didn't explicitly supply times, clear them safely
  if (nextStatus === 'ABSENT') {
    if (!Object.prototype.hasOwnProperty.call(data, 'checkInAt')) nextCheckInAt = null;
    if (!Object.prototype.hasOwnProperty.call(data, 'checkOutAt')) nextCheckOutAt = null;
  }

  validateCheckInOutOrder(nextCheckInAt, nextCheckOutAt, nextStatus);

  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.attendance.update({
      where: { id: attendanceId },
      data: {
        status: nextStatus,
        checkInAt: nextCheckInAt,
        checkOutAt: nextCheckOutAt,
        correctionReason: data.reason.trim(),
        updatedById: actor.id,
      },
      include: ATTENDANCE_INCLUDE,
    });

    await tx.auditLog.create({
      data: {
        userId: actor.id,
        action: 'ATTENDANCE_CORRECTED',
        entity: 'attendance',
        entityId: String(row.id),
        oldValue: {
          status: existing.status,
          checkInAt: existing.checkInAt,
          checkOutAt: existing.checkOutAt,
          correctionReason: existing.correctionReason,
        },
        newValue: {
          status: row.status,
          checkInAt: row.checkInAt,
          checkOutAt: row.checkOutAt,
          correctionReason: row.correctionReason,
          date: dateStr,
          targetUserId: row.userId,
        },
        ipAddress,
      },
    });
    return row;
  });

  const formatted = formatAttendanceRecord(updated);
  emitAttendanceUpdated(io, {
    attendanceId: formatted.id,
    userId: formatted.userId,
    userName: formatted.userName,
    userRole: formatted.userRole,
    date: formatted.date,
    status: formatted.status,
    checkInAt: formatted.checkInAt,
    checkOutAt: formatted.checkOutAt,
    action: 'CORRECTED',
  });
  return formatted;
}

// ============================================================================
// HISTORY & MONTHLY SUMMARY
// ============================================================================

export async function listAttendanceHistory(query = {}) {
  const where = {};
  if (query.date) {
    where.date = parseIstDateToSqlDate(query.date);
  } else if (query.month) {
    const { start, end } = getIstMonthBounds(query.month);
    where.date = { gte: start, lte: end };
  }
  if (query.userId) {
    where.userId = query.userId;
  }
  if (query.status) {
    where.status = query.status;
  }
  if (query.missingCheckoutOnly) {
    where.status = 'PRESENT';
    where.checkInAt = { not: null };
    where.checkOutAt = null;
  }

  const rows = await prisma.attendance.findMany({
    where,
    orderBy: [{ date: 'desc' }, { user: { name: 'asc' } }],
    take: query.limit || 100,
    include: ATTENDANCE_INCLUDE,
  });

  return rows.map(formatAttendanceRecord);
}

export async function getMonthlyAttendanceSummary(monthStr) {
  const { month, start, end, daysInMonth } = getIstMonthBounds(monthStr);

  const [staff, records] = await Promise.all([
    prisma.user.findMany({
      where: { active: true },
      orderBy: [{ role: 'asc' }, { name: 'asc' }],
      select: { id: true, name: true, role: true },
    }),
    prisma.attendance.findMany({
      where: { date: { gte: start, lte: end } },
      select: { userId: true, status: true, checkInAt: true, checkOutAt: true },
    }),
  ]);

  const byUser = new Map();
  for (const s of staff) {
    byUser.set(s.id, {
      userId: s.id,
      name: s.name,
      role: s.role,
      presentDays: 0,
      absentDays: 0,
      missingCheckoutDays: 0,
      totalWorkedMinutes: 0,
    });
  }

  for (const r of records) {
    const entry = byUser.get(r.userId);
    if (!entry) continue;
    if (r.status === 'PRESENT') {
      entry.presentDays += 1;
      if (r.checkInAt && !r.checkOutAt) {
        entry.missingCheckoutDays += 1;
      } else if (r.checkInAt && r.checkOutAt) {
        entry.totalWorkedMinutes += Math.max(
          0,
          Math.round((r.checkOutAt.getTime() - r.checkInAt.getTime()) / 60000)
        );
      }
    } else if (r.status === 'ABSENT') {
      entry.absentDays += 1;
    }
  }

  const summaries = Array.from(byUser.values()).map((entry) => ({
    ...entry,
    recordedDays: entry.presentDays + entry.absentDays,
  }));

  return { month, daysInMonth, summaries };
}

export { writeAuditLog };

