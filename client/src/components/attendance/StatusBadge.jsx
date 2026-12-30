import {
  ATTENDANCE_STATUS_META,
  LEAVE_STATUS_META,
  LEAVE_TYPE_LABELS,
} from '../../utils/attendanceConstants.js';

export function AttendanceStatusBadge({ status, fromApprovedLeave = false }) {
  const key = status || 'UNMARKED';
  const meta = ATTENDANCE_STATUS_META[key] || ATTENDANCE_STATUS_META.UNMARKED;

  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span
        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${meta.badgeClass}`}
      >
        {meta.label}
      </span>
      {fromApprovedLeave && (
        <span className="inline-flex items-center rounded-full border border-purple-200 bg-purple-50 px-2 py-0.5 text-[10px] font-semibold text-purple-800 whitespace-nowrap">
          Approved Leave
        </span>
      )}
    </span>
  );
}

export function LeaveStatusBadge({ status }) {
  const meta = LEAVE_STATUS_META[status] || {
    label: status || 'Unknown',
    badgeClass: 'bg-stone-100 text-stone-600 border-stone-200',
  };

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${meta.badgeClass}`}
    >
      {meta.label}
    </span>
  );
}

export function LeaveTypeBadge({ type }) {
  return (
    <span className="inline-flex items-center rounded-full border border-stone-200 bg-stone-50 px-2 py-0.5 text-[11px] font-medium text-stone-700 whitespace-nowrap">
      {LEAVE_TYPE_LABELS[type] || type}
    </span>
  );
}
