import { useEffect, useState } from 'react';
import {
  MARKABLE_ATTENDANCE_STATUSES,
  STAFF_ROLES,
  canCheckInRow,
  canCheckOutRow,
  canMarkAbsentRow,
  formatIstTime,
  formatMinutes,
  isNonWorkingStatus,
} from '../../utils/attendanceConstants.js';
import AttendanceCorrectionModal from './AttendanceCorrectionModal.jsx';
import { AttendanceStatusBadge } from './StatusBadge.jsx';

export default function AttendanceOverviewPanel({
  attendance,
  loading = false,
  busy = false,
  roleFilter = '',
  search = '',
  missingCheckoutOnly = false,
  onRoleFilterChange,
  onSearchChange,
  onMissingCheckoutChange,
  onCheckIn,
  onCheckOut,
  onMarkAttendance,
  onCorrectAttendance,
  onFilterByEmployee,
}) {
  const [confirmDialog, setConfirmDialog] = useState(null);
  const [confirmError, setConfirmError] = useState('');
  const [markModal, setMarkModal] = useState(null);
  const [markError, setMarkError] = useState('');
  const [correctRow, setCorrectRow] = useState(null);

  useEffect(() => {
    if (!markModal && !confirmDialog) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !busy) {
        setMarkModal(null);
        setConfirmDialog(null);
        setConfirmError('');
        setMarkError('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [markModal, confirmDialog, busy]);

  const summary = attendance?.summary;
  const rows = attendance?.staff || [];

  const summaryCards = summary
    ? [
        { label: 'Active Staff', value: summary.totalStaff, tone: 'text-stone-900' },
        { label: 'Present', value: summary.presentCount ?? 0, tone: 'text-emerald-700' },
        { label: 'Late', value: summary.lateCount ?? 0, tone: 'text-amber-700' },
        { label: 'Half Day', value: summary.halfDayCount ?? 0, tone: 'text-sky-700' },
        { label: 'Absent', value: summary.absentCount ?? 0, tone: 'text-red-700' },
        { label: 'On Leave', value: summary.onLeaveCount ?? 0, tone: 'text-purple-700' },
        { label: 'Unmarked', value: summary.unmarkedCount ?? 0, tone: 'text-stone-600' },
        { label: 'Missing Check-out', value: summary.missingCheckoutCount ?? 0, tone: 'text-orange-600' },
      ]
    : [];

  function openCheckOutConfirm(member) {
    setConfirmError('');
    setConfirmDialog({
      title: 'Confirm Check-out',
      message: `Record check-out time now (IST) for ${member.name}?`,
      confirmLabel: 'Confirm Check-out',
      tone: 'primary',
      onConfirm: async () => {
        setConfirmError('');
        try {
          await onCheckOut(member);
          setConfirmDialog(null);
        } catch (err) {
          setConfirmError(err?.message || 'Unable to record check-out.');
        }
      },
    });
  }

  function openMarkAbsentConfirm(member) {
    setConfirmError('');
    setConfirmDialog({
      title: 'Confirm Mark Absent',
      message: `Mark ${member.name} as ABSENT for ${attendance?.date || 'today'} (IST)? Changes later require Correction with a reason.`,
      confirmLabel: 'Confirm Absent',
      tone: 'danger',
      onConfirm: async () => {
        setConfirmError('');
        try {
          await onMarkAttendance({ userId: member.userId, status: 'ABSENT' });
          setConfirmDialog(null);
        } catch (err) {
          setConfirmError(err?.message || 'Unable to mark absent.');
        }
      },
    });
  }

  function openMarkModal(member) {
    setMarkError('');
    setMarkModal({
      member,
      status: 'LATE',
      checkInAt: '',
      checkOutAt: '',
    });
  }

  async function handleMarkSubmit(e) {
    e.preventDefault();
    if (!markModal) return;
    const nonWorking = isNonWorkingStatus(markModal.status);
    if (!nonWorking && markModal.checkOutAt && !markModal.checkInAt) {
      setMarkError('Check-in time is required when providing a check-out time.');
      return;
    }
    if (!nonWorking && markModal.checkInAt && markModal.checkOutAt && markModal.checkOutAt < markModal.checkInAt) {
      setMarkError('Check-out time cannot be earlier than check-in time.');
      return;
    }
    setMarkError('');
    try {
      const payload = {
        userId: markModal.member.userId,
        status: markModal.status,
      };
      if (!nonWorking) {
        if (markModal.checkInAt) payload.checkInAt = markModal.checkInAt;
        if (markModal.checkOutAt) payload.checkOutAt = markModal.checkOutAt;
      }
      await onMarkAttendance(payload);
      setMarkModal(null);
    } catch (err) {
      setMarkError(err?.message || 'Unable to mark attendance.');
    }
  }

  return (
    <div className="space-y-6">
      {/* All 8 Attendance Summary Metrics */}
      {summary && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {summaryCards.map((c) => (
            <div
              key={c.label}
              className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm"
            >
              <p className="text-xs font-medium text-stone-500">{c.label}</p>
              <p className={`mt-1 text-2xl font-bold ${c.tone}`}>{c.value}</p>
            </div>
          ))}
        </div>
      )}

      <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-stone-900">
              Today&apos;s Attendance ({attendance?.date || 'IST'})
            </h2>
            <p className="mt-0.5 text-xs text-stone-500">
              Unmarked staff are never automatically marked absent. Approved leaves display as On Leave.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              aria-label="Search staff"
              placeholder="Search staff…"
              value={search}
              onChange={(e) => onSearchChange?.(e.target.value)}
              className="w-full rounded-lg border border-stone-300 px-3 py-1.5 text-sm outline-none focus:border-amber-600 sm:w-48"
            />
            <select
              aria-label="Filter by role"
              value={roleFilter}
              onChange={(e) => onRoleFilterChange?.(e.target.value)}
              className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-amber-600"
            >
              <option value="">All roles</option>
              {STAFF_ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <label className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-700">
              <input
                type="checkbox"
                checked={missingCheckoutOnly}
                onChange={(e) => onMissingCheckoutChange?.(e.target.checked)}
              />
              Missing check-out
            </label>
          </div>
        </div>

        {loading ? (
          <p className="py-8 text-center text-sm text-stone-500">Loading today&apos;s attendance…</p>
        ) : rows.length === 0 ? (
          <p className="py-8 text-center text-sm text-stone-500">
            No staff members match the current attendance filters.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead className="border-b border-stone-200 text-xs text-stone-500 uppercase">
                <tr>
                  <th className="py-2 pr-3">Staff</th>
                  <th className="py-2 pr-3">Role</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Check-in</th>
                  <th className="py-2 pr-3">Check-out</th>
                  <th className="py-2 pr-3">Worked</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {rows.map((m) => (
                  <tr key={m.userId}>
                    <td className="py-3 pr-3 font-medium text-stone-900">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {onFilterByEmployee ? (
                          <button
                            type="button"
                            onClick={() => onFilterByEmployee(m)}
                            className="text-left hover:text-amber-700 hover:underline"
                          >
                            {m.name}
                          </button>
                        ) : (
                          <span>{m.name}</span>
                        )}
                        {m.missingCheckout && (
                          <span className="rounded bg-orange-100 px-1.5 py-0.5 text-[10px] font-bold text-orange-800 whitespace-nowrap">
                            No check-out
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 pr-3 text-xs text-stone-600">{m.role}</td>
                    <td className="py-3 pr-3">
                      <AttendanceStatusBadge
                        status={m.status}
                        fromApprovedLeave={Boolean(m.fromApprovedLeave)}
                      />
                    </td>
                    <td className="py-3 pr-3 text-xs whitespace-nowrap">{formatIstTime(m.checkInAt)}</td>
                    <td className="py-3 pr-3 text-xs whitespace-nowrap">{formatIstTime(m.checkOutAt)}</td>
                    <td className="py-3 pr-3 text-xs whitespace-nowrap">{formatMinutes(m.workedMinutes)}</td>
                    <td className="py-3 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        {canCheckInRow(m) && onCheckIn && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onCheckIn(m)}
                            className="rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                          >
                            Check In
                          </button>
                        )}
                        {canMarkAbsentRow(m) && onMarkAttendance && (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => openMarkModal(m)}
                              className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                            >
                              Mark Status
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => openMarkAbsentConfirm(m)}
                              className="rounded-lg border border-red-300 bg-white px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                            >
                              Mark Absent
                            </button>
                          </>
                        )}
                        {canCheckOutRow(m) && onCheckOut && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => openCheckOutConfirm(m)}
                            className="rounded-lg bg-sky-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
                          >
                            Check Out
                          </button>
                        )}
                        {m.attendanceId && onCorrectAttendance && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setCorrectRow({ ...m, date: attendance?.date })}
                            className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-100 disabled:opacity-50"
                          >
                            Correct
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal: Mark Status (PRESENT / LATE / HALF_DAY / ABSENT) */}
      {markModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mark-status-title"
        >
          <form
            onSubmit={handleMarkSubmit}
            noValidate
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
          >
            <h3 id="mark-status-title" className="text-lg font-bold text-stone-900">
              Mark Attendance — {markModal.member.name}
            </h3>
            <p className="mt-1 text-xs text-stone-500">
              Date: {attendance?.date || 'Today (IST)'}. ON LEAVE is set automatically when a leave request is approved.
            </p>
            {markError && (
              <div
                role="alert"
                className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800"
              >
                {markError}
              </div>
            )}
            <label htmlFor="mark-status-select" className="mt-4 block text-xs font-semibold text-stone-700">
              Status
            </label>
            <select
              id="mark-status-select"
              value={markModal.status}
              onChange={(e) => {
                const next = e.target.value;
                setMarkError('');
                setMarkModal((prev) => ({
                  ...prev,
                  status: next,
                  ...(isNonWorkingStatus(next) ? { checkInAt: '', checkOutAt: '' } : {}),
                }));
              }}
              className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-amber-600"
            >
              {MARKABLE_ATTENDANCE_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st.replace('_', ' ')}
                </option>
              ))}
            </select>

            {!isNonWorkingStatus(markModal.status) && (
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="mark-checkin" className="block text-xs font-semibold text-stone-700">
                    Check-in (IST, optional)
                  </label>
                  <input
                    id="mark-checkin"
                    type="time"
                    value={markModal.checkInAt}
                    onChange={(e) => {
                      setMarkError('');
                      setMarkModal((prev) => ({ ...prev, checkInAt: e.target.value }));
                    }}
                    className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
                  />
                </div>
                <div>
                  <label htmlFor="mark-checkout" className="block text-xs font-semibold text-stone-700">
                    Check-out (IST, optional)
                  </label>
                  <input
                    id="mark-checkout"
                    type="time"
                    value={markModal.checkOutAt}
                    onChange={(e) => {
                      setMarkError('');
                      setMarkModal((prev) => ({ ...prev, checkOutAt: e.target.value }));
                    }}
                    className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
                  />
                </div>
              </div>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setMarkModal(null)}
                className="rounded-lg border border-stone-300 px-4 py-2 text-sm text-stone-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-amber-700 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
              >
                {busy ? 'Saving…' : 'Save Attendance'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Correction */}
      <AttendanceCorrectionModal
        row={correctRow}
        busy={busy}
        onClose={() => setCorrectRow(null)}
        onSubmit={async (attendanceId, payload, row) => {
          await onCorrectAttendance(attendanceId, payload, row);
          setCorrectRow(null);
        }}
      />

      {/* In-app Confirmation Modal */}
      {confirmDialog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-lg font-bold text-stone-900">{confirmDialog.title}</h3>
            <p className="mt-2 text-sm text-stone-600">{confirmDialog.message}</p>
            {confirmError && (
              <div
                role="alert"
                className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800"
              >
                {confirmError}
              </div>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setConfirmError('');
                  setConfirmDialog(null);
                }}
                className="rounded-lg border border-stone-300 px-4 py-2 text-sm text-stone-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={confirmDialog.onConfirm}
                className={`rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 ${
                  confirmDialog.tone === 'danger'
                    ? 'bg-red-700 hover:bg-red-800'
                    : 'bg-sky-700 hover:bg-sky-800'
                }`}
              >
                {busy ? 'Processing…' : confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
