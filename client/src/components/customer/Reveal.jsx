import { useEffect, useRef, useState } from 'react';

const sharedObservers = new Map();
const observedCallbacks = new WeakMap();

function getReducedMotionPreference() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function getSharedObserver(threshold, rootMargin) {
  const key = `${threshold}|${rootMargin}`;
  if (sharedObservers.has(key)) {
    return sharedObservers.get(key);
  }

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const callback = observedCallbacks.get(entry.target);
        if (callback) {
          observedCallbacks.delete(entry.target);
          observer.unobserve(entry.target);
          callback();
        }
      }
    },
    { threshold, rootMargin }
  );

  sharedObservers.set(key, observer);
  return observer;
}

/**
 * Scroll-triggered reveal wrapper backed by a shared singleton IntersectionObserver.
 * Animates once on entry via GPU opacity/transform, avoids replay on scroll-back,
 * and reveals immediately when prefers-reduced-motion is enabled.
 */
export function Reveal({
  as = 'div',
  variant = 'up',
  delay = 0,
  threshold = 0.06,
  rootMargin = '0px 0px -12px 0px',
  className = '',
  children,
  ...rest
}) {
  const Tag = as;
  const elementRef = useRef(null);
  const [prefersReducedMotion] = useState(getReducedMotionPreference);
  const [revealed, setRevealed] = useState(() => {
    if (getReducedMotionPreference()) return true;
    return typeof IntersectionObserver === 'undefined';
  });

  useEffect(() => {
    if (revealed || prefersReducedMotion || typeof IntersectionObserver === 'undefined') {
      return undefined;
    }

    const node = elementRef.current;
    if (!node) return undefined;

    const observer = getSharedObserver(threshold, rootMargin);
    observedCallbacks.set(node, () => setRevealed(true));
    observer.observe(node);

    return () => {
      observedCallbacks.delete(node);
      observer.unobserve(node);
    };
  }, [revealed, prefersReducedMotion, threshold, rootMargin]);

  return (
    <Tag
      ref={elementRef}
      data-reveal-variant={variant}
      data-revealed={revealed ? 'true' : 'false'}
      style={!prefersReducedMotion && delay > 0 ? { transitionDelay: `${delay}ms` } : undefined}
      className={`sc-reveal ${className}`}
      {...rest}
    >
      {children}
    </Tag>
  );
}

/**
 * Smooth image wrapper that ensures photographs finish decoding/loading before
 * fading in gently via opacity, while keeping layout space strictly reserved.
 */
export function LuxuryImage({ src, alt, className = '', loading = 'lazy', onError, ...rest }) {
  const imgRef = useRef(null);
  const [prefersReducedMotion] = useState(getReducedMotionPreference);
  const [loaded, setLoaded] = useState(prefersReducedMotion);

  useEffect(() => {
    if (prefersReducedMotion) return undefined;

    const img = imgRef.current;
    if (!img) return undefined;

    if (img.complete) {
      const microtask = Promise.resolve().then(() => setLoaded(true));
      void microtask;
      return undefined;
    }

    return undefined;
  }, [src, prefersReducedMotion]);

  function handleLoad() {
    setLoaded(true);
  }

  function handleError(e) {
    setLoaded(true);
    if (typeof onError === 'function') {
      onError(e);
    }
  }

  return (
    <img
      ref={imgRef}
      src={src}
      alt={alt}
      loading={loading}
      decoding="async"
      onLoad={handleLoad}
      onError={handleError}
      data-image-loaded={loaded ? 'true' : 'false'}
      className={`sc-luxury-img ${loaded ? 'opacity-100' : 'opacity-0'} ${className}`}
      {...rest}
    />
  );
}
