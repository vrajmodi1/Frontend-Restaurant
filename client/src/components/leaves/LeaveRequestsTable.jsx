import { useEffect, useState } from 'react';
import {
  LEAVE_STATUSES,
  LEAVE_TYPES,
  LEAVE_TYPE_LABELS,
  STAFF_ROLES,
  canCancelLeaveRequest,
  canReviewLeaveRequest,
  formatIstDateTime,
} from '../../utils/attendanceConstants.js';
import { LeaveStatusBadge, LeaveTypeBadge } from '../attendance/StatusBadge.jsx';
import LeaveRejectModal from './LeaveRejectModal.jsx';

export default function LeaveRequestsTable({
  mode = 'staff', // 'staff' | 'self'
  actor,
  leaves = [],
  pagination = null,
  loading = false,
  busy = false,
  error = '',
  filters,
  onFiltersChange,
  employeeOptions = [],
  onApprove,
  onReject,
  onCancel,
  title,
  emptyMessage = 'No leave requests found.',
  headerAction = null,
}) {
  const [selectedLeave, setSelectedLeave] = useState(null);
  const [rejectTarget, setRejectTarget] = useState(null);
  const [confirmAction, setConfirmAction] = useState(null); // { type: 'approve'|'cancel', leave }
  const [confirmError, setConfirmError] = useState('');

  const isStaff = mode === 'staff';
  const rangeInvalid =
    Boolean(filters.startDate && filters.endDate && filters.startDate > filters.endDate);

  useEffect(() => {
    if (!selectedLeave && !confirmAction) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !busy) {
        setSelectedLeave(null);
        setConfirmAction(null);
        setConfirmError('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedLeave, confirmAction, busy]);

  function updateFilter(patch) {
    onFiltersChange({ ...filters, ...patch, page: patch.page ?? 1 });
  }

  function toggleSort(field) {
    if (filters.sortBy === field) {
      updateFilter({ sortDir: filters.sortDir === 'asc' ? 'desc' : 'asc', page: 1 });
    } else {
      updateFilter({ sortBy: field, sortDir: 'desc', page: 1 });
    }
  }

  const sortIndicator = (field) => {
    if (filters.sortBy !== field) return '↕';
    return filters.sortDir === 'asc' ? '↑' : '↓';
  };

  function getRestrictionNote(leave) {
    if (!isStaff || leave.status !== 'PENDING') return '';
    if (Number(leave.userId) === Number(actor?.id)) return 'Own request';
    if (actor?.role === 'RECEPTIONIST' && leave.userRole === 'OWNER') return 'Owner only';
    return '';
  }

  async function handleConfirmSubmit() {
    if (!confirmAction) return;
    setConfirmError('');
    try {
      if (confirmAction.type === 'approve') {
        await onApprove(confirmAction.leave);
      } else {
        await onCancel(confirmAction.leave);
      }
      setConfirmAction(null);
    } catch (err) {
      setConfirmError(err?.message || 'Unable to complete action.');
    }
  }

  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-stone-900">
            {title || (isStaff ? 'Leave Requests' : 'My Leave Requests')}
          </h2>
          {isStaff && (
            <p className="mt-0.5 text-xs text-stone-500">
              Self-approval and self-rejection are disabled. Approving creates ON LEAVE attendance for uncovered dates.
            </p>
          )}
        </div>
        {headerAction}
      </div>

      {/* Filters */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <select
          aria-label="Filter leave status"
          value={filters.status || ''}
          onChange={(e) => updateFilter({ status: e.target.value })}
          className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-amber-600"
        >
          <option value="">All statuses</option>
          {LEAVE_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter leave type"
          value={filters.type || ''}
          onChange={(e) => updateFilter({ type: e.target.value })}
          className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-amber-600"
        >
          <option value="">All types</option>
          {LEAVE_TYPES.map((t) => (
            <option key={t} value={t}>
              {LEAVE_TYPE_LABELS[t]}
            </option>
          ))}
        </select>

        {isStaff && (
          <>
            <select
              aria-label="Filter leave role"
              value={filters.role || ''}
              onChange={(e) => updateFilter({ role: e.target.value })}
              className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-amber-600"
            >
              <option value="">All roles</option>
              {STAFF_ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>

            {employeeOptions.length > 0 && (
              <select
                aria-label="Filter leave employee"
                value={filters.userId || ''}
                onChange={(e) => updateFilter({ userId: e.target.value })}
                className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-amber-600"
              >
                <option value="">All employees</option>
                {employeeOptions.map((emp) => (
                  <option key={emp.id ?? emp.userId} value={emp.id ?? emp.userId}>
                    {emp.name} ({emp.role})
                  </option>
                ))}
              </select>
            )}
          </>
        )}

        <input
          type="date"
          aria-label="Leave filter start date"
          value={filters.startDate || ''}
          onChange={(e) => updateFilter({ startDate: e.target.value })}
          className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs outline-none focus:border-amber-600"
        />
        <span className="text-xs text-stone-400">to</span>
        <input
          type="date"
          aria-label="Leave filter end date"
          value={filters.endDate || ''}
          onChange={(e) => updateFilter({ endDate: e.target.value })}
          className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs outline-none focus:border-amber-600"
        />

        {(filters.status || filters.type || filters.role || filters.userId || filters.startDate || filters.endDate) && (
          <button
            type="button"
            onClick={() =>
              updateFilter({
                status: '',
                type: '',
                role: '',
                userId: '',
                startDate: '',
                endDate: '',
              })
            }
            className="text-xs font-semibold text-amber-700 hover:underline"
          >
            Clear filters
          </button>
        )}
      </div>

      {(error || rangeInvalid) && (
        <div
          role="alert"
          className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800"
        >
          {rangeInvalid ? 'Start date must be on or before end date.' : error}
        </div>
      )}

      {loading ? (
        <p className="py-8 text-center text-sm text-stone-500">Loading leave requests…</p>
      ) : leaves.length === 0 ? (
        <p className="py-8 text-center text-sm text-stone-500">{emptyMessage}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[740px] text-left text-xs">
            <thead className="border-b border-stone-200 text-stone-500 uppercase">
              <tr>
                {isStaff && <th className="py-2 pr-3">Employee</th>}
                <th className="py-2 pr-3">Type</th>
                <th className="py-2 pr-3">
                  <button
                    type="button"
                    onClick={() => toggleSort('startDate')}
                    className="inline-flex items-center gap-1 font-semibold uppercase hover:text-stone-800"
                  >
                    Dates <span>{sortIndicator('startDate')}</span>
                  </button>
                </th>
                <th className="py-2 pr-3">Days</th>
                <th className="py-2 pr-3">
                  <button
                    type="button"
                    onClick={() => toggleSort('status')}
                    className="inline-flex items-center gap-1 font-semibold uppercase hover:text-stone-800"
                  >
                    Status <span>{sortIndicator('status')}</span>
                  </button>
                </th>
                <th className="py-2 pr-3">Reason / Notes</th>
                <th className="py-2 pr-3">
                  <button
                    type="button"
                    onClick={() => toggleSort('createdAt')}
                    className="inline-flex items-center gap-1 font-semibold uppercase hover:text-stone-800"
                  >
                    Requested <span>{sortIndicator('createdAt')}</span>
                  </button>
                </th>
                <th className="py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {leaves.map((leave) => {
                const reviewAllowed = isStaff && canReviewLeaveRequest(actor, leave);
                const cancelAllowed = canCancelLeaveRequest(actor, leave);
                const restrictionNote = getRestrictionNote(leave);

                return (
                  <tr key={leave.id} className="align-top">
                    {isStaff && (
                      <td className="py-3 pr-3">
                        <p className="font-medium text-stone-900">{leave.userName}</p>
                        <p className="text-[11px] text-stone-500">{leave.userRole}</p>
                      </td>
                    )}
                    <td className="py-3 pr-3">
                      <LeaveTypeBadge type={leave.type} />
                    </td>
                    <td className="py-3 pr-3 whitespace-nowrap text-stone-800">
                      {leave.startDate === leave.endDate
                        ? leave.startDate
                        : `${leave.startDate} → ${leave.endDate}`}
                    </td>
                    <td className="py-3 pr-3 font-semibold text-stone-700">{leave.dayCount}</td>
                    <td className="py-3 pr-3">
                      <LeaveStatusBadge status={leave.status} />
                    </td>
                    <td className="max-w-[220px] py-3 pr-3 text-stone-700">
                      <p className="line-clamp-2">{leave.reason}</p>
                      {leave.status === 'REJECTED' && leave.rejectionReason && (
                        <p className="mt-1 rounded bg-red-50 px-2 py-1 text-[11px] font-medium text-red-800">
                          Rejected: {leave.rejectionReason}
                        </p>
                      )}
                      {leave.reviewerName && leave.reviewedAt && (
                        <p className="mt-1 text-[10px] text-stone-500">
                          Reviewed by {leave.reviewerName}
                        </p>
                      )}
                    </td>
                    <td className="py-3 pr-3 whitespace-nowrap text-stone-500">
                      {formatIstDateTime(leave.createdAt)}
                    </td>
                    <td className="py-3 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedLeave(leave)}
                          className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-stone-700 hover:bg-stone-100"
                        >
                          Details
                        </button>
                        {reviewAllowed && onApprove && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setConfirmError('');
                              setConfirmAction({ type: 'approve', leave });
                            }}
                            className="rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                          >
                            Approve
                          </button>
                        )}
                        {reviewAllowed && onReject && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setRejectTarget(leave)}
                            className="rounded-lg border border-red-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                          >
                            Reject
                          </button>
                        )}
                        {restrictionNote && (
                          <span className="rounded bg-stone-100 px-2 py-0.5 text-[10px] font-medium text-stone-500 whitespace-nowrap">
                            {restrictionNote}
                          </span>
                        )}
                        {cancelAllowed && onCancel && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setConfirmError('');
                              setConfirmAction({ type: 'cancel', leave });
                            }}
                            className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-stone-700 hover:border-red-300 hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {pagination && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-3 text-xs text-stone-600">
          <span>
            Page {pagination.page} of {pagination.totalPages} ({pagination.total} requests)
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={loading || pagination.page <= 1}
              onClick={() => updateFilter({ page: pagination.page - 1 })}
              className="rounded-lg border border-stone-300 px-3 py-1 hover:bg-stone-50 disabled:opacity-40"
            >
              Prev
            </button>
            <button
              type="button"
              disabled={loading || pagination.page >= pagination.totalPages}
              onClick={() => updateFilter({ page: pagination.page + 1 })}
              className="rounded-lg border border-stone-300 px-3 py-1 hover:bg-stone-50 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      )}

      {/* Detail Modal */}
      {selectedLeave && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="leave-detail-title"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="leave-detail-title" className="text-lg font-bold text-stone-900">
                  Leave Request #{selectedLeave.id}
                </h3>
                <p className="text-xs text-stone-500">
                  {selectedLeave.userName} ({selectedLeave.userRole})
                </p>
              </div>
              <LeaveStatusBadge status={selectedLeave.status} />
            </div>

            <dl className="mt-4 space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <dt className="text-stone-500">Type</dt>
                <dd className="font-semibold text-stone-900">
                  {LEAVE_TYPE_LABELS[selectedLeave.type] || selectedLeave.type}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-stone-500">Dates</dt>
                <dd className="font-semibold text-stone-900">
                  {selectedLeave.startDate} to {selectedLeave.endDate} ({selectedLeave.dayCount} day{selectedLeave.dayCount === 1 ? '' : 's'})
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-stone-500">Submitted</dt>
                <dd className="text-stone-700">{formatIstDateTime(selectedLeave.createdAt)}</dd>
              </div>
              {selectedLeave.reviewerName && (
                <div className="flex justify-between gap-2">
                  <dt className="text-stone-500">Reviewed By</dt>
                  <dd className="text-stone-700">
                    {selectedLeave.reviewerName} ({formatIstDateTime(selectedLeave.reviewedAt)})
                  </dd>
                </div>
              )}
              <div className="border-t border-stone-100 pt-2">
                <dt className="text-stone-500">Reason</dt>
                <dd className="mt-1 whitespace-pre-wrap text-stone-800">{selectedLeave.reason}</dd>
              </div>
              {selectedLeave.rejectionReason && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3">
                  <dt className="font-semibold text-red-800">Rejection Reason</dt>
                  <dd className="mt-1 whitespace-pre-wrap text-red-900">
                    {selectedLeave.rejectionReason}
                  </dd>
                </div>
              )}
            </dl>

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedLeave(null)}
                className="rounded-lg border border-stone-300 px-4 py-2 text-sm text-stone-700 hover:bg-stone-50"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reject Modal */}
      <LeaveRejectModal
        leave={rejectTarget}
        busy={busy}
        onClose={() => setRejectTarget(null)}
        onSubmit={async (leave, reason) => {
          await onReject(leave, reason);
          setRejectTarget(null);
        }}
      />

      {/* Approve / Cancel Confirmation Modal */}
      {confirmAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-lg font-bold text-stone-900">
              {confirmAction.type === 'approve' ? 'Approve Leave Request' : 'Cancel Leave Request'}
            </h3>
            <p className="mt-2 text-sm text-stone-600">
              {confirmAction.type === 'approve'
                ? `Approve ${LEAVE_TYPE_LABELS[confirmAction.leave.type] || confirmAction.leave.type} leave for ${confirmAction.leave.userName} (${confirmAction.leave.startDate} to ${confirmAction.leave.endDate})? ON LEAVE attendance records will be created for uncovered dates.`
                : `Cancel the pending leave request (${confirmAction.leave.startDate} to ${confirmAction.leave.endDate})?`}
            </p>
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
                  setConfirmAction(null);
                }}
                className="rounded-lg border border-stone-300 px-4 py-2 text-sm text-stone-700"
              >
                Back
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleConfirmSubmit}
                className={`rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 ${
                  confirmAction.type === 'approve'
                    ? 'bg-emerald-700 hover:bg-emerald-800'
                    : 'bg-red-700 hover:bg-red-800'
                }`}
              >
                {busy
                  ? 'Processing…'
                  : confirmAction.type === 'approve'
                    ? 'Confirm Approve'
                    : 'Confirm Cancel'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
