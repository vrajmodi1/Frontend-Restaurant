import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  approveLeaveRequest,
  cancelLeaveRequest,
  checkInStaff,
  checkOutStaff,
  correctAttendance,
  fetchAttendanceHistory,
  fetchAttendanceSummary,
  fetchAttendanceToday,
  fetchLeaves,
  fetchMyAttendance,
  fetchMyLeaves,
  markAttendance,
  rejectLeaveRequest,
  selfCheckIn,
  selfCheckOut,
  submitLeaveRequest,
} from '../services/attendanceLeaveApi.js';
import {
  buildAttendanceFilterParams,
  calculateInclusiveDays,
  canCancelLeaveRequest,
  canCheckInRow,
  canCheckOutRow,
  canMarkAbsentRow,
  canReviewLeaveRequest,
  formatIstTime,
  formatMinutes,
  getWaiterEligibilityLabel,
  toIstTimeInput,
  validateLeaveDateRange,
} from './attendanceConstants.js';
import { apiFetch } from './api.js';

vi.mock('./api.js', () => ({
  apiFetch: vi.fn(),
  getAccessToken: vi.fn(() => 'mock-token'),
}));

describe('attendanceConstants — eligibility & helpers', () => {
  it('allows check-out for PRESENT, LATE, and HALF_DAY with check-in and no check-out', () => {
    expect(canCheckOutRow({ status: 'PRESENT', checkInAt: '2026-12-29T04:00:00Z', checkOutAt: null })).toBe(true);
    expect(canCheckOutRow({ status: 'LATE', checkInAt: '2026-12-29T05:00:00Z', checkOutAt: null })).toBe(true);
    expect(canCheckOutRow({ status: 'HALF_DAY', checkInAt: '2026-12-29T04:00:00Z', checkOutAt: null })).toBe(true);
    expect(canCheckOutRow({ status: 'LATE', checkInAt: '2026-12-29T05:00:00Z', checkOutAt: '2026-12-29T10:00:00Z' })).toBe(false);
    expect(canCheckOutRow({ status: 'ABSENT', checkInAt: null, checkOutAt: null })).toBe(false);
    expect(canCheckOutRow({ status: 'ON_LEAVE', checkInAt: null, checkOutAt: null })).toBe(false);
    expect(canCheckOutRow({ status: 'LATE', checkInAt: null, checkOutAt: null })).toBe(false);
  });

  it('prevents check-in and mark-absent for ABSENT, ON_LEAVE, and approved leave rows', () => {
    expect(canCheckInRow({ status: null, checkInAt: null })).toBe(true);
    expect(canCheckInRow({ status: 'LATE', checkInAt: null })).toBe(true);
    expect(canCheckInRow({ status: 'HALF_DAY', checkInAt: null })).toBe(true);
    expect(canCheckInRow({ status: 'ABSENT', checkInAt: null })).toBe(false);
    expect(canCheckInRow({ status: 'ON_LEAVE', checkInAt: null })).toBe(false);
    expect(canCheckInRow({ status: null, fromApprovedLeave: true })).toBe(false);

    expect(canMarkAbsentRow({ status: null })).toBe(true);
    expect(canMarkAbsentRow({ status: 'PRESENT' })).toBe(false);
    expect(canMarkAbsentRow({ status: null, fromApprovedLeave: true })).toBe(false);
  });

  it('formats IST times and durations properly', () => {
    expect(formatMinutes(null)).toBe('—');
    expect(formatMinutes(45)).toBe('45m');
    expect(formatMinutes(135)).toBe('2h 15m');
    expect(toIstTimeInput('2026-12-29T04:00:00.000Z')).toBe('09:30');
    expect(formatIstTime('2026-12-29T04:00:00.000Z').toLowerCase()).toContain('9:30');
  });

  it('validates leave date ranges including the 90-day maximum', () => {
    expect(calculateInclusiveDays('2026-12-01', '2026-12-01')).toBe(1);
    expect(calculateInclusiveDays('2026-12-01', '2026-12-03')).toBe(3);
    expect(validateLeaveDateRange('2026-12-05', '2026-12-01')).toMatch(/on or after/i);
    expect(validateLeaveDateRange('2026-01-01', '2026-03-31')).toBe(''); // 90 days exact
    expect(validateLeaveDateRange('2026-01-01', '2026-04-01')).toMatch(/cannot exceed 90 days/i);
  });

  it('enforces mutually exclusive date filter params', () => {
    const monthQs = buildAttendanceFilterParams({
      dateMode: 'month',
      month: '2026-12',
      date: '2026-12-29',
      startDate: '2026-12-01',
      endDate: '2026-12-10',
      status: 'LATE',
      page: 2,
      limit: 50,
    });
    expect(monthQs.get('month')).toBe('2026-12');
    expect(monthQs.has('date')).toBe(false);
    expect(monthQs.has('startDate')).toBe(false);
    expect(monthQs.get('status')).toBe('LATE');
    expect(monthQs.get('page')).toBe('2');

    const dateQs = buildAttendanceFilterParams({
      dateMode: 'date',
      month: '2026-12',
      date: '2026-12-29',
    });
    expect(dateQs.get('date')).toBe('2026-12-29');
    expect(dateQs.has('month')).toBe(false);

    const rangeQs = buildAttendanceFilterParams({
      dateMode: 'range',
      month: '2026-12',
      startDate: '2026-12-01',
      endDate: '2026-12-15',
    });
    expect(rangeQs.get('startDate')).toBe('2026-12-01');
    expect(rangeQs.get('endDate')).toBe('2026-12-15');
    expect(rangeQs.has('month')).toBe(false);
  });

  it('enforces leave review & cancel role rules', () => {
    const owner = { id: 1, role: 'OWNER' };
    const receptionist = { id: 2, role: 'RECEPTIONIST' };
    const waiter = { id: 3, role: 'WAITER' };

    expect(canReviewLeaveRequest(owner, { id: 10, userId: 1, userRole: 'OWNER', status: 'PENDING' })).toBe(false);
    expect(canReviewLeaveRequest(owner, { id: 11, userId: 3, userRole: 'WAITER', status: 'PENDING' })).toBe(true);
    expect(canReviewLeaveRequest(owner, { id: 12, userId: 3, userRole: 'WAITER', status: 'APPROVED' })).toBe(false);
    expect(canReviewLeaveRequest(receptionist, { id: 13, userId: 1, userRole: 'OWNER', status: 'PENDING' })).toBe(false);
    expect(canReviewLeaveRequest(receptionist, { id: 14, userId: 2, userRole: 'RECEPTIONIST', status: 'PENDING' })).toBe(false);
    expect(canReviewLeaveRequest(receptionist, { id: 15, userId: 3, userRole: 'WAITER', status: 'PENDING' })).toBe(true);
    expect(canReviewLeaveRequest(waiter, { id: 16, userId: 4, userRole: 'CHEF', status: 'PENDING' })).toBe(false);

    expect(canCancelLeaveRequest(waiter, { id: 20, userId: 3, status: 'PENDING' })).toBe(true);
    expect(canCancelLeaveRequest(waiter, { id: 21, userId: 3, status: 'APPROVED' })).toBe(false);
    expect(canCancelLeaveRequest(waiter, { id: 22, userId: 4, status: 'PENDING' })).toBe(false);
    expect(canCancelLeaveRequest(owner, { id: 23, userId: 4, status: 'PENDING' })).toBe(true);
  });

  it('computes waiter eligibility labels cleanly', () => {
    expect(getWaiterEligibilityLabel({ availableForAssignment: true, attendanceStatus: 'LATE' })).toBe('Available');
    expect(getWaiterEligibilityLabel({ availableForAssignment: false, onApprovedLeave: true })).toBe('On Approved Leave');
    expect(getWaiterEligibilityLabel({ availableForAssignment: false, attendanceStatus: 'ABSENT' })).toBe('Absent');
    expect(getWaiterEligibilityLabel({ availableForAssignment: false, attendanceStatus: null })).toBe('Unmarked');
  });
});

describe('attendanceLeaveApi — backend contract calls', () => {
  beforeEach(() => {
    apiFetch.mockReset();
    apiFetch.mockResolvedValue({ success: true });
  });

  it('calls exact relative attendance endpoints with expected payloads', async () => {
    await fetchMyAttendance({ dateMode: 'month', month: '2026-12', page: 1 });
    expect(apiFetch).toHaveBeenLastCalledWith('/api/attendance/me?month=2026-12&page=1');

    await selfCheckIn({});
    expect(apiFetch).toHaveBeenLastCalledWith('/api/attendance/me/check-in', {
      method: 'POST',
      body: JSON.stringify({}),
    });

    await selfCheckOut({});
    expect(apiFetch).toHaveBeenLastCalledWith('/api/attendance/me/check-out', {
      method: 'POST',
      body: JSON.stringify({}),
    });

    await fetchAttendanceToday({ role: 'WAITER', missingCheckoutOnly: true });
    expect(apiFetch).toHaveBeenLastCalledWith('/api/attendance/today?role=WAITER&missingCheckoutOnly=true');

    await fetchAttendanceSummary('2026-12');
    expect(apiFetch).toHaveBeenLastCalledWith('/api/attendance/summary?month=2026-12');

    await fetchAttendanceHistory({ dateMode: 'date', date: '2026-12-29', status: 'HALF_DAY' });
    expect(apiFetch).toHaveBeenLastCalledWith('/api/attendance?date=2026-12-29&status=HALF_DAY');

    await markAttendance({ userId: 7, status: 'LATE', checkInAt: '10:15' });
    expect(apiFetch).toHaveBeenLastCalledWith('/api/attendance', {
      method: 'POST',
      body: JSON.stringify({ userId: 7, status: 'LATE', checkInAt: '10:15' }),
    });

    await checkInStaff({ userId: 7 });
    expect(apiFetch).toHaveBeenLastCalledWith('/api/attendance/check-in', {
      method: 'POST',
      body: JSON.stringify({ userId: 7 }),
    });

    await checkOutStaff({ userId: 7 });
    expect(apiFetch).toHaveBeenLastCalledWith('/api/attendance/check-out', {
      method: 'POST',
      body: JSON.stringify({ userId: 7 }),
    });

    await correctAttendance(42, { status: 'ON_LEAVE', checkInAt: null, checkOutAt: null, reason: 'Approved sick leave' });
    expect(apiFetch).toHaveBeenLastCalledWith('/api/attendance/42/correct', {
      method: 'PATCH',
      body: JSON.stringify({ status: 'ON_LEAVE', checkInAt: null, checkOutAt: null, reason: 'Approved sick leave' }),
    });
  });

  it('calls exact relative leave endpoints and propagates errors', async () => {
    await submitLeaveRequest({ type: 'SICK', startDate: '2026-12-30', endDate: '2026-12-31', reason: 'Fever recovery' });
    expect(apiFetch).toHaveBeenLastCalledWith('/api/leaves', {
      method: 'POST',
      body: JSON.stringify({ type: 'SICK', startDate: '2026-12-30', endDate: '2026-12-31', reason: 'Fever recovery' }),
    });

    await fetchMyLeaves({ status: 'PENDING', userId: 999, role: 'OWNER' });
    expect(apiFetch).toHaveBeenLastCalledWith('/api/leaves/me?status=PENDING');

    await fetchLeaves({ status: 'PENDING', role: 'WAITER', page: 2 });
    expect(apiFetch).toHaveBeenLastCalledWith('/api/leaves?role=WAITER&status=PENDING&page=2');

    await approveLeaveRequest(55);
    expect(apiFetch).toHaveBeenLastCalledWith('/api/leaves/55/approve', { method: 'POST' });

    await rejectLeaveRequest(55, 'Insufficient shift coverage');
    expect(apiFetch).toHaveBeenLastCalledWith('/api/leaves/55/reject', {
      method: 'POST',
      body: JSON.stringify({ reason: 'Insufficient shift coverage' }),
    });

    await cancelLeaveRequest(55);
    expect(apiFetch).toHaveBeenLastCalledWith('/api/leaves/55/cancel', { method: 'POST' });

    const apiError = Object.assign(new Error('Approved leave required'), {
      status: 409,
      code: 'APPROVED_LEAVE_REQUIRED',
    });
    apiFetch.mockRejectedValueOnce(apiError);
    await expect(markAttendance({ userId: 7, status: 'ON_LEAVE' })).rejects.toMatchObject({
      status: 409,
      code: 'APPROVED_LEAVE_REQUIRED',
    });
  });
});
