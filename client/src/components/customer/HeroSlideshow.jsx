import { BRAND_ASSETS } from '../../constants/brandAssets.js';
import { useSlideshow } from '../../hooks/useSlideshow.js';
import GoldSeparator from './GoldSeparator.jsx';

const HERO_DISPLAY_MS = 5000;
const HERO_CROSSFADE_MS = 1400;

const HERO_SLIDES = [
  {
    src: BRAND_ASSETS.heroSlider1,
    idKey: 'hero-slider-1',
    eyebrow: 'delightful experience',
    headingLine1: 'Flavors Inspired by',
    headingLine2: 'the Seasons',
    description: 'Come with family & feel the joy of mouthwatering food',
    ctaLabel: 'View Our Menu',
    objectPosition: 'object-center',
    transformOrigin: '50% 50%',
    panX: '-0.35%',
    panY: '-0.2%',
  },
  {
    src: BRAND_ASSETS.heroSlider2,
    idKey: 'hero-slider-2',
    eyebrow: 'amazing & delicious',
    headingLine1: 'Where every flavor',
    headingLine2: 'tells a story',
    description: 'Come with family & feel the joy of mouthwatering food',
    ctaLabel: 'View Our Menu',
    objectPosition: 'object-center',
    transformOrigin: '48% 50%',
    panX: '0.4%',
    panY: '-0.2%',
  },
  {
    src: BRAND_ASSETS.heroSlider3,
    idKey: 'hero-slider-3',
    eyebrow: 'Traditional & Hygiene',
    headingLine1: 'For the love of',
    headingLine2: 'delicious food',
    description: 'Come with family & feel the joy of mouthwatering food',
    ctaLabel: 'View Our Menu',
    objectPosition: 'object-center',
    transformOrigin: '52% 48%',
    panX: '-0.35%',
    panY: '0.2%',
  },
];

/**
 * Full-screen homepage Hero slideshow modeled on the centered reference composition and
 * style guide: vibrant photography with balanced obsidian contrast scrims, Forum/DM Sans
 * display typography, three rotating slides every 5s with a smooth 1.4s crossfade,
 * subtle Ken Burns motion, preloaded next frames, and full prefers-reduced-motion support.
 */
export default function HeroSlideshow() {
  const {
    activeIndex,
    previousIndex,
    mountedIndices,
    prefersReducedMotion,
    isTabHidden,
    goToSlide,
  } = useSlideshow({
    slides: HERO_SLIDES,
    displayMs: HERO_DISPLAY_MS,
  });

  const prevIndex = (activeIndex - 1 + HERO_SLIDES.length) % HERO_SLIDES.length;
  const nextIndex = (activeIndex + 1) % HERO_SLIDES.length;
  const currentSlide = HERO_SLIDES[activeIndex];

  return (
    <>
      {/* Full-bleed background photography stack with consistent vibrant illumination */}
      <div aria-hidden="true" className="absolute inset-0 z-0 overflow-hidden bg-[#161718]">
        <div className="absolute inset-0">
          {HERO_SLIDES.map((slide, index) => {
            const isActive = index === activeIndex;
            const isPrevious = index === previousIndex;
            const isRendered = prefersReducedMotion ? isActive : mountedIndices.includes(index);

            if (!isRendered) {
              return null;
            }

            const isVisibleLayer = isActive || isPrevious;

            return (
              <img
                key={slide.idKey}
                src={slide.src}
                alt=""
                width="1880"
                height="950"
                loading="eager"
                fetchPriority={index === 0 ? 'high' : undefined}
                decoding="async"
                draggable={false}
                data-testid="hero-slideshow-image"
                data-slide-key={slide.idKey}
                data-active={isActive ? 'true' : 'false'}
                data-outgoing={isPrevious ? 'true' : 'false'}
                style={{
                  transitionProperty: prefersReducedMotion ? 'none' : 'opacity',
                  transitionDuration: prefersReducedMotion ? '0ms' : `${HERO_CROSSFADE_MS}ms`,
                  transitionTimingFunction: 'cubic-bezier(0.4, 0, 0.2, 1)',
                  transformOrigin: slide.transformOrigin,
                  '--kb-x': slide.panX,
                  '--kb-y': slide.panY,
                  animationName:
                    prefersReducedMotion || !isVisibleLayer ? 'none' : 'scHeroSlideKenBurns',
                  animationDuration: `${HERO_DISPLAY_MS}ms`,
                  animationTimingFunction: 'cubic-bezier(0.4, 0, 0.2, 1)',
                  animationFillMode: 'forwards',
                  animationPlayState: isTabHidden ? 'paused' : 'running',
                  willChange: prefersReducedMotion ? 'auto' : 'opacity, transform',
                }}
                className={`sc-hero-slide-kenburns absolute inset-0 h-full w-full object-cover brightness-[1.24] contrast-[1.03] saturate-[1.05] select-none ${slide.objectPosition} ${
                  isActive ? 'z-20 opacity-100' : isPrevious ? 'z-10 opacity-100' : 'z-0 opacity-0'
                }`}
              />
            );
          })}
        </div>

        {/* Lightened center scrim & subtle header protection preserving vibrant side detail */}
        <div className="pointer-events-none absolute inset-0 z-[25] bg-[radial-gradient(ellipse_at_center,_rgba(9,9,8,0.28)_0%,_rgba(9,9,8,0.12)_58%,_rgba(9,9,8,0.42)_100%)]" />
        <div className="pointer-events-none absolute inset-0 z-[25] bg-gradient-to-b from-[#090908]/45 via-transparent to-[#090908]/45" />
      </div>

      {/* Centered Editorial Hero Slide Stack (proportioned to the reference screenshot) */}
      <div className="relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col items-center justify-center px-4 pt-28 pb-16 text-center sm:px-8 sm:pt-32 lg:px-14 lg:pt-36">
        <div
          key={currentSlide.idKey}
          data-testid="hero-active-slide"
          data-slide-key={currentSlide.idKey}
          className="flex w-full flex-col items-center"
        >
          <p
            style={!prefersReducedMotion ? { animationDelay: '60ms' } : undefined}
            className={`${prefersReducedMotion ? '' : 'sc-hero-text-reveal'} font-[family-name:var(--font-hero-sans)] text-xs font-bold tracking-[0.4em] text-[#E4C590] uppercase drop-shadow-[0_1px_6px_rgba(0,0,0,0.45)] sm:text-[13px] lg:text-sm`}
          >
            {currentSlide.eyebrow}
          </p>

          <div
            style={!prefersReducedMotion ? { animationDelay: '120ms' } : undefined}
            className={prefersReducedMotion ? '' : 'sc-hero-text-reveal'}
          >
            <GoldSeparator centered className="mt-3.5 mb-5 w-28 sm:mb-7" />
          </div>

          <h1
            style={!prefersReducedMotion ? { animationDelay: '220ms' } : undefined}
            className={`${prefersReducedMotion ? '' : 'sc-hero-text-reveal'} font-[family-name:var(--font-hero-serif)] text-[clamp(2.4rem,calc(0.82rem+6.6vw),6.4rem)] leading-[1.01] font-normal tracking-tight text-white drop-shadow-[0_3px_18px_rgba(0,0,0,0.55)]`}
          >
            <span className="block">{currentSlide.headingLine1}</span>
            <span className="block">{currentSlide.headingLine2}</span>
          </h1>

          <p
            style={!prefersReducedMotion ? { animationDelay: '340ms' } : undefined}
            className={`${prefersReducedMotion ? '' : 'sc-hero-text-reveal'} mx-auto mt-5 max-w-2xl font-[family-name:var(--font-hero-sans)] text-[15px] leading-relaxed text-[#FAF6EE] drop-shadow-[0_2px_10px_rgba(0,0,0,0.55)] sm:mt-6 sm:text-lg lg:text-[1.3rem]`}
          >
            {currentSlide.description}
          </p>

          <div
            style={!prefersReducedMotion ? { animationDelay: '460ms' } : undefined}
            className={`${prefersReducedMotion ? '' : 'sc-hero-text-reveal'} mt-8 sm:mt-10`}
          >
            <a
              href="/#menu"
              className="inline-flex min-h-12 items-center justify-center border-2 border-[#E4C590] bg-[#090908]/35 px-10 py-3.5 font-[family-name:var(--font-hero-sans)] text-xs font-bold tracking-[3px] text-[#E4C590] uppercase backdrop-blur-[2px] transition-colors duration-300 hover:bg-[#E4C590] hover:text-[#0E0D0C] focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#090908] focus-visible:outline-none sm:px-12 sm:py-4"
            >
              {currentSlide.ctaLabel}
            </a>
          </div>
        </div>
      </div>

      {/* Reference-style rotated diamond Previous / Next arrow buttons on desktop */}
      <button
        type="button"
        onClick={() => goToSlide(prevIndex)}
        aria-label="Previous hero slide"
        className="group absolute top-1/2 left-6 z-20 hidden h-11 w-11 -translate-y-1/2 rotate-45 items-center justify-center border border-[#E4C590]/75 bg-[#090908]/45 text-[#E4C590] backdrop-blur-sm transition-colors duration-300 hover:border-[#E4C590] hover:bg-[#E4C590] hover:text-[#0E0D0C] focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none lg:flex"
      >
        <span aria-hidden="true" className="-rotate-45 text-sm leading-none font-semibold">
          ‹
        </span>
      </button>

      <button
        type="button"
        onClick={() => goToSlide(nextIndex)}
        aria-label="Next hero slide"
        className="group absolute top-1/2 right-6 z-20 hidden h-11 w-11 -translate-y-1/2 rotate-45 items-center justify-center border border-[#E4C590]/75 bg-[#090908]/45 text-[#E4C590] backdrop-blur-sm transition-colors duration-300 hover:border-[#E4C590] hover:bg-[#E4C590] hover:text-[#0E0D0C] focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none lg:flex"
      >
        <span aria-hidden="true" className="-rotate-45 text-sm leading-none font-semibold">
          ›
        </span>
      </button>

      {/* Keyboard-accessible slide indicators near bottom of Hero */}
      <div
        role="group"
        aria-label="Hero slide selection"
        className="absolute right-0 bottom-5 left-0 z-20 flex items-center justify-center gap-1.5 px-4 sm:bottom-6"
      >
        {HERO_SLIDES.map((slide, index) => {
          const isActive = index === activeIndex;
          return (
            <button
              key={slide.idKey}
              type="button"
              onClick={() => goToSlide(index)}
              aria-label={`Show slide ${index + 1}: ${slide.headingLine1} ${slide.headingLine2}`}
              aria-pressed={isActive}
              className="group flex min-h-8 items-center justify-center px-1.5 py-2 focus-visible:rounded-full focus-visible:ring-2 focus-visible:ring-[#E4C590] focus-visible:outline-none"
            >
              <span
                aria-hidden="true"
                className={`block h-1.5 rounded-full transition-[width,background-color,box-shadow] duration-500 ease-out ${
                  isActive
                    ? 'w-7 bg-[#E4C590] shadow-[0_0_10px_rgba(228,197,144,0.65)]'
                    : 'w-2.5 bg-[#F5EFE6]/45 group-hover:bg-[#E4C590]/85'
                }`}
              />
            </button>
          );
        })}
      </div>
    </>
  );
}
