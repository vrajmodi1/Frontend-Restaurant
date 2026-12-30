import { useEffect, useMemo, useState } from 'react';

/**
 * Filterable accessible dropdown for complete large ingredient/supplier lists.
 * Always keeps the currently selected option visible even when the search query filters it out.
 */
export default function SearchableSelect({
  options = [],
  value = '',
  onChange,
  placeholder = 'Select…',
  searchPlaceholder = 'Filter options…',
  ariaLabel,
  required = false,
  disabled = false,
  loading = false,
  error = '',
  emptyLabel = 'No matching options',
  searchable = undefined,
  resetKey = undefined,
  className = '',
}) {
  const [query, setQuery] = useState('');

  useEffect(() => {
    setQuery('');
  }, [resetKey]);

  useEffect(() => {
    if (disabled) setQuery('');
  }, [disabled]);

  const showSearch = searchable !== undefined ? searchable : options.length > 3;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) => {
      const hay = `${opt.label || ''} ${opt.searchText || ''}`.toLowerCase();
      return hay.includes(q) || String(opt.value) === String(value);
    });
  }, [options, query, value]);

  return (
    <div className={`space-y-1 ${className}`}>
      {showSearch && (
        <div className="relative">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            disabled={disabled || loading}
            placeholder={searchPlaceholder}
            aria-label={ariaLabel ? `Search ${ariaLabel}` : 'Filter options'}
            className="w-full rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1 pr-7 text-xs focus:border-amber-600 focus:bg-white focus:outline-none disabled:opacity-50"
          />
          {query && !disabled && !loading && (
            <button
              type="button"
              aria-label={ariaLabel ? `Clear ${ariaLabel} search` : 'Clear search'}
              onClick={() => setQuery('')}
              className="absolute inset-y-0 right-1.5 flex items-center text-xs font-bold text-stone-400 hover:text-stone-700"
            >
              ×
            </button>
          )}
        </div>
      )}
      <select
        aria-label={ariaLabel}
        required={required}
        disabled={disabled || loading}
        value={value}
        onChange={(e) => onChange?.(e.target.value)}
        className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-amber-600 focus:outline-none disabled:bg-stone-100 disabled:text-stone-500"
      >
        <option value="">{loading ? 'Loading…' : placeholder}</option>
        {filtered.length === 0 && !loading ? (
          <option value="" disabled>
            {emptyLabel}
          </option>
        ) : (
          filtered.map((opt) => (
            <option key={opt.value} value={opt.value} disabled={opt.disabled}>
              {opt.label}
            </option>
          ))
        )}
      </select>
      {error && <p className="text-[11px] text-red-600">{error}</p>}
    </div>
  );
}
