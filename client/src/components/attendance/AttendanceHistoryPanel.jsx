import { useState } from 'react';
import {
  ATTENDANCE_STATUSES,
  STAFF_ROLES,
  formatIstTime,
  formatMinutes,
} from '../../utils/attendanceConstants.js';
import AttendanceCorrectionModal from './AttendanceCorrectionModal.jsx';
import { AttendanceStatusBadge } from './StatusBadge.jsx';

export default function AttendanceHistoryPanel({
  mode = 'staff', // 'staff' | 'self'
  records = [],
  pagination = null,
  loading = false,
  error = '',
  filters,
  onFiltersChange,
  staffOptions = [],
  monthlySummary = null,
  summaryMonth = '',
  onSummaryMonthChange,
  busy = false,
  onCorrectAttendance,
}) {
  const [correctRow, setCorrectRow] = useState(null);
  const isStaff = mode === 'staff';
  const dateMode = filters.dateMode || 'month';
  const rangeInvalid =
    dateMode === 'range' && filters.startDate && filters.endDate && filters.startDate > filters.endDate;

  function updateFilter(patch) {
    onFiltersChange({ ...filters, ...patch, page: patch.page ?? 1 });
  }

  function handleDateModeChange(nextMode) {
    const resetDates = { date: '', month: '', startDate: '', endDate: '' };
    if (nextMode === 'month') resetDates.month = summaryMonth || filters.month || '';
    if (nextMode === 'date') resetDates.date = filters.date || '';
    if (nextMode === 'range') {
      resetDates.startDate = filters.startDate || '';
      resetDates.endDate = filters.endDate || '';
    }
    updateFilter({ dateMode: nextMode, ...resetDates });
  }

  function toggleSort(field) {
    if (filters.sortBy === field) {
      updateFilter({ sortDir: filters.sortDir === 'asc' ? 'desc' : 'asc', page: 1 });
    } else {
      updateFilter({ sortBy: field, sortDir: field === 'date' ? 'desc' : 'asc', page: 1 });
    }
  }

  const sortIndicator = (field) => {
    if (filters.sortBy !== field) return '↕';
    return filters.sortDir === 'asc' ? '↑' : '↓';
  };

  return (
    <div className="space-y-6">
      {/* Monthly Summary Table (staff management mode) */}
      {isStaff && monthlySummary && (
        <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-stone-900">Monthly Attendance Summary</h2>
              <p className="text-xs text-stone-500">
                {monthlySummary.month} · {monthlySummary.daysInMonth} calendar days
              </p>
            </div>
            <input
              type="month"
              aria-label="Summary month"
              value={summaryMonth}
              onChange={(e) => onSummaryMonthChange?.(e.target.value)}
              className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm outline-none focus:border-amber-600"
            />
          </div>
          {(monthlySummary.summaries || []).length === 0 ? (
            <p className="py-6 text-center text-sm text-stone-500">No active staff summaries for this month.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-left text-sm">
                <thead className="border-b border-stone-200 text-xs text-stone-500 uppercase">
                  <tr>
                    <th className="py-2 pr-3">Staff</th>
                    <th className="py-2 pr-3">Role</th>
                    <th className="py-2 pr-3 text-right">Present</th>
                    <th className="py-2 pr-3 text-right">Late</th>
                    <th className="py-2 pr-3 text-right">Half Day</th>
                    <th className="py-2 pr-3 text-right">Absent</th>
                    <th className="py-2 pr-3 text-right">On Leave</th>
                    <th className="py-2 pr-3 text-right">No Out</th>
                    <th className="py-2 text-right">Worked</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {monthlySummary.summaries.map((s) => (
                    <tr key={s.userId}>
                      <td className="py-2.5 pr-3 font-medium text-stone-900">{s.name}</td>
                      <td className="py-2.5 pr-3 text-xs text-stone-600">{s.role}</td>
                      <td className="py-2.5 pr-3 text-right font-semibold text-emerald-700">{s.presentDays ?? 0}</td>
                      <td className="py-2.5 pr-3 text-right font-semibold text-amber-700">{s.lateDays ?? 0}</td>
                      <td className="py-2.5 pr-3 text-right font-semibold text-sky-700">{s.halfDayDays ?? 0}</td>
                      <td className="py-2.5 pr-3 text-right font-semibold text-red-700">{s.absentDays ?? 0}</td>
                      <td className="py-2.5 pr-3 text-right font-semibold text-purple-700">{s.onLeaveDays ?? 0}</td>
                      <td className="py-2.5 pr-3 text-right font-semibold text-orange-600">{s.missingCheckoutDays ?? 0}</td>
                      <td className="py-2.5 text-right text-xs whitespace-nowrap">{formatMinutes(s.totalWorkedMinutes)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Attendance History Table */}
      <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-stone-900">
            {isStaff ? 'Attendance History' : 'My Attendance History'}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Date filter mode"
              value={dateMode}
              onChange={(e) => handleDateModeChange(e.target.value)}
              className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-medium outline-none focus:border-amber-600"
            >
              <option value="month">By Month</option>
              <option value="date">Single Date</option>
              <option value="range">Date Range</option>
              <option value="all">All Dates</option>
            </select>

            {dateMode === 'month' && (
              <input
                type="month"
                aria-label="History month"
                value={filters.month || ''}
                onChange={(e) => updateFilter({ month: e.target.value })}
                className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs outline-none focus:border-amber-600"
              />
            )}

            {dateMode === 'date' && (
              <input
                type="date"
                aria-label="History date"
                value={filters.date || ''}
                onChange={(e) => updateFilter({ date: e.target.value })}
                className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs outline-none focus:border-amber-600"
              />
            )}

            {dateMode === 'range' && (
              <>
                <input
                  type="date"
                  aria-label="Start date"
                  value={filters.startDate || ''}
                  onChange={(e) => updateFilter({ startDate: e.target.value })}
                  className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs outline-none focus:border-amber-600"
                />
                <span className="text-xs text-stone-400">to</span>
                <input
                  type="date"
                  aria-label="End date"
                  value={filters.endDate || ''}
                  onChange={(e) => updateFilter({ endDate: e.target.value })}
                  className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs outline-none focus:border-amber-600"
                />
              </>
            )}

            <select
              aria-label="History status filter"
              value={filters.status || ''}
              onChange={(e) => updateFilter({ status: e.target.value })}
              className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-amber-600"
            >
              <option value="">All statuses</option>
              {ATTENDANCE_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st.replace('_', ' ')}
                </option>
              ))}
            </select>

            {isStaff && (
              <>
                <select
                  aria-label="History role filter"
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
                <select
                  aria-label="History staff filter"
                  value={filters.userId || ''}
                  onChange={(e) => updateFilter({ userId: e.target.value })}
                  className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-amber-600"
                >
                  <option value="">All staff</option>
                  {staffOptions.map((m) => (
                    <option key={m.id ?? m.userId} value={m.id ?? m.userId}>
                      {m.name} ({m.role})
                    </option>
                  ))}
                </select>
                <label className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs text-stone-700">
                  <input
                    type="checkbox"
                    checked={Boolean(filters.missingCheckoutOnly)}
                    onChange={(e) => updateFilter({ missingCheckoutOnly: e.target.checked })}
                  />
                  No check-out
                </label>
              </>
            )}
          </div>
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
          <p className="py-8 text-center text-sm text-stone-500">Loading attendance history…</p>
        ) : records.length === 0 ? (
          <p className="py-8 text-center text-sm text-stone-500">No attendance records found.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-xs">
              <thead className="border-b border-stone-200 text-stone-500 uppercase">
                <tr>
                  <th className="py-2 pr-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('date')}
                      className="inline-flex items-center gap-1 font-semibold uppercase hover:text-stone-800"
                    >
                      Date <span>{sortIndicator('date')}</span>
                    </button>
                  </th>
                  {isStaff && <th className="py-2 pr-3">Staff</th>}
                  <th className="py-2 pr-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('status')}
                      className="inline-flex items-center gap-1 font-semibold uppercase hover:text-stone-800"
                    >
                      Status <span>{sortIndicator('status')}</span>
                    </button>
                  </th>
                  <th className="py-2 pr-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('checkInAt')}
                      className="inline-flex items-center gap-1 font-semibold uppercase hover:text-stone-800"
                    >
                      Check-in <span>{sortIndicator('checkInAt')}</span>
                    </button>
                  </th>
                  <th className="py-2 pr-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('checkOutAt')}
                      className="inline-flex items-center gap-1 font-semibold uppercase hover:text-stone-800"
                    >
                      Check-out <span>{sortIndicator('checkOutAt')}</span>
                    </button>
                  </th>
                  <th className="py-2 pr-3">Worked</th>
                  {isStaff && <th className="py-2 pr-3">Marked By</th>}
                  <th className="py-2 pr-3">Correction Reason</th>
                  {isStaff && onCorrectAttendance && <th className="py-2 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {records.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 pr-3 font-medium whitespace-nowrap text-stone-900">{r.date}</td>
                    {isStaff && (
                      <td className="py-2.5 pr-3">
                        <span className="font-medium text-stone-900">{r.userName}</span>{' '}
                        <span className="text-[11px] text-stone-500">({r.userRole})</span>
                      </td>
                    )}
                    <td className="py-2.5 pr-3">
                      <div className="flex flex-wrap items-center gap-1">
                        <AttendanceStatusBadge status={r.status} />
                        {r.missingCheckout && (
                          <span className="rounded bg-orange-100 px-1.5 py-0.5 text-[10px] font-bold text-orange-800">
                            No out
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">{formatIstTime(r.checkInAt)}</td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">{formatIstTime(r.checkOutAt)}</td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">{formatMinutes(r.workedMinutes)}</td>
                    {isStaff && (
                      <td className="py-2.5 pr-3 text-stone-600">
                        {r.markedByName || '—'}
                        {r.updatedByName ? ` (edited: ${r.updatedByName})` : ''}
                      </td>
                    )}
                    <td className="py-2.5 pr-3 text-stone-600">{r.correctionReason || '—'}</td>
                    {isStaff && onCorrectAttendance && (
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setCorrectRow(r)}
                          className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-stone-700 hover:bg-stone-100 disabled:opacity-50"
                        >
                          Correct
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {pagination && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-3 text-xs text-stone-600">
            <span>
              Page {pagination.page} of {pagination.totalPages} ({pagination.total} records)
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
      </div>

      {isStaff && onCorrectAttendance && (
        <AttendanceCorrectionModal
          row={correctRow}
          busy={busy}
          onClose={() => setCorrectRow(null)}
          onSubmit={async (attendanceId, payload, row) => {
            await onCorrectAttendance(attendanceId, payload, row);
            setCorrectRow(null);
          }}
        />
      )}
    </div>
  );
}
