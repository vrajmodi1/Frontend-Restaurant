import { apiFetch } from '../utils/api.js';
import { buildAttendanceFilterParams } from '../utils/attendanceConstants.js';

function appendIfPresent(params, key, value) {
  if (value !== undefined && value !== null && String(value).trim() !== '') {
    params.set(key, String(value).trim());
  }
}

// Self-service attendance (any authenticated active staff member)
export function fetchMyAttendance(filters = {}) {
  const qs = buildAttendanceFilterParams(filters);
  const query = qs.toString();
  return apiFetch(`/api/attendance/me${query ? `?${query}` : ''}`);
}

export function selfCheckIn(payload = {}) {
  return apiFetch('/api/attendance/me/check-in', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function selfCheckOut(payload = {}) {
  return apiFetch('/api/attendance/me/check-out', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

// Staff-wide attendance management (OWNER & RECEPTIONIST)
export function fetchAttendanceToday({ date, role, search, missingCheckoutOnly } = {}) {
  const qs = new URLSearchParams();
  appendIfPresent(qs, 'date', date);
  appendIfPresent(qs, 'role', role);
  appendIfPresent(qs, 'search', search);
  if (missingCheckoutOnly) qs.set('missingCheckoutOnly', 'true');
  const query = qs.toString();
  return apiFetch(`/api/attendance/today${query ? `?${query}` : ''}`);
}

export function fetchAttendanceSummary(month) {
  const qs = new URLSearchParams();
  appendIfPresent(qs, 'month', month);
  const query = qs.toString();
  return apiFetch(`/api/attendance/summary${query ? `?${query}` : ''}`);
}

export function fetchAttendanceHistory(filters = {}) {
  const qs = buildAttendanceFilterParams(filters);
  const query = qs.toString();
  return apiFetch(`/api/attendance${query ? `?${query}` : ''}`);
}

export function markAttendance(payload) {
  return apiFetch('/api/attendance', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function checkInStaff(payload) {
  return apiFetch('/api/attendance/check-in', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function checkOutStaff(payload) {
  return apiFetch('/api/attendance/check-out', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function correctAttendance(attendanceId, payload) {
  return apiFetch(`/api/attendance/${attendanceId}/correct`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

// Leave management endpoints
export function submitLeaveRequest(payload) {
  return apiFetch('/api/leaves', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

function buildLeaveQuery(filters = {}) {
  const qs = new URLSearchParams();
  appendIfPresent(qs, 'userId', filters.userId);
  appendIfPresent(qs, 'role', filters.role);
  appendIfPresent(qs, 'status', filters.status);
  appendIfPresent(qs, 'type', filters.type);
  appendIfPresent(qs, 'startDate', filters.startDate);
  appendIfPresent(qs, 'endDate', filters.endDate);
  appendIfPresent(qs, 'sortBy', filters.sortBy);
  appendIfPresent(qs, 'sortDir', filters.sortDir);
  appendIfPresent(qs, 'page', filters.page);
  appendIfPresent(qs, 'limit', filters.limit);
  return qs.toString();
}

export function fetchMyLeaves(filters = {}) {
  const { userId: _omitUserId, role: _omitRole, ...selfFilters } = filters;
  const query = buildLeaveQuery(selfFilters);
  return apiFetch(`/api/leaves/me${query ? `?${query}` : ''}`);
}

export function fetchLeaves(filters = {}) {
  const query = buildLeaveQuery(filters);
  return apiFetch(`/api/leaves${query ? `?${query}` : ''}`);
}

export function fetchLeaveById(id) {
  return apiFetch(`/api/leaves/${id}`);
}

export function approveLeaveRequest(id) {
  return apiFetch(`/api/leaves/${id}/approve`, {
    method: 'POST',
  });
}

export function rejectLeaveRequest(id, reason) {
  return apiFetch(`/api/leaves/${id}/reject`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

export function cancelLeaveRequest(id) {
  return apiFetch(`/api/leaves/${id}/cancel`, {
    method: 'POST',
  });
}

// Existing Owner-only employee directory for management and historical filtering
export function fetchOwnerEmployees(params = {}) {
  const qs = new URLSearchParams();
  appendIfPresent(qs, 'limit', params.limit || 20);
  appendIfPresent(qs, 'page', params.page || 1);
  appendIfPresent(qs, 'role', params.role);
  appendIfPresent(qs, 'status', params.status);
  if (params.active !== undefined && params.active !== '') {
    qs.set('active', String(params.active));
  }
  appendIfPresent(qs, 'q', params.q ?? params.search);
  appendIfPresent(qs, 'sortBy', params.sortBy);
  appendIfPresent(qs, 'sortDir', params.sortDir);
  const query = qs.toString();
  return apiFetch(`/api/owner/employees${query ? `?${query}` : ''}`);
}

export function fetchOwnerEmployeeById(employeeId) {
  return apiFetch(`/api/owner/employees/${employeeId}`);
}

export function createOwnerEmployee(payload) {
  return apiFetch('/api/owner/employees', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateOwnerEmployee(employeeId, payload) {
  return apiFetch(`/api/owner/employees/${employeeId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function updateOwnerEmployeeStatus(employeeId, { status, reason }) {
  return apiFetch(`/api/owner/employees/${employeeId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({
      status,
      ...(reason !== undefined && reason !== null && String(reason).trim() !== ''
        ? { reason: String(reason).trim() }
        : {}),
    }),
  });
}

export function resetOwnerEmployeeTwoFactor(employeeId, { reason, currentPassword, totpCode }) {
  return apiFetch(`/api/owner/employees/${employeeId}/reset-2fa`, {
    method: 'POST',
    body: JSON.stringify({
      reason,
      currentPassword,
      ...(totpCode ? { totpCode } : {}),
    }),
  });
}

export function requireOwnerEmployeeTwoFactor(employeeId, { reason, currentPassword, totpCode }) {
  return apiFetch(`/api/owner/employees/${employeeId}/require-2fa`, {
    method: 'POST',
    body: JSON.stringify({
      reason,
      currentPassword,
      ...(totpCode ? { totpCode } : {}),
    }),
  });
}
