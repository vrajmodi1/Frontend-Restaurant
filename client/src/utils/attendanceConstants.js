export const ATTENDANCE_STATUSES = ['PRESENT', 'LATE', 'HALF_DAY', 'ABSENT', 'ON_LEAVE'];
export const WORKING_ATTENDANCE_STATUSES = ['PRESENT', 'LATE', 'HALF_DAY'];
export const NON_WORKING_ATTENDANCE_STATUSES = ['ABSENT', 'ON_LEAVE'];
export const MARKABLE_ATTENDANCE_STATUSES = ['PRESENT', 'LATE', 'HALF_DAY', 'ABSENT'];

export const LEAVE_TYPES = ['CASUAL', 'SICK', 'ANNUAL', 'UNPAID', 'OTHER'];
export const LEAVE_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'];
export const STAFF_ROLES = ['OWNER', 'RECEPTIONIST', 'CHEF', 'WAITER'];
export const MAX_LEAVE_RANGE_DAYS = 90;

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

export const ATTENDANCE_STATUS_META = {
  PRESENT: {
    label: 'Present',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  },
  LATE: {
    label: 'Late',
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
  },
  HALF_DAY: {
    label: 'Half Day',
    badgeClass: 'bg-sky-100 text-sky-900 border-sky-200',
  },
  ABSENT: {
    label: 'Absent',
    badgeClass: 'bg-red-100 text-red-800 border-red-200',
  },
  ON_LEAVE: {
    label: 'On Leave',
    badgeClass: 'bg-purple-100 text-purple-800 border-purple-200',
  },
  UNMARKED: {
    label: 'Unmarked',
    badgeClass: 'bg-stone-100 text-stone-600 border-stone-200',
  },
};

export const LEAVE_STATUS_META = {
  PENDING: {
    label: 'Pending',
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
  },
  APPROVED: {
    label: 'Approved',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  },
  REJECTED: {
    label: 'Rejected',
    badgeClass: 'bg-red-100 text-red-800 border-red-200',
  },
  CANCELLED: {
    label: 'Cancelled',
    badgeClass: 'bg-stone-100 text-stone-600 border-stone-200',
  },
};

export const LEAVE_TYPE_LABELS = {
  CASUAL: 'Casual',
  SICK: 'Sick',
  ANNUAL: 'Annual',
  UNPAID: 'Unpaid',
  OTHER: 'Other',
};

export function isWorkingStatus(status) {
  return WORKING_ATTENDANCE_STATUSES.includes(status);
}

export function isNonWorkingStatus(status) {
  return NON_WORKING_ATTENDANCE_STATUSES.includes(status);
}

export function canCheckInRow(row) {
  if (!row || row.fromApprovedLeave) return false;
  if (isNonWorkingStatus(row.status)) return false;
  if (!row.status) return true;
  return isWorkingStatus(row.status) && !row.checkInAt;
}

export function canCheckOutRow(row) {
  if (!row || row.fromApprovedLeave) return false;
  return isWorkingStatus(row.status) && Boolean(row.checkInAt) && !row.checkOutAt;
}

export function canMarkAbsentRow(row) {
  if (!row || row.fromApprovedLeave) return false;
  return !row.status;
}

export function getTodayIstDateString() {
  const ist = new Date(Date.now() + IST_OFFSET_MS);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const d = String(ist.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getCurrentIstMonth() {
  return getTodayIstDateString().slice(0, 7);
}

export function formatIstTime(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function formatIstDateTime(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function toIstTimeInput(iso) {
  if (!iso) return '';
  const dt = new Date(iso);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(dt);
  return parts === '24:00' ? '00:00' : parts;
}

export function formatMinutes(mins) {
  if (mins === null || mins === undefined) return '—';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export function calculateInclusiveDays(startDate, endDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate || '') || !/^\d{4}-\d{2}-\d{2}$/.test(endDate || '')) {
    return null;
  }
  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ey, em, ed] = endDate.split('-').map(Number);
  const s = Date.UTC(sy, sm - 1, sd);
  const e = Date.UTC(ey, em - 1, ed);
  return Math.floor((e - s) / (24 * 60 * 60 * 1000)) + 1;
}

export function validateLeaveDateRange(startDate, endDate) {
  if (!startDate) return 'Start date is required.';
  if (!endDate) return 'End date is required.';
  if (endDate < startDate) return 'End date must be on or after start date.';
  const days = calculateInclusiveDays(startDate, endDate);
  if (days === null || days < 1) return 'Enter valid calendar dates.';
  if (days > MAX_LEAVE_RANGE_DAYS) {
    return `Leave request cannot exceed ${MAX_LEAVE_RANGE_DAYS} days (selected: ${days} days).`;
  }
  return '';
}

/**
 * Builds query parameters for attendance history while strictly enforcing
 * backend mutual exclusivity: only ONE of `date`, `month`, or (`startDate`/`endDate`).
 */
export function buildAttendanceFilterParams(filters = {}) {
  const params = new URLSearchParams();
  const mode = filters.dateMode || (filters.date ? 'date' : filters.startDate || filters.endDate ? 'range' : filters.month ? 'month' : 'all');

  if (mode === 'date' && filters.date) {
    params.set('date', filters.date);
  } else if (mode === 'month' && filters.month) {
    params.set('month', filters.month);
  } else if (mode === 'range') {
    if (filters.startDate) params.set('startDate', filters.startDate);
    if (filters.endDate) params.set('endDate', filters.endDate);
  }

  if (filters.userId) params.set('userId', String(filters.userId));
  if (filters.role) params.set('role', filters.role);
  if (filters.status) params.set('status', filters.status);
  if (filters.missingCheckoutOnly) params.set('missingCheckoutOnly', 'true');
  if (filters.sortBy) params.set('sortBy', filters.sortBy);
  if (filters.sortDir) params.set('sortDir', filters.sortDir);
  if (filters.page) params.set('page', String(filters.page));
  if (filters.limit) params.set('limit', String(filters.limit));

  return params;
}

export function canReviewLeaveRequest(actor, leave) {
  if (!actor || !leave || leave.status !== 'PENDING') return false;
  if (actor.role !== 'OWNER' && actor.role !== 'RECEPTIONIST') return false;
  if (Number(leave.userId) === Number(actor.id)) return false;
  if (actor.role === 'RECEPTIONIST' && leave.userRole === 'OWNER') return false;
  return true;
}

export function canCancelLeaveRequest(actor, leave) {
  if (!actor || !leave || leave.status !== 'PENDING') return false;
  return Number(leave.userId) === Number(actor.id) || actor.role === 'OWNER';
}

export function getWaiterEligibilityLabel(waiter) {
  if (!waiter) return 'Unavailable';
  if (waiter.onApprovedLeave || waiter.attendanceStatus === 'ON_LEAVE') {
    return 'On Approved Leave';
  }
  if (waiter.availableForAssignment) {
    return 'Available';
  }
  if (waiter.attendanceStatus === 'ABSENT') {
    return 'Absent';
  }
  return 'Unmarked';
}
