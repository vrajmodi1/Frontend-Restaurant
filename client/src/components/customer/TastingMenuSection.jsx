import { BRAND_ASSETS } from '../../constants/brandAssets.js';
import DishCard from '../DishCard.jsx';
import VegBadge from '../VegBadge.jsx';
import GoldSeparator from './GoldSeparator.jsx';
import { Reveal } from './Reveal.jsx';

const DIETARY_OPTIONS = [
  { id: 'all', label: 'All' },
  { id: 'veg', label: 'Veg', isVeg: true },
  { id: 'nonveg', label: 'Non-Veg', isVeg: false },
];

/**
 * Customer-facing editorial Tasting Menu section aligned with the Spice Courtyard
 * Dark Luxury design system, featuring course navigation, search with quick clear,
 * dietary segmented filters, sorting, availability switch, and resilient states.
 */
export default function TastingMenuSection({
  categories = [],
  selectedCategory = '',
  onSelectCategory,
  searchInput = '',
  onSearchChange,
  dietFilter = 'all',
  onDietChange,
  sortBy = 'name',
  sortOrder = 'asc',
  onSortChange,
  onlyAvailable = false,
  onOnlyAvailableChange,
  items = [],
  pagination = { page: 1, totalPages: 1, total: 0 },
  page = 1,
  onPageChange,
  loading = false,
  errorMessage = '',
  onRetry,
  onClearFilters,
  gstRate = '5.00',
}) {
  const activeCategoryObj = categories.find((cat) => String(cat.id) === String(selectedCategory));
  const hasActiveFilters = Boolean(
    searchInput.trim() || selectedCategory || dietFilter !== 'all' || onlyAvailable
  );

  return (
    <section
      id="menu"
      className="relative z-10 scroll-mt-20 overflow-hidden border-t border-[#9F783C]/20 bg-[#0D0C0B]/74 py-18 sm:py-24 lg:py-28"
    >
      {/* Ambient architectural background image and subtle obsidian scrims */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0">
        <img
          src={BRAND_ASSETS.specialDishBannerBg}
          alt=""
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover object-center opacity-[0.34] brightness-[1.2] contrast-[1.05] saturate-[1.08]"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#090908]/82 via-[#0D0C0B]/62 to-[#090908]/86" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_rgba(228,197,144,0.06),_transparent_60%)]" />
        <img
          src={BRAND_ASSETS.shape5Png}
          alt=""
          loading="lazy"
          decoding="async"
          className="absolute bottom-8 left-0 hidden w-64 opacity-[0.06] invert lg:block"
        />
        <img
          src={BRAND_ASSETS.shape6Png}
          alt=""
          loading="lazy"
          decoding="async"
          className="absolute top-16 right-0 hidden w-56 opacity-[0.06] invert lg:block"
        />
        <img
          src={BRAND_ASSETS.shape3Png}
          alt=""
          loading="lazy"
          decoding="async"
          className="sc-move-anim absolute top-14 left-4 hidden w-36 opacity-100 brightness-[1.16] md:block lg:w-44"
        />
        <img
          src={BRAND_ASSETS.shape9Png}
          alt=""
          loading="lazy"
          decoding="async"
          className="absolute -right-8 bottom-6 hidden w-72 opacity-100 brightness-[1.16] drop-shadow-2xl md:block lg:w-88"
        />
      </div>

      <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6">
        {/* Centered Editorial Header */}
        <Reveal variant="up" className="mx-auto mb-10 max-w-2xl text-center sm:mb-12">
          <p className="font-[family-name:var(--font-hero-sans)] text-xs font-bold tracking-[0.38em] text-[#E4C590] uppercase">
            Freshly Prepared Daily
          </p>
          <GoldSeparator centered className="mt-3.5 mb-5" />
          <h2 className="font-[family-name:var(--font-hero-serif)] text-4xl leading-tight font-normal tracking-tight text-[#FAF6EE] sm:text-5xl lg:text-[3.4rem]">
            The Tasting <span className="text-[#E4C590]">Menu</span>
          </h2>
          <p className="mx-auto mt-3.5 max-w-xl text-xs leading-relaxed text-[#CFC6B8] sm:text-sm">
            All prices in INR (₹) excluding applicable GST ({gstRate || '5.00'}%).
          </p>
          {/* Curated Kitchen Plate Medallions */}
          <div
            aria-hidden="true"
            className="mt-6 flex flex-wrap items-center justify-center gap-4 md:flex-nowrap md:gap-6"
          >
            {[
              { src: BRAND_ASSETS.menuCurryThumb, label: 'Slow-Simmered Curries' },
              { src: BRAND_ASSETS.menuBiryaniThumb, label: 'Saffron Dum Biryanis' },
              { src: BRAND_ASSETS.menuPaneerThumb, label: 'Clay-Oven Paneer' },
            ].map((dish) => (
              <div
                key={dish.label}
                className="flex shrink-0 items-center gap-3 whitespace-nowrap"
              >
                <img
                  src={dish.src}
                  alt=""
                  width={56}
                  height={56}
                  loading="lazy"
                  decoding="async"
                  className="h-14 w-14 rounded-2xl border border-[#9F783C]/50 object-cover brightness-[1.15] contrast-[1.05] saturate-[1.08] shadow-md"
                />
                <span className="font-[family-name:var(--font-hero-sans)] text-[11px] font-medium tracking-[1.3px] text-[#D6CEC2] uppercase">
                  {dish.label}
                </span>
              </div>
            ))}
          </div>
        </Reveal>

        {/* Course / Category Pills */}
        <Reveal variant="fade" delay={60}>
          <div
            className="mb-4 flex flex-wrap items-center justify-center gap-2.5"
            role="group"
            aria-label="Menu categories"
          >
            <button
              type="button"
              onClick={() => onSelectCategory('')}
              aria-pressed={selectedCategory === ''}
              className={`min-h-11 rounded-full border px-5 py-2.5 font-[family-name:var(--font-hero-sans)] text-xs tracking-[1.6px] uppercase transition-colors duration-300 focus-visible:ring-2 focus-visible:ring-[#E4C590] focus-visible:outline-none ${
                selectedCategory === ''
                  ? 'border-[#E4C590] bg-[#E4C590] font-bold text-[#090908] shadow-sm'
                  : 'border-[#9F783C]/35 bg-[#141210]/90 font-medium text-[#E8DFD0] hover:border-[#E4C590] hover:text-[#E4C590]'
              }`}
            >
              All Courses
            </button>
            {categories.map((cat) => {
              const active = String(selectedCategory) === String(cat.id);
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => onSelectCategory(String(cat.id))}
                  aria-pressed={active}
                  className={`min-h-11 rounded-full border px-5 py-2.5 font-[family-name:var(--font-hero-sans)] text-xs tracking-[1.6px] uppercase transition-colors duration-300 focus-visible:ring-2 focus-visible:ring-[#E4C590] focus-visible:outline-none ${
                    active
                      ? 'border-[#E4C590] bg-[#E4C590] font-bold text-[#090908] shadow-sm'
                      : 'border-[#9F783C]/35 bg-[#141210]/90 font-medium text-[#E8DFD0] hover:border-[#E4C590] hover:text-[#E4C590]'
                  }`}
                >
                  {cat.name}
                  {typeof cat.itemCount === 'number' && (
                    <span
                      className={`ml-1.5 text-[11px] ${active ? 'text-[#090908]/80' : 'text-[#A69D8E]'}`}
                    >
                      ({cat.itemCount})
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {activeCategoryObj?.description && (
            <p className="mx-auto mb-6 max-w-2xl text-center text-sm text-[#D6CEC2] italic">
              {activeCategoryObj.description}
            </p>
          )}
        </Reveal>

        {/* Elevated Obsidian Filter & Sort Bar */}
        <Reveal variant="fade" delay={100}>
          <div className="mb-10 rounded-2xl border border-[#9F783C]/30 bg-[#141210]/95 p-4 shadow-2xl sm:p-5">
            <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
              {/* Search Field with Clear Button */}
              <div className="relative min-w-0 flex-1">
                <label htmlFor="menu-search" className="sr-only">
                  Search dishes
                </label>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#D4AF63]"
                >
                  <circle cx="11" cy="11" r="7" />
                  <path d="m20 20-3.5-3.5" strokeLinecap="round" />
                </svg>
                <input
                  id="menu-search"
                  type="text"
                  value={searchInput}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder="Search dishes, curries, biryanis…"
                  className="min-h-11 w-full rounded-xl border border-[#9F783C]/35 bg-[#090908] py-2.5 pr-11 pl-10 text-sm text-[#F5EFE6] placeholder-[#9C9283] transition-colors duration-200 hover:border-[#E4C590]/60 focus:border-[#E4C590] focus:ring-2 focus:ring-[#E4C590]/25 focus:outline-none"
                />
                {searchInput.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onSearchChange('')}
                    aria-label="Clear search"
                    className="absolute top-1/2 right-1.5 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-[#B8AFA1] transition-colors hover:bg-[#1E1A16] hover:text-[#E4C590] focus-visible:ring-2 focus-visible:ring-[#E4C590] focus-visible:outline-none"
                  >
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      className="h-4 w-4"
                    >
                      <path d="M18 6 6 18M6 6l12 12" strokeLinecap="round" />
                    </svg>
                  </button>
                )}
              </div>

              {/* Dietary Segmented Controls + Sort + Available Toggle */}
              <div className="flex flex-wrap items-center gap-3">
                <div
                  className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[#9F783C]/30 bg-[#090908] p-1"
                  role="group"
                  aria-label="Dietary filter"
                >
                  {DIETARY_OPTIONS.map((opt) => {
                    const isActive = dietFilter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onDietChange(opt.id)}
                        aria-pressed={isActive}
                        className={`inline-flex min-h-9 items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-semibold tracking-wider uppercase transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-[#E4C590] focus-visible:outline-none ${
                          isActive
                            ? 'bg-[#E4C590] text-[#090908] shadow-sm'
                            : 'text-[#D6CEC2] hover:text-[#FAF6EE]'
                        }`}
                      >
                        {opt.isVeg !== undefined && (
                          <span aria-hidden="true" className="inline-flex shrink-0">
                            <VegBadge isVeg={opt.isVeg} tone={isActive ? 'light' : 'dark'} />
                          </span>
                        )}
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                {/* Styled Sort Select */}
                <div className="relative min-w-0 flex-1 sm:flex-initial">
                  <label htmlFor="menu-sort" className="sr-only">
                    Sort menu items
                  </label>
                  <select
                    id="menu-sort"
                    aria-label="Sort menu items"
                    value={`${sortBy}-${sortOrder}`}
                    onChange={onSortChange}
                    className="min-h-11 w-full appearance-none rounded-xl border border-[#9F783C]/35 bg-[#090908] py-2 pr-10 pl-3.5 text-sm font-medium text-[#F5EFE6] transition-colors duration-200 hover:border-[#E4C590]/65 focus:border-[#E4C590] focus:ring-2 focus:ring-[#E4C590]/25 focus:outline-none sm:w-auto"
                  >
                    <option value="name-asc">Name (A–Z)</option>
                    <option value="price-asc">Price: Low to High</option>
                    <option value="price-desc">Price: High to Low</option>
                    <option value="popular-desc">Most Popular</option>
                  </select>
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-[#D4AF63]"
                  >
                    <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </div>

                {/* Available Only Toggle Switch */}
                <button
                  id="home-available-only"
                  type="button"
                  role="switch"
                  aria-checked={onlyAvailable}
                  onClick={() => onOnlyAvailableChange(!onlyAvailable)}
                  className="inline-flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-[#9F783C]/30 bg-[#090908] px-3.5 py-2 text-sm font-medium text-[#E8DFD0] transition-colors duration-200 select-none hover:border-[#E4C590]/60 focus-visible:ring-2 focus-visible:ring-[#E4C590] focus-visible:outline-none"
                >
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-200 ${
                      onlyAvailable
                        ? 'border-[#E4C590] bg-[#D4AF63]/35'
                        : 'border-[#9F783C]/45 bg-[#191612]'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 rounded-full transition-transform duration-200 ${
                        onlyAvailable
                          ? 'translate-x-4 bg-[#E4C590]'
                          : 'translate-x-0.5 bg-[#9C9283]'
                      }`}
                    />
                  </span>
                  <span>Available only</span>
                </button>
              </div>
            </div>
          </div>
        </Reveal>

        {/* Loading, Error, Empty, and Populated States */}
        {loading ? (
          <div
            role="status"
            aria-label="Loading tasting menu"
            className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3"
          >
            {[1, 2, 3, 4, 5, 6].map((slot) => (
              <div
                key={slot}
                className="flex h-full flex-col overflow-hidden rounded-2xl border border-[#9F783C]/25 bg-[#141210]"
              >
                <div className="aspect-[16/10] w-full animate-pulse bg-[#1D1915]" />
                <div className="space-y-3 p-6">
                  <div className="flex items-center justify-between gap-4">
                    <div className="h-6 w-2/3 animate-pulse rounded bg-[#1F1B16]" />
                    <div className="h-5 w-16 animate-pulse rounded bg-[#2A2218]" />
                  </div>
                  <div className="h-3 w-24 animate-pulse rounded bg-[#1A1713]" />
                  <div className="h-4 w-full animate-pulse rounded bg-[#1A1713]" />
                  <div className="h-4 w-3/4 animate-pulse rounded bg-[#1A1713]" />
                </div>
              </div>
            ))}
          </div>
        ) : errorMessage ? (
          <div
            role="alert"
            className="mx-auto max-w-2xl rounded-2xl border border-[#9F783C]/35 bg-[#141210]/95 px-6 py-12 text-center shadow-2xl sm:px-10"
          >
            <GoldSeparator centered className="mb-5" />
            <h3 className="font-[family-name:var(--font-hero-serif)] text-2xl font-normal text-[#FAF6EE] sm:text-3xl">
              The tasting menu could not be loaded
            </h3>
            <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-[#CFC6B8]">
              {errorMessage} Please retry loading the kitchen catalog or reset your current filters.
            </p>
            <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
              {typeof onRetry === 'function' && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="sc-btn-primary min-h-11 px-7 py-2.5"
                >
                  Retry
                </button>
              )}
              {hasActiveFilters && typeof onClearFilters === 'function' && (
                <button
                  type="button"
                  onClick={onClearFilters}
                  className="sc-btn-secondary min-h-11 px-6 py-2.5"
                >
                  Reset Filters
                </button>
              )}
            </div>
          </div>
        ) : items.length === 0 ? (
          <div
            role="status"
            className="mx-auto max-w-2xl rounded-2xl border border-[#9F783C]/30 bg-[#141210]/95 px-6 py-12 text-center shadow-2xl sm:px-10"
          >
            <div
              aria-hidden="true"
              className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-full border border-[#E4C590]/40 bg-[#090908] text-[#E4C590]"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                className="h-5 w-5"
              >
                <circle cx="12" cy="12" r="8" />
                <path d="M12 8v4l2.5 2.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
            <GoldSeparator centered className="mb-4" />
            <h3 className="font-[family-name:var(--font-hero-serif)] text-2xl font-normal text-[#FAF6EE] sm:text-3xl">
              No dishes match your filters
            </h3>
            <p className="mx-auto mt-2.5 max-w-md text-sm leading-relaxed text-[#CFC6B8]">
              Try clearing the search term or choosing another course.
            </p>
            <button
              type="button"
              onClick={onClearFilters}
              className="sc-btn-primary mt-7 min-h-11 px-7 py-2.5"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((item, index) => (
                <Reveal key={item.id} variant="up" delay={Math.min(index % 3, 2) * 80}>
                  <DishCard item={item} />
                </Reveal>
              ))}
            </div>

            {pagination.totalPages > 1 && (
              <nav
                aria-label="Menu pagination"
                className="mt-12 flex flex-wrap items-center justify-center gap-4"
              >
                <button
                  type="button"
                  onClick={() => onPageChange(Math.max(1, page - 1))}
                  disabled={!pagination.hasPreviousPage}
                  className="sc-btn-secondary min-h-11 px-5 py-2.5"
                >
                  Previous
                </button>
                <span className="font-[family-name:var(--font-hero-sans)] text-xs tracking-[1.5px] text-[#CFC6B8] uppercase">
                  Page {pagination.page} of {pagination.totalPages} ({pagination.total} dishes)
                </span>
                <button
                  type="button"
                  onClick={() => onPageChange(page + 1)}
                  disabled={!pagination.hasNextPage}
                  className="sc-btn-secondary min-h-11 px-5 py-2.5"
                >
                  Next
                </button>
              </nav>
            )}
          </>
        )}
      </div>
    </section>
  );
}
