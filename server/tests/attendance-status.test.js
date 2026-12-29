import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.COOKIE_SECURE = 'false';

const { default: prisma } = await import('../src/config/db.js');
const {
  getAttendanceOverview,
  getMonthlyAttendanceSummary,
  listAttendanceHistory,
} = await import('../src/services/attendance.service.js');
const {
  ATTENDANCE_STATUSES,
  attendanceHistoryQuerySchema,
  correctAttendanceSchema,
  markAttendanceSchema,
} = await import('../src/utils/attendanceValidation.js');

describe('Phase 4.1 — AttendanceStatus 5-Enum Validation & Service Handling (Isolated Mock)', () => {
  const origUserFindMany = prisma.user.findMany;
  const origAttendanceFindMany = prisma.attendance.findMany;

  after(() => {
    prisma.user.findMany = origUserFindMany;
    prisma.attendance.findMany = origAttendanceFindMany;
  });

  it('1. ATTENDANCE_STATUSES and Zod schemas accept all five live Supabase enum values and reject invalid ones', () => {
    assert.deepEqual(ATTENDANCE_STATUSES, ['PRESENT', 'ABSENT', 'LATE', 'HALF_DAY', 'ON_LEAVE']);

    for (const status of ATTENDANCE_STATUSES) {
      const mark = markAttendanceSchema.safeParse({ userId: 1, status });
      assert.equal(mark.success, true, `markAttendanceSchema should accept ${status}`);

      const corr = correctAttendanceSchema.safeParse({
        status,
        reason: 'Valid administrative correction',
      });
      assert.equal(corr.success, true, `correctAttendanceSchema should accept ${status}`);

      const hist = attendanceHistoryQuerySchema.safeParse({ status });
      assert.equal(hist.success, true, `attendanceHistoryQuerySchema should accept ${status}`);
    }

    assert.equal(
      markAttendanceSchema.safeParse({ userId: 1, status: 'UNKNOWN_STATUS' }).success,
      false
    );
    assert.equal(
      attendanceHistoryQuerySchema.safeParse({ status: 'UNKNOWN_STATUS' }).success,
      false
    );
  });

  it('2. getAttendanceOverview preserves counts and safely formats PRESENT, ABSENT, LATE, HALF_DAY, ON_LEAVE, and UNMARKED rows', async () => {
    const todayDate = new Date(Date.UTC(2026, 11, 29, 0, 0, 0));
    const checkIn = new Date(Date.UTC(2026, 11, 29, 4, 30, 0));
    const checkOut = new Date(Date.UTC(2026, 11, 29, 12, 30, 0));

    prisma.user.findMany = async () => [
      { id: 1, name: 'Asha', email: 'asha@test', phone: '9000000001', role: 'WAITER', active: true },
      { id: 2, name: 'Ravi', email: 'ravi@test', phone: '9000000002', role: 'WAITER', active: true },
      { id: 3, name: 'Kiran', email: 'kiran@test', phone: '9000000003', role: 'CHEF', active: true },
      { id: 4, name: 'Meera', email: 'meera@test', phone: '9000000004', role: 'CHEF', active: true },
      { id: 5, name: 'Neha', email: 'neha@test', phone: '9000000005', role: 'RECEPTIONIST', active: true },
      { id: 6, name: 'Dev', email: 'dev@test', phone: '9000000006', role: 'WAITER', active: true },
    ];

    prisma.attendance.findMany = async () => [
      {
        id: 10,
        userId: 1,
        date: todayDate,
        status: 'PRESENT',
        checkInAt: checkIn,
        checkOutAt: null,
        correctionReason: null,
        markedById: 5,
        updatedById: null,
        createdAt: todayDate,
        updatedAt: todayDate,
        user: { id: 1, name: 'Asha', role: 'WAITER', active: true },
        markedBy: { id: 5, name: 'Neha' },
        updatedBy: null,
      },
      {
        id: 11,
        userId: 2,
        date: todayDate,
        status: 'ABSENT',
        checkInAt: null,
        checkOutAt: null,
        correctionReason: null,
        markedById: 5,
        updatedById: null,
        createdAt: todayDate,
        updatedAt: todayDate,
        user: { id: 2, name: 'Ravi', role: 'WAITER', active: true },
        markedBy: { id: 5, name: 'Neha' },
        updatedBy: null,
      },
      {
        id: 12,
        userId: 3,
        date: todayDate,
        status: 'LATE',
        checkInAt: checkIn,
        checkOutAt: checkOut,
        correctionReason: null,
        markedById: 5,
        updatedById: null,
        createdAt: todayDate,
        updatedAt: todayDate,
        user: { id: 3, name: 'Kiran', role: 'CHEF', active: true },
        markedBy: { id: 5, name: 'Neha' },
        updatedBy: null,
      },
      {
        id: 13,
        userId: 4,
        date: todayDate,
        status: 'HALF_DAY',
        checkInAt: checkIn,
        checkOutAt: null,
        correctionReason: null,
        markedById: 5,
        updatedById: null,
        createdAt: todayDate,
        updatedAt: todayDate,
        user: { id: 4, name: 'Meera', role: 'CHEF', active: true },
        markedBy: { id: 5, name: 'Neha' },
        updatedBy: null,
      },
      {
        id: 14,
        userId: 5,
        date: todayDate,
        status: 'ON_LEAVE',
        checkInAt: null,
        checkOutAt: null,
        correctionReason: null,
        markedById: 5,
        updatedById: null,
        createdAt: todayDate,
        updatedAt: todayDate,
        user: { id: 5, name: 'Neha', role: 'RECEPTIONIST', active: true },
        markedBy: { id: 5, name: 'Neha' },
        updatedBy: null,
      },
    ];

    const overview = await getAttendanceOverview({ date: '2026-12-29' });
    assert.deepEqual(overview.summary, {
      date: '2026-12-29',
      totalStaff: 6,
      presentCount: 1,
      absentCount: 1,
      unmarkedCount: 1,
      missingCheckoutCount: 1,
    });

    const byStatus = new Map(overview.staff.map((s) => [s.userId, s]));
    assert.equal(byStatus.get(1).status, 'PRESENT');
    assert.equal(byStatus.get(2).status, 'ABSENT');
    assert.equal(byStatus.get(3).status, 'LATE');
    assert.equal(byStatus.get(3).workedMinutes, 480);
    assert.equal(byStatus.get(4).status, 'HALF_DAY');
    assert.equal(byStatus.get(5).status, 'ON_LEAVE');
    assert.equal(byStatus.get(6).status, null);
  });

  it('3. listAttendanceHistory & getMonthlyAttendanceSummary handle extra statuses without breaking existing summaries', async () => {
    const todayDate = new Date(Date.UTC(2026, 11, 29, 0, 0, 0));
    let capturedWhere = null;

    prisma.attendance.findMany = async (args) => {
      capturedWhere = args.where;
      return [
        {
          id: 21,
          userId: 1,
          date: todayDate,
          status: 'ON_LEAVE',
          checkInAt: null,
          checkOutAt: null,
          correctionReason: null,
          markedById: 5,
          updatedById: null,
          createdAt: todayDate,
          updatedAt: todayDate,
          user: { id: 1, name: 'Asha', role: 'WAITER', active: true },
          markedBy: { id: 5, name: 'Neha' },
          updatedBy: null,
        },
      ];
    };

    const hist = await listAttendanceHistory({ status: 'ON_LEAVE' });
    assert.equal(capturedWhere.status, 'ON_LEAVE');
    assert.equal(hist[0].status, 'ON_LEAVE');

    prisma.user.findMany = async () => [{ id: 1, name: 'Asha', role: 'WAITER' }];
    prisma.attendance.findMany = async () => [
      { userId: 1, status: 'PRESENT', checkInAt: new Date(Date.UTC(2026, 11, 1, 4, 0, 0)), checkOutAt: new Date(Date.UTC(2026, 11, 1, 12, 0, 0)) },
      { userId: 1, status: 'ABSENT', checkInAt: null, checkOutAt: null },
      { userId: 1, status: 'LATE', checkInAt: null, checkOutAt: null },
      { userId: 1, status: 'HALF_DAY', checkInAt: null, checkOutAt: null },
      { userId: 1, status: 'ON_LEAVE', checkInAt: null, checkOutAt: null },
    ];

    const summary = await getMonthlyAttendanceSummary('2026-12');
    assert.equal(summary.summaries[0].presentDays, 1);
    assert.equal(summary.summaries[0].absentDays, 1);
    assert.equal(summary.summaries[0].totalWorkedMinutes, 480);
  });
});
