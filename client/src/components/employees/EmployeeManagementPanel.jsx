import { useCallback, useEffect, useState } from 'react';
import {
  createOwnerEmployee,
  fetchAttendanceHistory,
  fetchLeaves,
  fetchOwnerEmployeeById,
  fetchOwnerEmployees,
  updateOwnerEmployee,
  updateOwnerEmployeeStatus,
} from '../../services/attendanceLeaveApi.js';

const ROLES = ['OWNER', 'RECEPTIONIST', 'CHEF', 'WAITER'];
const EMPLOYMENT_STATUSES = ['ACTIVE', 'SUSPENDED', 'TERMINATED'];

const ROLE_BADGE_CLASSES = {
  OWNER: 'bg-purple-50 text-purple-800 border-purple-200',
  RECEPTIONIST: 'bg-sky-50 text-sky-800 border-sky-200',
  CHEF: 'bg-amber-50 text-amber-800 border-amber-200',
  WAITER: 'bg-stone-100 text-stone-700 border-stone-200',
};

const STATUS_BADGE_CLASSES = {
  ACTIVE: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  SUSPENDED: 'bg-amber-50 text-amber-800 border-amber-200',
  TERMINATED: 'bg-red-50 text-red-700 border-red-200',
};

const EMPTY_FORM = {
  name: '',
  email: '',
  phone: '',
  role: 'WAITER',
  temporaryPassword: '',
  joinedOn: '',
  shift: '',
  salary: '',
};

const PHONE_RE = /^\+?[0-9][0-9\s()-]{6,19}$/;
const SALARY_RE = /^\d{1,10}(\.\d{1,2})?$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function formatSalaryInr(val) {
  if (val === null || val === undefined || val === '') return '—';
  const num = Number(val);
  if (!Number.isFinite(num)) return '—';
  return `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatDateTime(iso) {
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

function validateStrongPassword(pw) {
  if (pw.length < 12) return 'Temporary password must be at least 12 characters long.';
  if (!/[a-z]/.test(pw)) return 'Temporary password must include a lowercase letter.';
  if (!/[A-Z]/.test(pw)) return 'Temporary password must include an uppercase letter.';
  if (!/[0-9]/.test(pw)) return 'Temporary password must include a number.';
  if (!/[^A-Za-z0-9]/.test(pw)) return 'Temporary password must include a special character.';
  return '';
}

function TwoFactorBadge({ employee }) {
  if (employee.twoFactorEnabled) {
    return (
      <span className="inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
        2FA On
      </span>
    );
  }
  if (employee.mustEnrollTwoFactor) {
    return (
      <span className="inline-flex rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
        2FA Pending
      </span>
    );
  }
  return (
    <span className="inline-flex rounded-full border border-stone-200 bg-stone-50 px-2 py-0.5 text-[10px] font-semibold text-stone-600">
      2FA Off
    </span>
  );
}

export default function EmployeeManagementPanel({ onEmployeesChanged }) {
  const [employees, setEmployees] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 15, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState({ type: '', text: '' });

  // Filters
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);

  // Add / Edit modal
  const [formModal, setFormModal] = useState({ open: false, mode: 'create', employee: null });
  const [form, setForm] = useState(EMPTY_FORM);
  const [showTempPassword, setShowTempPassword] = useState(false);
  const [formError, setFormError] = useState('');
  const [formSaving, setFormSaving] = useState(false);

  // Status change modal
  const [statusModal, setStatusModal] = useState({ open: false, employee: null });
  const [targetStatus, setTargetStatus] = useState('SUSPENDED');
  const [statusReason, setStatusReason] = useState('');
  const [statusError, setStatusError] = useState('');
  const [statusSaving, setStatusSaving] = useState(false);

  // Detail modal
  const [detailModal, setDetailModal] = useState({ open: false, employee: null });
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [detailData, setDetailData] = useState(null);
  const [detailAttendance, setDetailAttendance] = useState({ records: [], summary: null, total: 0 });
  const [detailLeaves, setDetailLeaves] = useState({ requests: [], total: 0 });

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const loadEmployees = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetchOwnerEmployees({
        page,
        limit: 15,
        q: debouncedSearch || undefined,
        role: roleFilter || undefined,
        status: statusFilter || undefined,
        sortBy: 'name',
        sortDir: 'asc',
      });
      setEmployees(res.employees || []);
      setPagination(
        res.pagination || { page: 1, limit: 15, total: (res.employees || []).length, totalPages: 1 }
      );
    } catch (err) {
      setError(err?.message || 'Unable to load employees.');
    } finally {
      setLoading(false);
    }
  }, [page, debouncedSearch, roleFilter, statusFilter]);

  useEffect(() => {
    void loadEmployees();
  }, [loadEmployees]);

  function openCreateModal() {
    setFormError('');
    setShowTempPassword(false);
    setForm({ ...EMPTY_FORM });
    setFormModal({ open: true, mode: 'create', employee: null });
  }

  function openEditModal(emp) {
    setFormError('');
    setShowTempPassword(false);
    setForm({
      name: emp.name || '',
      email: emp.email || '',
      phone: emp.phone || '',
      role: emp.role || 'WAITER',
      temporaryPassword: '',
      joinedOn: emp.joinedOn || '',
      shift: emp.shift || '',
      salary: emp.salary !== null && emp.salary !== undefined ? String(emp.salary) : '',
    });
    setFormModal({ open: true, mode: 'edit', employee: emp });
  }

  function openStatusModal(emp) {
    setStatusError('');
    setStatusReason('');
    setTargetStatus(emp.employmentStatus === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE');
    setStatusModal({ open: true, employee: emp });
  }

  async function openDetailModal(emp) {
    setDetailModal({ open: true, employee: emp });
    setDetailLoading(true);
    setDetailError('');
    setDetailData(null);
    setDetailAttendance({ records: [], summary: null, total: 0 });
    setDetailLeaves({ requests: [], total: 0 });
    try {
      const [empRes, attRes, leaveRes] = await Promise.allSettled([
        fetchOwnerEmployeeById(emp.id),
        fetchAttendanceHistory({ userId: emp.id, page: 1, limit: 10 }),
        fetchLeaves({ userId: emp.id, page: 1, limit: 10 }),
      ]);

      if (empRes.status === 'fulfilled') {
        setDetailData(empRes.value);
      } else {
        setDetailError(empRes.reason?.message || 'Unable to load full employee details.');
      }

      if (attRes.status === 'fulfilled') {
        const records = attRes.value?.records || attRes.value?.items || [];
        const total = attRes.value?.pagination?.total ?? records.length;
        const summary = records.reduce((acc, r) => {
          const st = r.status || 'UNKNOWN';
          acc[st] = (acc[st] || 0) + 1;
          return acc;
        }, {});
        setDetailAttendance({ records, summary, total });
      }

      if (leaveRes.status === 'fulfilled') {
        const requests = leaveRes.value?.leaves || leaveRes.value?.requests || leaveRes.value?.items || [];
        const total = leaveRes.value?.pagination?.total ?? requests.length;
        setDetailLeaves({ requests, total });
      }
    } catch (err) {
      setDetailError(err?.message || 'Unable to load employee details.');
    } finally {
      setDetailLoading(false);
    }
  }

  async function handleSaveEmployee(e) {
    e.preventDefault();
    setFormError('');
    const name = form.name.trim();
    const email = form.email.trim().toLowerCase();
    const phone = form.phone.trim();
    const joinedOn = form.joinedOn.trim();
    const shift = form.shift.trim();
    const salary = form.salary.trim();

    if (name.length < 2 || name.length > 120) {
      setFormError('Employee name must be between 2 and 120 characters.');
      return;
    }
    if (!email || !email.includes('@')) {
      setFormError('Enter a valid email address.');
      return;
    }
    if (!PHONE_RE.test(phone)) {
      setFormError('Enter a valid phone number (7–20 characters).');
      return;
    }
    if (formModal.mode === 'create') {
      const pwErr = validateStrongPassword(form.temporaryPassword);
      if (pwErr) {
        setFormError(pwErr);
        return;
      }
    }
    if (joinedOn && !DATE_RE.test(joinedOn)) {
      setFormError('Joining date must be in YYYY-MM-DD format.');
      return;
    }
    if (shift.length > 80) {
      setFormError('Shift must be at most 80 characters.');
      return;
    }
    if (salary && !SALARY_RE.test(salary)) {
      setFormError('Salary must be a non-negative amount with at most 2 decimal places.');
      return;
    }

    setFormSaving(true);
    try {
      const basePayload = {
        name,
        email,
        phone,
        role: form.role,
        joinedOn: joinedOn || null,
        shift: shift || null,
        salary: salary || null,
      };
      if (formModal.mode === 'create') {
        await createOwnerEmployee({
          ...basePayload,
          temporaryPassword: form.temporaryPassword,
        });
        setNotice({ type: 'success', text: `Employee "${name}" created. They must change their temporary password at first login.` });
      } else {
        await updateOwnerEmployee(formModal.employee.id, basePayload);
        setNotice({ type: 'success', text: `Employee "${name}" updated.` });
      }
      setFormModal({ open: false, mode: 'create', employee: null });
      setForm({ ...EMPTY_FORM });
      await loadEmployees();
      onEmployeesChanged?.();
    } catch (err) {
      setFormError(err?.message || 'Unable to save employee.');
    } finally {
      setFormSaving(false);
    }
  }

  async function handleChangeStatus(e) {
    e.preventDefault();
    setStatusError('');
    const reason = statusReason.trim();
    if ((targetStatus === 'SUSPENDED' || targetStatus === 'TERMINATED') && reason.length < 5) {
      setStatusError('Please provide a reason of at least 5 characters when suspending or terminating an employee.');
      return;
    }
    if (targetStatus === 'ACTIVE' && reason.length > 0 && reason.length < 3) {
      setStatusError('Reason must be at least 3 characters if provided.');
      return;
    }
    setStatusSaving(true);
    try {
      await updateOwnerEmployeeStatus(statusModal.employee.id, {
        status: targetStatus,
        reason: reason || undefined,
      });
      setNotice({
        type: 'success',
        text: `Updated status for "${statusModal.employee.name}" to ${targetStatus}.`,
      });
      setStatusModal({ open: false, employee: null });
      setStatusReason('');
      await loadEmployees();
      onEmployeesChanged?.();
    } catch (err) {
      setStatusError(err?.message || 'Unable to update employment status.');
    } finally {
      setStatusSaving(false);
    }
  }

  function clearFilters() {
    setSearchInput('');
    setDebouncedSearch('');
    setRoleFilter('');
    setStatusFilter('');
    setPage(1);
  }

  const hasFilters = Boolean(searchInput.trim() || roleFilter || statusFilter);
  const detailEmp = detailData?.employee || detailModal.employee;
  const statusHistory = detailData?.statusHistory || [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:p-5">
        <div>
          <h2 className="text-lg font-bold text-stone-900">Employee Directory</h2>
          <p className="text-xs text-stone-500">
            Manage staff accounts, roles, shifts, salary, and employment status. Historical attendance and leave records are always preserved.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="rounded-xl bg-amber-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-amber-800"
        >
          + Add Employee
        </button>
      </div>

      {notice.text && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
            notice.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice({ type: '', text: '' })}
            className="text-xs font-semibold opacity-70 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Search & Filters */}
      <div className="grid gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-4">
        <input
          type="search"
          aria-label="Search employees"
          placeholder="Search name, email, or phone…"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          className="rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
        />
        <select
          aria-label="Filter by role"
          value={roleFilter}
          onChange={(e) => {
            setRoleFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-amber-600"
        >
          <option value="">All roles</option>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by employment status"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-amber-600"
        >
          <option value="">All statuses</option>
          {EMPLOYMENT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <div className="flex items-center justify-end gap-2">
          {hasFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="rounded-xl border border-stone-300 px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50"
            >
              Clear filters
            </button>
          )}
          <span className="text-xs text-stone-500">
            {pagination.total} {pagination.total === 1 ? 'employee' : 'employees'}
          </span>
        </div>
      </div>

      {/* Directory Table */}
      <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
        {error ? (
          <div className="flex flex-wrap items-center justify-between gap-3 bg-red-50 px-5 py-6 text-sm text-red-800">
            <span>{error}</span>
            <button
              type="button"
              onClick={loadEmployees}
              className="rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100"
            >
              Retry
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-stone-200 text-left text-sm">
              <thead className="bg-stone-50 text-xs font-semibold uppercase tracking-wide text-stone-600">
                <tr>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">Contact</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Joining Date</th>
                  <th className="px-4 py-3">Shift / Salary</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-stone-500">
                      Loading employees…
                    </td>
                  </tr>
                ) : employees.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-stone-500">
                      No employees match the selected filters.
                    </td>
                  </tr>
                ) : (
                  employees.map((emp) => (
                    <tr key={emp.id} className="hover:bg-stone-50/70">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-stone-900">{emp.name}</p>
                        <div className="mt-1">
                          <TwoFactorBadge employee={emp} />
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-stone-600">
                        <p>{emp.email}</p>
                        <p className="mt-0.5 font-mono text-stone-500">{emp.phone}</p>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                            ROLE_BADGE_CLASSES[emp.role] || ROLE_BADGE_CLASSES.WAITER
                          }`}
                        >
                          {emp.role}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-stone-700">{emp.joinedOn || '—'}</td>
                      <td className="px-4 py-3 text-xs text-stone-700">
                        <p>{emp.shift || '—'}</p>
                        <p className="mt-0.5 font-mono text-stone-500">
                          {formatSalaryInr(emp.salary)}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                            STATUS_BADGE_CLASSES[emp.employmentStatus] || STATUS_BADGE_CLASSES.ACTIVE
                          }`}
                        >
                          {emp.employmentStatus}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openDetailModal(emp)}
                            className="rounded-lg border border-stone-300 px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-100"
                          >
                            View
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(emp)}
                            className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => openStatusModal(emp)}
                            className="rounded-lg border border-stone-300 px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-100"
                          >
                            Status
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {!loading && !error && pagination.totalPages > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 px-4 py-3 text-xs text-stone-600">
            <span>
              Page {pagination.page} of {pagination.totalPages} ({pagination.total} total)
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={pagination.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-lg border border-stone-300 px-3 py-1 font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                className="rounded-lg border border-stone-300 px-3 py-1 font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Add / Edit Employee Modal */}
      {formModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-lg font-bold text-stone-900">
              {formModal.mode === 'create' ? 'Add Employee' : 'Edit Employee'}
            </h3>
            {formError && (
              <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {formError}
              </div>
            )}
            <form onSubmit={handleSaveEmployee} className="mt-4 space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">Full Name *</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">Email *</label>
                  <input
                    type="email"
                    required
                    value={form.email}
                    onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">Phone *</label>
                  <input
                    type="tel"
                    required
                    value={form.phone}
                    onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">Role *</label>
                  <select
                    value={form.role}
                    onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}
                    className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-amber-600"
                  >
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">Joining Date</label>
                  <input
                    type="date"
                    value={form.joinedOn}
                    onChange={(e) => setForm((f) => ({ ...f, joinedOn: e.target.value }))}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">Shift</label>
                  <input
                    type="text"
                    placeholder="e.g. Morning (9 AM - 5 PM)"
                    value={form.shift}
                    onChange={(e) => setForm((f) => ({ ...f, shift: e.target.value }))}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">Monthly Salary (INR)</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="25000.00"
                    value={form.salary}
                    onChange={(e) => setForm((f) => ({ ...f, salary: e.target.value }))}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
                  />
                </div>
              </div>

              {formModal.mode === 'create' && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    Temporary Password *
                  </label>
                  <div className="flex gap-2">
                    <input
                      type={showTempPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      value={form.temporaryPassword}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, temporaryPassword: e.target.value }))
                      }
                      className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
                    />
                    <button
                      type="button"
                      onClick={() => setShowTempPassword((v) => !v)}
                      className="rounded-xl border border-stone-300 px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                    >
                      {showTempPassword ? 'Hide' : 'Show'}
                    </button>
                  </div>
                  <p className="mt-1 text-[11px] text-stone-500">
                    Min 12 chars with uppercase, lowercase, number & special character. Staff must change it on first login.
                  </p>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setFormModal({ open: false, mode: 'create', employee: null })}
                  className="rounded-xl border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={formSaving}
                  className="rounded-xl bg-amber-700 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-800 disabled:opacity-60"
                >
                  {formSaving ? 'Saving…' : formModal.mode === 'create' ? 'Create Employee' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Employment Status Modal */}
      {statusModal.open && statusModal.employee && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-lg font-bold text-stone-900">Change Employment Status</h3>
            <p className="mt-1 text-xs text-stone-600">
              Employee: <span className="font-semibold text-stone-900">{statusModal.employee.name}</span>{' '}
              (current: <span className="font-semibold">{statusModal.employee.employmentStatus}</span>). Historical attendance and leave records are preserved.
            </p>
            {statusError && (
              <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {statusError}
              </div>
            )}
            <form onSubmit={handleChangeStatus} className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">New Status *</label>
                <select
                  value={targetStatus}
                  onChange={(e) => setTargetStatus(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-amber-600"
                >
                  {EMPLOYMENT_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Reason {targetStatus === 'ACTIVE' ? '(optional, min 3 chars if provided)' : '* (min 5 chars)'}
                </label>
                <textarea
                  rows={3}
                  value={statusReason}
                  onChange={(e) => setStatusReason(e.target.value)}
                  placeholder="Enter the reason for this employment status change…"
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setStatusModal({ open: false, employee: null })}
                  className="rounded-xl border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={statusSaving}
                  className="rounded-xl bg-amber-700 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-800 disabled:opacity-60"
                >
                  {statusSaving ? 'Updating…' : 'Update Status'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Employee Detail Modal */}
      {detailModal.open && detailEmp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-stone-900">{detailEmp.name}</h3>
                <p className="text-xs text-stone-500">
                  {detailEmp.email} · {detailEmp.phone}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailModal({ open: false, employee: null })}
                className="rounded-lg border border-stone-300 px-3 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-50"
              >
                Close
              </button>
            </div>

            {detailLoading ? (
              <p className="mt-6 text-center text-sm text-stone-500">Loading employee details…</p>
            ) : (
              <div className="mt-4 space-y-4">
                {detailError && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    {detailError}
                  </div>
                )}

                <div className="grid gap-3 rounded-xl border border-stone-200 bg-stone-50 p-4 text-xs sm:grid-cols-2">
                  <div>
                    <p className="text-stone-500">Role</p>
                    <p className="mt-0.5 font-semibold text-stone-900">{detailEmp.role}</p>
                  </div>
                  <div>
                    <p className="text-stone-500">Employment Status</p>
                    <p className="mt-0.5 font-semibold text-stone-900">{detailEmp.employmentStatus}</p>
                  </div>
                  <div>
                    <p className="text-stone-500">Joining Date</p>
                    <p className="mt-0.5 font-semibold text-stone-900">{detailEmp.joinedOn || '—'}</p>
                  </div>
                  <div>
                    <p className="text-stone-500">Shift</p>
                    <p className="mt-0.5 font-semibold text-stone-900">{detailEmp.shift || '—'}</p>
                  </div>
                  <div>
                    <p className="text-stone-500">Monthly Salary</p>
                    <p className="mt-0.5 font-mono font-semibold text-stone-900">
                      {formatSalaryInr(detailEmp.salary)}
                    </p>
                  </div>
                  <div>
                    <p className="text-stone-500">Last Login (IST)</p>
                    <p className="mt-0.5 font-semibold text-stone-900">
                      {formatDateTime(detailEmp.lastLoginAt)}
                    </p>
                  </div>
                  <div className="sm:col-span-2">
                    <p className="text-stone-500">Security / 2FA</p>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <TwoFactorBadge employee={detailEmp} />
                      {detailEmp.mustChangePassword && (
                        <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                          Must Change Password
                        </span>
                      )}
                    </div>
                  </div>
                  {detailEmp.statusReason && (
                    <div className="sm:col-span-2">
                      <p className="text-stone-500">Latest Status Reason</p>
                      <p className="mt-0.5 text-stone-800">{detailEmp.statusReason}</p>
                    </div>
                  )}
                </div>

                {/* Attendance & Leave Summaries */}
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-stone-200 p-4">
                    <h4 className="text-xs font-bold uppercase tracking-wide text-stone-700">
                      Attendance Summary (Recent)
                    </h4>
                    <p className="mt-1 text-xs text-stone-500">
                      Total records: <span className="font-semibold text-stone-900">{detailAttendance.total}</span>
                    </p>
                    {detailAttendance.summary && Object.keys(detailAttendance.summary).length > 0 ? (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {Object.entries(detailAttendance.summary).map(([st, count]) => (
                          <span
                            key={st}
                            className="rounded-full border border-stone-200 bg-stone-50 px-2 py-0.5 text-[10px] font-semibold text-stone-700"
                          >
                            {st}: {count}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-2 text-xs text-stone-400">No attendance records found.</p>
                    )}
                  </div>

                  <div className="rounded-xl border border-stone-200 p-4">
                    <h4 className="text-xs font-bold uppercase tracking-wide text-stone-700">
                      Leave Summary (Recent)
                    </h4>
                    <p className="mt-1 text-xs text-stone-500">
                      Total requests: <span className="font-semibold text-stone-900">{detailLeaves.total}</span>
                    </p>
                    {detailLeaves.requests.length > 0 ? (
                      <ul className="mt-2 space-y-1 text-xs text-stone-700">
                        {detailLeaves.requests.slice(0, 3).map((l) => (
                          <li key={l.id} className="flex items-center justify-between gap-2">
                            <span>
                              {l.type} ({l.startDate})
                            </span>
                            <span className="font-semibold text-stone-600">{l.status}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-2 text-xs text-stone-400">No leave requests found.</p>
                    )}
                  </div>
                </div>

                {statusHistory.length > 0 && (
                  <div className="rounded-xl border border-stone-200 p-4">
                    <h4 className="text-xs font-bold uppercase tracking-wide text-stone-700">
                      Account History
                    </h4>
                    <ul className="mt-2 space-y-1.5 text-xs text-stone-700">
                      {statusHistory.slice(0, 8).map((ev) => (
                        <li key={ev.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-1 last:border-b-0">
                          <span className="font-medium">{ev.action}</span>
                          <span className="text-stone-500">{formatDateTime(ev.createdAt)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
