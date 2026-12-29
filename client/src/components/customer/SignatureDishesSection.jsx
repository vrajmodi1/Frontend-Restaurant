import { BRAND_ASSETS } from '../../constants/brandAssets.js';
import DishCard from '../DishCard.jsx';
import GoldSeparator from './GoldSeparator.jsx';
import { LuxuryImage, Reveal } from './Reveal.jsx';

/**
 * Homepage Signature Dishes showcase featuring active available restaurant selections,
 * a bright Chef's Platter photography spotlight, staggered Dark Luxury entrance animations,
 * loading skeletons, retryable API error feedback, and an understated empty state.
 */
export default function SignatureDishesSection({
  dishes = [],
  loading = false,
  errorMessage = '',
  onRetry,
}) {
  return (
    <section
      id="featured"
      className="relative z-10 scroll-mt-20 overflow-hidden bg-[#090908]/72 py-18 sm:py-24 lg:py-28"
    >
      {/* Subtle botanical corner line accents and centered obsidian aura */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_rgba(228,197,144,0.06),_transparent_62%)]" />
        <img
          src={BRAND_ASSETS.shape5Png}
          alt=""
          loading="lazy"
          decoding="async"
          className="absolute bottom-0 left-0 hidden w-72 opacity-[0.05] invert lg:block"
        />
        <img
          src={BRAND_ASSETS.shape6Png}
          alt=""
          loading="lazy"
          decoding="async"
          className="absolute top-12 right-0 hidden w-64 opacity-[0.05] invert lg:block"
        />
      </div>

      <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6">
        {/* Centered Editorial Header matching Hero luxury symmetry */}
        <Reveal variant="up" className="mx-auto mb-12 max-w-2xl text-center sm:mb-14">
          <p className="font-[family-name:var(--font-hero-sans)] text-xs font-bold tracking-[0.38em] text-[#E4C590] uppercase">
            Curated by Our Kitchen
          </p>
          <GoldSeparator centered className="mt-3.5 mb-5" />
          <h2 className="font-[family-name:var(--font-hero-serif)] text-4xl leading-tight font-normal tracking-tight text-[#FAF6EE] sm:text-5xl lg:text-[3.4rem]">
            Signature <span className="text-[#E4C590]">Dishes</span>
          </h2>
          <p className="mx-auto mt-3.5 max-w-xl text-sm leading-relaxed text-[#D6CEC2] sm:text-base">
            Prepared to order with roasted whole spices, slow-simmered gravies, and clay-oven tikkas
            from our active kitchen menu.
          </p>
        </Reveal>

        {loading ? (
          <div
            role="status"
            aria-label="Loading signature dishes"
            className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3"
          >
            {[1, 2, 3].map((slot) => (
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
                </div>
              </div>
            ))}
          </div>
        ) : dishes.length === 0 ? (
          <div
            role={errorMessage ? 'alert' : 'status'}
            className="mx-auto max-w-2xl rounded-2xl border border-[#9F783C]/30 bg-[#141210]/95 px-6 py-10 text-center shadow-xl sm:px-10"
          >
            <GoldSeparator centered className="mb-4" />
            <h3 className="font-[family-name:var(--font-hero-serif)] text-2xl font-normal text-[#F5EFE6] sm:text-3xl">
              {errorMessage
                ? 'Kitchen highlights are temporarily unavailable'
                : 'Menu Highlights Updating Soon'}
            </h3>
            <p className="mx-auto mt-2.5 max-w-md text-sm leading-relaxed text-[#CFC6B8]">
              {errorMessage
                ? `${errorMessage} You can retry below or explore our full tasting menu section.`
                : 'Featured dishes will appear here once active menu items are available.'}
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              {errorMessage && typeof onRetry === 'function' && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="sc-btn-primary min-h-11 px-6 py-2.5"
                >
                  Retry
                </button>
              )}
              <a href="/#menu" className="sc-btn-secondary min-h-11 px-6 py-2.5">
                Explore Menu Section
              </a>
            </div>
          </div>
        ) : (
          <div className="space-y-10">
            {/* Wide Bright Signature Platter Visual Showcase */}
            <Reveal
              variant="up"
              className="group grid grid-cols-1 overflow-hidden rounded-3xl border border-[#9F783C]/35 bg-[#141210]/95 shadow-2xl transition-colors duration-300 hover:border-[#E4C590]/65 lg:grid-cols-12"
            >
              <div className="relative min-h-[340px] overflow-hidden bg-[#0D0C0B] sm:min-h-[400px] lg:col-span-7 lg:min-h-[460px]">
                <LuxuryImage
                  src={BRAND_ASSETS.specialDishBannerBg}
                  alt="Charcoal-seared tandoor platter with whole spices, fresh herbs, and red chilli chutney"
                  loading="lazy"
                  className="sc-dish-image h-full w-full object-cover object-center brightness-[1.18] contrast-[1.06] saturate-[1.1]"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#141210]/40 via-transparent to-transparent lg:bg-gradient-to-r lg:from-transparent lg:via-transparent lg:to-[#141210]/45"
                />
              </div>
              <div className="flex flex-col justify-center p-7 sm:p-10 lg:col-span-5">
                <p className="font-[family-name:var(--font-hero-sans)] text-[11px] font-bold tracking-[0.34em] text-[#E4C590] uppercase">
                  From the Glowing Clay Hearth
                </p>
                <GoldSeparator className="mt-3 mb-4" />
                <h3 className="font-[family-name:var(--font-hero-serif)] text-3xl leading-tight font-normal text-[#FAF6EE] sm:text-4xl">
                  Smoke, Saffron <span className="text-[#E4C590]">&amp; Spice</span>
                </h3>
                <p className="mt-3.5 text-sm leading-relaxed text-[#CFC6B8] sm:text-base">
                  Every signature plate is roasted over live wood charcoal, brushed with clarified
                  butter, and paired with stone-ground chutneys just before arriving at your table.
                </p>
                <div className="mt-6">
                  <a href="/#menu" className="sc-btn-outline min-h-11 px-6 py-2">
                    Explore All Courses
                  </a>
                </div>
              </div>
            </Reveal>

            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {dishes.map((item, index) => (
                <Reveal key={item.id} variant="up" delay={Math.min(index % 3, 2) * 90}>
                  <DishCard item={item} featured />
                </Reveal>
              ))}
            </div>
          </div>
        )}

        {/* Bottom CTA & transition ornament into #menu */}
        <Reveal
          variant="up"
          delay={120}
          className="mt-12 flex flex-col items-center text-center sm:mt-14"
        >
          <a href="/#menu" className="sc-btn-outline min-h-12 px-9 py-3.5">
            Browse Complete Menu →
          </a>
          <div className="mt-12 flex w-full items-center gap-4" aria-hidden="true">
            <div className="sc-gold-hairline h-px flex-1 opacity-60" />
            <GoldSeparator />
            <div className="sc-gold-hairline h-px flex-1 opacity-60" />
          </div>
        </Reveal>
      </div>
    </section>
  );
}
