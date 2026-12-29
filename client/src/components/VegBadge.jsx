/**
 * Standard Indian FSSAI-style Veg / Non-Veg dietary indicator.
 */
export default function VegBadge({ isVeg, showLabel = false, size = 'sm', tone = 'light' }) {
  const boxSize = size === 'md' ? 'h-4 w-4' : 'h-3.5 w-3.5';
  const dotSize = size === 'md' ? 'h-2 w-2' : 'h-1.5 w-1.5';
  const label = isVeg ? 'Vegetarian' : 'Non-Vegetarian';

  const labelTone =
    tone === 'dark'
      ? isVeg
        ? 'text-emerald-300'
        : 'text-red-300'
      : isVeg
        ? 'text-emerald-800'
        : 'text-red-800';

  return (
    <span className="inline-flex items-center gap-1.5" title={label}>
      <span
        role="img"
        aria-label={label}
        className={`inline-flex ${boxSize} shrink-0 items-center justify-center rounded-[3px] border ${
          isVeg ? 'border-emerald-700 bg-white' : 'border-red-700 bg-white'
        }`}
      >
        <span
          aria-hidden="true"
          className={`${dotSize} rounded-full ${isVeg ? 'bg-emerald-700' : 'bg-red-700'}`}
        />
      </span>
      {showLabel && (
        <span className={`text-xs font-semibold ${labelTone}`}>{isVeg ? 'Veg' : 'Non-Veg'}</span>
      )}
    </span>
  );
}
