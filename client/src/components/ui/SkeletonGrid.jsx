const GRID_COLS = {
  1: 'grid-cols-1',
  2: 'grid-cols-1 sm:grid-cols-2',
  3: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3',
  4: 'grid-cols-2 sm:grid-cols-4',
};

export default function SkeletonGrid({
  variant = 'cards', // 'cards' | 'kpis' | 'table' | 'list'
  count = 6,
  columns = 3,
  label = 'Loading content…',
  className = '',
}) {
  const items = Array.from({ length: count }, (_, idx) => idx);

  if (variant === 'table') {
    return (
      <div
        role="status"
        aria-label={label}
        className={`staff-card overflow-hidden p-4 ${className}`}
      >
        <span className="sr-only">{label}</span>
        <div className="space-y-3">
          <div className="h-4 w-1/3 animate-pulse rounded bg-stone-200" />
          {items.map((n) => (
            <div key={n} className="h-10 animate-pulse rounded-lg bg-stone-100" />
          ))}
        </div>
      </div>
    );
  }

  if (variant === 'list') {
    return (
      <div role="status" aria-label={label} className={`space-y-3 ${className}`}>
        <span className="sr-only">{label}</span>
        {items.map((n) => (
          <div key={n} className="staff-card h-20 animate-pulse bg-stone-100/80 p-4" />
        ))}
      </div>
    );
  }

  if (variant === 'kpis') {
    return (
      <div
        role="status"
        aria-label={label}
        className={`grid gap-3 ${GRID_COLS[columns] || GRID_COLS[4]} ${className}`}
      >
        <span className="sr-only">{label}</span>
        {items.map((n) => (
          <div key={n} className="staff-card space-y-2 p-4">
            <div className="h-3 w-20 animate-pulse rounded bg-stone-200" />
            <div className="h-7 w-16 animate-pulse rounded bg-stone-200" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-label={label}
      className={`grid gap-4 ${GRID_COLS[columns] || GRID_COLS[3]} ${className}`}
    >
      <span className="sr-only">{label}</span>
      {items.map((n) => (
        <div key={n} className="staff-card space-y-3 p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="h-4 w-28 animate-pulse rounded bg-stone-200" />
            <div className="h-5 w-16 animate-pulse rounded-full bg-stone-200" />
          </div>
          <div className="h-16 animate-pulse rounded-xl bg-stone-100" />
          <div className="flex gap-2">
            <div className="h-8 w-20 animate-pulse rounded-lg bg-stone-200" />
            <div className="h-8 w-20 animate-pulse rounded-lg bg-stone-100" />
          </div>
        </div>
      ))}
    </div>
  );
}
