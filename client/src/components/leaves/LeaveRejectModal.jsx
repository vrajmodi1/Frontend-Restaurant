import { useEffect, useState } from 'react';
import { LEAVE_TYPE_LABELS } from '../../utils/attendanceConstants.js';

export default function LeaveRejectModal({ leave, busy = false, onClose, onSubmit }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!leave) return;
    setReason('');
    setError('');
  }, [leave]);

  useEffect(() => {
    if (!leave) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [leave, busy, onClose]);

  if (!leave) return null;

  async function handleSubmit(e) {
    e.preventDefault();
    const trimmed = reason.trim();
    if (trimmed.length < 5) {
      setError('Rejection reason must be at least 5 characters.');
      return;
    }
    if (trimmed.length > 500) {
      setError('Rejection reason must be at most 500 characters.');
      return;
    }
    setError('');
    try {
      await onSubmit(leave, trimmed);
    } catch (err) {
      setError(err?.message || 'Unable to reject leave request.');
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="leave-reject-title"
    >
      <form
        onSubmit={handleSubmit}
        noValidate
        className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
      >
        <h3 id="leave-reject-title" className="text-lg font-bold text-stone-900">
          Reject Leave Request
        </h3>
        <p className="mt-1 text-xs text-stone-500">
          <strong>{leave.userName || `Staff #${leave.userId}`}</strong> · {LEAVE_TYPE_LABELS[leave.type] || leave.type} ({leave.startDate} to {leave.endDate})
        </p>

        {error && (
          <div
            role="alert"
            className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800"
          >
            {error}
          </div>
        )}

        <label htmlFor="reject-leave-reason" className="mt-4 block text-xs font-semibold text-stone-700">
          Mandatory Rejection Reason
        </label>
        <textarea
          id="reject-leave-reason"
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
          placeholder="Explain why this leave request cannot be approved (5–500 characters)…"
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
            Back
          </button>
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-50"
          >
            {busy ? 'Rejecting…' : 'Confirm Reject'}
          </button>
        </div>
      </form>
    </div>
  );
}
