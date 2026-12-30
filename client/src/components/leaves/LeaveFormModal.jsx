import { useEffect, useState } from 'react';
import {
  LEAVE_TYPES,
  LEAVE_TYPE_LABELS,
  MAX_LEAVE_RANGE_DAYS,
  calculateInclusiveDays,
  getTodayIstDateString,
  validateLeaveDateRange,
} from '../../utils/attendanceConstants.js';

export default function LeaveFormModal({ open, busy = false, onClose, onSubmit }) {
  const today = getTodayIstDateString();
  const [type, setType] = useState('CASUAL');
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    const current = getTodayIstDateString();
    setType('CASUAL');
    setStartDate(current);
    setEndDate(current);
    setReason('');
    setError('');
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);

  if (!open) return null;

  const dayCount = calculateInclusiveDays(startDate, endDate);
  const validDayCount = dayCount !== null && dayCount >= 1 ? dayCount : null;

  async function handleSubmit(e) {
    e.preventDefault();
    const dateError = validateLeaveDateRange(startDate, endDate);
    if (dateError) {
      setError(dateError);
      return;
    }
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 5) {
      setError('Leave reason must be at least 5 characters.');
      return;
    }
    if (trimmedReason.length > 1000) {
      setError('Leave reason must be at most 1000 characters.');
      return;
    }

    setError('');
    try {
      await onSubmit({ type, startDate, endDate, reason: trimmedReason });
    } catch (err) {
      setError(err?.message || 'Unable to submit leave request.');
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="leave-form-title"
    >
      <form
        onSubmit={handleSubmit}
        noValidate
        className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
      >
        <h3 id="leave-form-title" className="text-lg font-bold text-stone-900">
          Apply for Leave
        </h3>
        <p className="mt-1 text-xs text-stone-500">
          Submit a leave request (maximum {MAX_LEAVE_RANGE_DAYS} consecutive days). Overlapping PENDING or APPROVED requests are not permitted.
        </p>

        {error && (
          <div
            role="alert"
            className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800"
          >
            {error}
          </div>
        )}

        <label htmlFor="leave-type" className="mt-4 block text-xs font-semibold text-stone-700">
          Leave Type
        </label>
        <select
          id="leave-type"
          value={type}
          disabled={busy}
          onChange={(e) => {
            setError('');
            setType(e.target.value);
          }}
          className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-amber-600"
        >
          {LEAVE_TYPES.map((t) => (
            <option key={t} value={t}>
              {LEAVE_TYPE_LABELS[t]}
            </option>
          ))}
        </select>

        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="leave-start" className="block text-xs font-semibold text-stone-700">
              Start Date
            </label>
            <input
              id="leave-start"
              type="date"
              required
              value={startDate}
              disabled={busy}
              onChange={(e) => {
                setError('');
                setStartDate(e.target.value);
              }}
              className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
            />
          </div>
          <div>
            <label htmlFor="leave-end" className="block text-xs font-semibold text-stone-700">
              End Date
            </label>
            <input
              id="leave-end"
              type="date"
              required
              value={endDate}
              disabled={busy}
              onChange={(e) => {
                setError('');
                setEndDate(e.target.value);
              }}
              className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
            />
          </div>
        </div>

        {validDayCount !== null && (
          <p
            className={`mt-2 text-xs font-medium ${
              validDayCount > MAX_LEAVE_RANGE_DAYS ? 'text-red-700' : 'text-stone-600'
            }`}
          >
            Duration: <strong>{validDayCount}</strong> {validDayCount === 1 ? 'day' : 'days'} (inclusive)
          </p>
        )}

        <label htmlFor="leave-reason" className="mt-3 block text-xs font-semibold text-stone-700">
          Reason
        </label>
        <textarea
          id="leave-reason"
          required
          minLength={5}
          maxLength={1000}
          rows={3}
          value={reason}
          disabled={busy}
          onChange={(e) => {
            setError('');
            setReason(e.target.value);
          }}
          placeholder="Briefly describe the reason for leave (5–1000 characters)…"
          className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
        />
        <div className="mt-1 flex justify-between text-[11px] text-stone-500">
          <span>{reason.trim().length}/5 minimum characters</span>
          <span>{reason.trim().length}/1000</span>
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
            {busy ? 'Submitting…' : 'Submit Request'}
          </button>
        </div>
      </form>
    </div>
  );
}
