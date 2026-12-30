const VARIANT_CLASSES = {
  neutral: 'border-stone-200 bg-stone-100 text-stone-700',
  success: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  warning: 'border-amber-300 bg-amber-50 text-amber-900',
  danger: 'border-red-200 bg-red-50 text-red-800',
  info: 'border-sky-200 bg-sky-50 text-sky-800',
  brand: 'border-amber-300 bg-amber-100/80 text-amber-950',
  purple: 'border-purple-200 bg-purple-50 text-purple-800',
};

const DOT_CLASSES = {
  neutral: 'bg-stone-500',
  success: 'bg-emerald-600',
  warning: 'bg-amber-600',
  danger: 'bg-red-600',
  info: 'bg-sky-600',
  brand: 'bg-amber-700',
  purple: 'bg-purple-600',
};

const STATUS_VARIANT_MAP = {
  AVAILABLE: 'success',
  PAID: 'success',
  READY: 'success',
  ACTIVE: 'success',
  APPROVED: 'success',
  PRESENT: 'success',
  SERVED: 'neutral',
  INACTIVE: 'neutral',
  CLOSED: 'neutral',
  DRAFT: 'neutral',
  OCCUPIED: 'warning',
  PENDING: 'warning',
  PENDING_APPROVAL: 'warning',
  PREPARING: 'warning',
  LATE: 'warning',
  SUSPENDED: 'warning',
  PARTIALLY_RECEIVED: 'warning',
  WAITING: 'info',
  SUBMITTED: 'info',
  HALF_DAY: 'info',
  CANCELLED: 'danger',
  REJECTED: 'danger',
  ABSENT: 'danger',
  TERMINATED: 'danger',
  BILL_REQUESTED: 'purple',
  ON_LEAVE: 'purple',
  OWNER: 'purple',
  RECEPTIONIST: 'info',
  CHEF: 'warning',
  WAITER: 'success',
};

const SIZE_CLASSES = {
  sm: 'px-2 py-0.5 text-[11px]',
  md: 'px-2.5 py-0.5 text-xs',
};

export default function StatusBadge({
  status,
  label,
  variant,
  size = 'md',
  dot = false,
  className = '',
}) {
  const normalized = typeof status === 'string' ? status.trim().toUpperCase() : '';
  const resolvedVariant = variant || STATUS_VARIANT_MAP[normalized] || 'neutral';
  const displayLabel = label || (status ? String(status).replace(/_/g, ' ') : '—');

  return (
    <span
      className={`staff-badge ${VARIANT_CLASSES[resolvedVariant] || VARIANT_CLASSES.neutral} ${
        SIZE_CLASSES[size] || SIZE_CLASSES.md
      } ${className}`}
    >
      {dot && (
        <span
          aria-hidden="true"
          className={`h-1.5 w-1.5 rounded-full ${
            DOT_CLASSES[resolvedVariant] || DOT_CLASSES.neutral
          }`}
        />
      )}
      <span>{displayLabel}</span>
    </span>
  );
}
