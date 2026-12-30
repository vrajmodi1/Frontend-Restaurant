export default function EmptyState({
  title = 'Nothing here yet',
  description = '',
  icon = null,
  actionLabel = '',
  onAction = null,
  secondaryLabel = '',
  onSecondaryAction = null,
  className = '',
}) {
  return (
    <div
      className={`staff-card flex flex-col items-center justify-center px-6 py-10 text-center ${className}`}
    >
      {icon && (
        <div
          aria-hidden="true"
          className="mb-3 flex h-11 w-11 items-center justify-center rounded-full border border-stone-200 bg-stone-50 text-stone-500"
        >
          {icon}
        </div>
      )}
      <h3 className="text-sm font-bold text-stone-900">{title}</h3>
      {description && <p className="mt-1 max-w-md text-xs text-stone-500">{description}</p>}
      {(actionLabel || secondaryLabel) && (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          {actionLabel && onAction && (
            <button type="button" onClick={onAction} className="staff-btn staff-btn-primary text-xs">
              {actionLabel}
            </button>
          )}
          {secondaryLabel && onSecondaryAction && (
            <button
              type="button"
              onClick={onSecondaryAction}
              className="staff-btn staff-btn-secondary text-xs"
            >
              {secondaryLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
