import { useEffect, useState } from 'react';
import {
  ATTENDANCE_STATUSES,
  isNonWorkingStatus,
  toIstTimeInput,
} from '../../utils/attendanceConstants.js';

export default function AttendanceCorrectionModal({ row, busy = false, onClose, onSubmit }) {
  const [status, setStatus] = useState(row?.status || 'PRESENT');
  const [checkInAt, setCheckInAt] = useState(toIstTimeInput(row?.checkInAt));
  const [checkOutAt, setCheckOutAt] = useState(toIstTimeInput(row?.checkOutAt));
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!row) return;
    setStatus(row.status || 'PRESENT');
    setCheckInAt(isNonWorkingStatus(row.status) ? '' : toIstTimeInput(row.checkInAt));
    setCheckOutAt(isNonWorkingStatus(row.status) ? '' : toIstTimeInput(row.checkOutAt));
    setReason('');
    setError('');
  }, [row]);

  useEffect(() => {
    if (!row) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [row, busy, onClose]);

  if (!row) return null;

  const nonWorking = isNonWorkingStatus(status);
  const displayName = row.name || row.userName || `Staff #${row.userId}`;
  const attendanceId = row.attendanceId ?? row.id;

  function handleStatusChange(nextStatus) {
    setStatus(nextStatus);
    setError('');
    if (isNonWorkingStatus(nextStatus)) {
      setCheckInAt('');
      setCheckOutAt('');
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 5) {
      setError('Correction reason must be at least 5 characters.');
      return;
    }
    if (trimmedReason.length > 500) {
      setError('Correction reason must be at most 500 characters.');
      return;
    }
    if (!nonWorking && checkOutAt && !checkInAt) {
      setError('Check-in time is required when setting a check-out time.');
      return;
    }
    if (!nonWorking && checkInAt && checkOutAt && checkOutAt < checkInAt) {
      setError('Check-out time cannot be earlier than check-in time.');
      return;
    }

    setError('');
    const payload = {
      status,
      reason: trimmedReason,
      checkInAt: nonWorking ? null : checkInAt || null,
      checkOutAt: nonWorking ? null : checkOutAt || null,
    };

    try {
      await onSubmit(attendanceId, payload, row);
    } catch (err) {
      setError(err?.message || 'Unable to save attendance correction.');
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="correct-attendance-title"
    >
      <form
        onSubmit={handleSubmit}
        noValidate
        className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
      >
        <h3 id="correct-attendance-title" className="text-lg font-bold text-stone-900">
          Correct Attendance — {displayName}
        </h3>
        <p className="mt-1 text-xs text-stone-500">
          {row.date ? `Date: ${row.date} · ` : ''}Original and updated values are recorded in the audit log.
        </p>

        {error && (
          <div
            role="alert"
            className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800"
          >
            {error}
          </div>
        )}

        <label
          htmlFor="correction-status"
          className="mt-4 block text-xs font-semibold text-stone-700"
        >
          Attendance Status
        </label>
        <select
          id="correction-status"
          value={status}
          onChange={(e) => handleStatusChange(e.target.value)}
          disabled={busy}
          className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-amber-600"
        >
          {ATTENDANCE_STATUSES.map((st) => (
            <option key={st} value={st}>
              {st.replace('_', ' ')}
            </option>
          ))}
        </select>

        {status === 'ON_LEAVE' && (
          <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            Setting status to <strong>ON LEAVE</strong> requires an approved leave request covering this date. Check-in and check-out times will be cleared.
          </div>
        )}

        {status === 'ABSENT' && (
          <div className="mt-3 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs text-stone-600">
            Check-in and check-out times are cleared automatically for ABSENT records.
          </div>
        )}

        {!nonWorking && (
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="correction-checkin"
                className="block text-xs font-semibold text-stone-700"
              >
                Check-in (IST)
              </label>
              <input
                id="correction-checkin"
                type="time"
                value={checkInAt}
                disabled={busy}
                onChange={(e) => {
                  setError('');
                  setCheckInAt(e.target.value);
                }}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
              />
            </div>
            <div>
              <label
                htmlFor="correction-checkout"
                className="block text-xs font-semibold text-stone-700"
              >
                Check-out (IST)
              </label>
              <input
                id="correction-checkout"
                type="time"
                value={checkOutAt}
                disabled={busy}
                onChange={(e) => {
                  setError('');
                  setCheckOutAt(e.target.value);
                }}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
              />
            </div>
          </div>
        )}

        <label
          htmlFor="correction-reason"
          className="mt-3 block text-xs font-semibold text-stone-700"
        >
          Mandatory Correction Reason
        </label>
        <textarea
          id="correction-reason"
          required
          minLength={5}
          maxLength={500}
          rows={3}
          value={reason}
          disabled={busy}
          onChange={(e) => {
            setError('');
            setReason(e.target.value);
          }}
          placeholder="Explain why this record is being corrected (5–500 characters)…"
          className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
        />
        <div className="mt-1 flex justify-between text-[11px] text-stone-500">
          <span>{reason.trim().length}/5 minimum characters</span>
          <span>{reason.trim().length}/500</span>
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-lg border border-stone-300 px-4 py-2 text-sm text-stone-700 hover:bg-stone-50 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-amber-700 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
          >
            {busy ? 'Saving…' : 'Save Correction'}
          </button>
        </div>
      </form>
    </div>
  );
}
