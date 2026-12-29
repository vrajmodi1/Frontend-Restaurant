import { useEffect, useState } from 'react';

/**
 * Full-screen Dark Luxury champagne-gold animated preloader inspired by the
 * supplied Style Guide (#PRELOAD): rotating white/obsidian ring above sweeping
 * outline typography for "SPICE COURTYARD".
 */
export default function PageLoader({ loaded = false, label = 'Loading Spice Courtyard' }) {
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="page-preloader"
      className={`sc-preload${loaded ? ' sc-preload-loaded' : ''}`}
    >
      <div className="sc-preload-circle" aria-hidden="true" />
      <p className="sc-preload-text" aria-hidden="true">
        Spice Courtyard
      </p>
      <span className="sr-only">{label}</span>
    </div>
  );
}

/**
 * Initial entry preloader curtain shown briefly on initial load and smoothly
 * translated downward once ready, while honoring prefers-reduced-motion.
 */
export function InitialPreloader() {
  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const [loaded, setLoaded] = useState(prefersReducedMotion);
  const [dismissed, setDismissed] = useState(prefersReducedMotion);

  useEffect(() => {
    if (prefersReducedMotion) return undefined;

    let revealTimer;
    let unmountTimer;

    const triggerLoaded = () => {
      revealTimer = window.setTimeout(() => {
        setLoaded(true);
        unmountTimer = window.setTimeout(() => {
          setDismissed(true);
        }, 800);
      }, 550);
    };

    if (document.readyState === 'complete') {
      triggerLoaded();
    } else {
      window.addEventListener('load', triggerLoaded, { once: true });
    }

    return () => {
      window.removeEventListener('load', triggerLoaded);
      if (revealTimer) window.clearTimeout(revealTimer);
      if (unmountTimer) window.clearTimeout(unmountTimer);
    };
  }, [prefersReducedMotion]);

  if (dismissed) return null;
  return <PageLoader loaded={loaded} />;
}
