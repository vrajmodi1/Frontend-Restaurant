import { useEffect, useState } from 'react';

const SLIDE_DISPLAY_MS = 5000;
const CROSSFADE_DURATION_MS = 1500;

const LOGIN_SLIDESHOW_IMAGES = [
  {
    src: '/images/hero-courtyard.jpg',
    objectPosition: 'object-center',
    transformOrigin: '50% 50%',
    panX: '-0.5%',
    panY: '-0.3%',
  },
  {
    src: '/images/gallery-ambience.jpg',
    objectPosition: 'object-center',
    transformOrigin: '45% 48%',
    panX: '0.5%',
    panY: '-0.25%',
  },
  {
    src: '/images/dish-tandoor.jpg',
    objectPosition: 'object-center',
    transformOrigin: '55% 45%',
    panX: '-0.4%',
    panY: '0.3%',
  },
  {
    src: '/images/dish-biryani.jpg',
    objectPosition: 'object-center',
    transformOrigin: '48% 55%',
    panX: '0.45%',
    panY: '0.25%',
  },
  {
    src: '/images/gallery-chef.jpg',
    objectPosition: 'object-top md:object-center',
    transformOrigin: '50% 35%',
    panX: '-0.35%',
    panY: '0.2%',
  },
  {
    src: '/images/dish-curry.jpg',
    objectPosition: 'object-center',
    transformOrigin: '54% 52%',
    panX: '0.4%',
    panY: '-0.3%',
  },
  {
    src: '/images/dish-dessert.jpg',
    objectPosition: 'object-center',
    transformOrigin: '46% 50%',
    panX: '-0.45%',
    panY: '-0.2%',
  },
];

const preloadedSrcs = new Set();

function getInitialReducedMotion() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function getInitialDocumentHidden() {
  if (typeof document === 'undefined') {
    return false;
  }
  return document.hidden;
}

/**
 * Full-bleed luxury restaurant photography slideshow for the split-screen Sign In page.
 * Holds each slide for 5s with subtle Ken Burns zoom (1.00 -> 1.05), crossfades smoothly
 * over 1.5s atop the outgoing frame, preloads once, pauses when hidden, and honors reduced motion.
 */
export default function LoginSlideshow() {
  const [{ activeIndex, previousIndex }, setSlideState] = useState({
    activeIndex: 0,
    previousIndex: null,
  });
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(getInitialReducedMotion);
  const [isTabHidden, setIsTabHidden] = useState(getInitialDocumentHidden);

  // Preload slideshow photography once per URL to eliminate flicker or duplicate requests
  useEffect(() => {
    if (typeof Image === 'undefined') return undefined;

    for (const slide of LOGIN_SLIDESHOW_IMAGES) {
      if (!preloadedSrcs.has(slide.src)) {
        preloadedSrcs.add(slide.src);
        const img = new Image();
        img.decoding = 'async';
        img.src = slide.src;
      }
    }
    return undefined;
  }, []);

  // Track OS prefers-reduced-motion preference
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return undefined;
    }

    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handleChange = (event) => {
      setPrefersReducedMotion(event.matches);
    };

    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', handleChange);
      return () => mediaQuery.removeEventListener('change', handleChange);
    }

    mediaQuery.addListener(handleChange);
    return () => mediaQuery.removeListener(handleChange);
  }, []);

  // Pause slideshow rotation whenever the browser tab is hidden
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;

    const handleVisibilityChange = () => {
      setIsTabHidden(document.hidden);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, []);

  // Display each image for 5000ms before starting the next 1500ms crossfade
  useEffect(() => {
    if (prefersReducedMotion || isTabHidden) {
      return undefined;
    }

    const timerId = window.setInterval(() => {
      setSlideState((prev) => ({
        previousIndex: prev.activeIndex,
        activeIndex: (prev.activeIndex + 1) % LOGIN_SLIDESHOW_IMAGES.length,
      }));
    }, SLIDE_DISPLAY_MS);

    return () => window.clearInterval(timerId);
  }, [prefersReducedMotion, isTabHidden]);

  return (
    <section
      aria-label="Spice Courtyard visual showcase"
      className="relative h-56 w-full shrink-0 overflow-hidden bg-[#090908] select-none sm:h-64 md:min-h-screen md:w-[55%]"
    >
      {/* Stacked preloaded photography layers: incoming fades over opaque outgoing frame */}
      <div className="pointer-events-none absolute inset-0" aria-hidden="true">
        {LOGIN_SLIDESHOW_IMAGES.map((slide, index) => {
          const isActive = index === activeIndex;
          const isPrevious = index === previousIndex;
          const isVisibleLayer = isActive || isPrevious;

          return (
            <img
              key={slide.src}
              src={slide.src}
              alt=""
              loading="eager"
              decoding="async"
              draggable={false}
              data-testid="login-slideshow-image"
              data-active={isActive ? 'true' : 'false'}
              data-outgoing={isPrevious ? 'true' : 'false'}
              style={{
                transitionProperty: prefersReducedMotion ? 'none' : 'opacity',
                transitionDuration: prefersReducedMotion ? '0ms' : `${CROSSFADE_DURATION_MS}ms`,
                transitionTimingFunction: 'cubic-bezier(0.4, 0, 0.2, 1)',
                transformOrigin: slide.transformOrigin,
                '--kb-x': slide.panX,
                '--kb-y': slide.panY,
                animationName: prefersReducedMotion || !isVisibleLayer ? 'none' : 'scLoginKenBurns',
                animationDuration: `${SLIDE_DISPLAY_MS}ms`,
                animationTimingFunction: 'cubic-bezier(0.4, 0, 0.2, 1)',
                animationFillMode: 'forwards',
                animationPlayState: isTabHidden ? 'paused' : 'running',
                willChange: prefersReducedMotion ? 'auto' : 'opacity, transform',
              }}
              className={`sc-login-kenburns absolute inset-0 h-full w-full object-cover ${slide.objectPosition} ${
                isActive ? 'z-20 opacity-100' : isPrevious ? 'z-10 opacity-100' : 'z-0 opacity-0'
              }`}
            />
          );
        })}

        {/* Stationary dark obsidian & warm bronze gradient overlays */}
        <div className="absolute inset-0 z-[25] bg-gradient-to-t from-[#090908]/95 via-[#090908]/50 to-[#090908]/65" />
        <div className="absolute inset-0 z-[25] hidden bg-gradient-to-r from-[#090908]/40 via-transparent to-[#090908]/85 md:block" />
      </div>

      {/* Stationary champagne-gold & ivory branding */}
      <div className="pointer-events-none relative z-30 flex h-full flex-col justify-between p-5 sm:p-8 lg:p-12">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="h-px w-8 bg-[#D4AF63]/75" />
          <span className="text-[11px] font-medium tracking-[0.28em] text-[#E8DFD0] uppercase">
            Est. Royal Hospitality
          </span>
        </div>

        <div className="max-w-lg">
          <p className="font-serif text-2xl font-medium tracking-wide text-[#E8DFD0] drop-shadow-sm sm:text-3xl lg:text-5xl">
            Courtyard Ambience
          </p>
          <p className="mt-1.5 text-xs leading-relaxed text-[#D6CEC2] sm:mt-2 sm:text-sm lg:text-base">
            Candlelit heritage dining, wood-fired tandoor craft, and timeless hospitality.
          </p>

          <div className="mt-4 hidden items-center gap-3 md:flex" aria-hidden="true">
            <span className="h-px w-8 bg-[#D4AF63]/70" />
            <span className="text-xs tracking-[0.22em] text-[#D8BD86] uppercase">
              Heritage Courtyard &amp; Hearth Craft
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
