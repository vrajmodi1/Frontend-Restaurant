import { useState } from 'react';
import { BRAND_ASSETS } from '../constants/brandAssets.js';
import { formatInr } from '../utils/formatters.js';
import { hasGenuineSignatureSignal, resolveDishImage } from '../utils/menuSelection.js';
import VegBadge from './VegBadge.jsx';
import { LuxuryImage } from './customer/Reveal.jsx';

// Preserved re-export for existing staff pages importing formatInr from DishCard.
// eslint-disable-next-line react-refresh/only-export-components
export { formatInr };

const CATEGORY_GRADIENTS = {
  Starters: 'from-[#231911] via-[#14110E] to-[#322215]',
  'Main Course': 'from-[#261711] via-[#14110E] to-[#361E14]',
  'Breads & Rice': 'from-[#221C12] via-[#13110E] to-[#312818]',
  Desserts: 'from-[#25171A] via-[#141010] to-[#341F21]',
  Beverages: 'from-[#161F19] via-[#111311] to-[#232D23]',
};

export default function DishCard({ item, featured = false }) {
  const [imageFailed, setImageFailed] = useState(false);
  const resolvedImageSrc = resolveDishImage(item);
  const showImage = Boolean(resolvedImageSrc) && !imageFailed;
  const gradient =
    CATEGORY_GRADIENTS[item.categoryName] || 'from-[#211A14] via-[#12100E] to-[#2B2219]';
  const showSignatureBadge = featured && hasGenuineSignatureSignal(item);
  const signatureLabel = item?.isBestseller ? 'Bestseller' : 'Chef Signature';

  const initials = (item.name || 'SC')
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');

  return (
    <article
      className={`group relative flex h-full flex-col overflow-hidden rounded-2xl border bg-[#141210] ring-1 ring-white/5 transition-[border-color,box-shadow] duration-300 ease-out ring-inset hover:border-[#E4C590]/70 hover:ring-[#E4C590]/25 ${
        item.available ? 'border-[#9F783C]/30' : 'border-white/10 opacity-75'
      }`}
    >
      <div className="relative aspect-[5/4] w-full overflow-hidden bg-[#0D0C0B]">
        {showImage ? (
          <>
            <LuxuryImage
              src={resolvedImageSrc}
              alt={item.name}
              loading="lazy"
              onError={() => setImageFailed(true)}
              className="sc-dish-image h-full w-full object-cover brightness-[1.15] contrast-[1.05] saturate-[1.08]"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#141210]/45 via-transparent to-transparent"
            />
          </>
        ) : (
          <div
            className={`relative flex h-full w-full flex-col items-center justify-center bg-gradient-to-br ${gradient} p-4 text-center`}
            aria-hidden="true"
          >
            <div
              style={{ backgroundImage: `url(${BRAND_ASSETS.imgPatternSvg})` }}
              className="pointer-events-none absolute inset-0 bg-repeat opacity-[0.07]"
            />
            <span className="relative z-10 flex h-12 w-12 items-center justify-center rounded-full border border-[#E4C590]/50 bg-[#090908]/80 font-[family-name:var(--font-hero-serif)] text-lg font-normal tracking-wider text-[#E4C590]">
              {initials}
            </span>
            <span className="relative z-10 mt-2.5 text-[11px] font-medium tracking-[0.2em] text-[#D6CEC2] uppercase">
              {item.categoryName || 'Seasonal Kitchen'}
            </span>
          </div>
        )}

        <div className="absolute top-3.5 left-3.5 flex items-center gap-1.5">
          {showSignatureBadge && (
            <span className="rounded-full border border-[#E4C590]/55 bg-[#090908]/85 px-3 py-1 text-[10px] font-semibold tracking-[0.18em] text-[#E4C590] uppercase backdrop-blur-md">
              {signatureLabel}
            </span>
          )}
        </div>

        <div className="absolute top-3.5 right-3.5">
          <span
            className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold tracking-wider uppercase backdrop-blur-md ${
              item.available
                ? 'border-emerald-400/35 bg-emerald-950/85 text-emerald-200'
                : 'border-red-400/35 bg-red-950/85 text-red-200'
            }`}
          >
            {item.available ? 'Available' : 'Sold Out'}
          </span>
        </div>
      </div>

      <div className="flex flex-1 flex-col p-6">
        <div className="flex items-baseline justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            {typeof item.isVeg === 'boolean' && <VegBadge isVeg={item.isVeg} tone="dark" />}
            <h3 className="truncate font-[family-name:var(--font-hero-serif)] text-[1.6rem] leading-tight font-normal tracking-tight text-[#F5EFE6] transition-colors duration-300 group-hover:text-[#E4C590]">
              {item.name}
            </h3>
          </div>
          <span className="shrink-0 font-[family-name:var(--font-hero-sans)] text-base font-bold tracking-tight text-[#E4C590] tabular-nums">
            {formatInr(item.price)}
          </span>
        </div>

        {item.categoryName && (
          <p className="mt-1.5 text-[11px] font-medium tracking-[0.2em] text-[#B8AD9B] uppercase">
            {item.categoryName}
          </p>
        )}

        {item.description && (
          <p className="mt-3 line-clamp-2 flex-1 text-sm leading-relaxed text-[#CFC6B8]">
            {item.description}
          </p>
        )}

        {featured && typeof item.orderedCount === 'number' && item.orderedCount > 0 && (
          <div className="mt-4 flex items-center justify-between border-t border-[#9F783C]/20 pt-3 text-xs text-[#E4C590]">
            <span>Ordered {item.orderedCount} times</span>
            <span aria-hidden="true" className="text-[11px] tracking-widest uppercase">
              ★ Guest Favourite
            </span>
          </div>
        )}
      </div>
    </article>
  );
}
