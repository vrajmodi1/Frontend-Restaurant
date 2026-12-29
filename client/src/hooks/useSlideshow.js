import { useCallback, useEffect, useState } from 'react';

const preloadedUrls = new Set();

function preloadImage(src) {
  if (!src || typeof Image === 'undefined' || preloadedUrls.has(src)) return;
  preloadedUrls.add(src);
  const img = new Image();
  img.decoding = 'async';
  img.src = src;
}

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
 * Reusable slideshow state manager handling:
 * - continuous loop advancement with incoming/outgoing index tracking
 * - next-slide image preloading without eager upfront downloads
 * - tab visibility pause/resume (visibilitychange)
 * - prefers-reduced-motion suspension and listener/timer cleanup
 */
export function useSlideshow({ slides, displayMs = 6000 }) {
  const total = slides.length;
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(getInitialReducedMotion);
  const [isTabHidden, setIsTabHidden] = useState(getInitialDocumentHidden);

  const [slideState, setSlideState] = useState(() => ({
    activeIndex: 0,
    previousIndex: null,
    mountedIndices: !getInitialReducedMotion() && total > 1 ? [0, 1] : [0],
    resetTick: 0,
  }));

  const { activeIndex, previousIndex, mountedIndices, resetTick } = slideState;

  // Listen for OS prefers-reduced-motion changes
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

  // Pause rotation when browser tab is hidden and resume cleanly when visible
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;

    const handleVisibilityChange = () => {
      setIsTabHidden(document.hidden);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, []);

  // Preload the next image in browser cache before its transition
  useEffect(() => {
    if (total <= 1 || prefersReducedMotion || isTabHidden) return undefined;
    const nextIndex = (activeIndex + 1) % total;
    preloadImage(slides[nextIndex]?.src);
    return undefined;
  }, [activeIndex, total, slides, prefersReducedMotion, isTabHidden]);

  // Auto-advance slides continuously unless hidden or reduced motion is active
  useEffect(() => {
    if (total <= 1 || prefersReducedMotion || isTabHidden) {
      return undefined;
    }

    const timerId = window.setInterval(() => {
      setSlideState((prev) => {
        const nextIndex = (prev.activeIndex + 1) % total;
        const upcomingAfterNext = (nextIndex + 1) % total;
        const nextMounted = new Set(prev.mountedIndices);
        nextMounted.add(prev.activeIndex);
        nextMounted.add(nextIndex);
        nextMounted.add(upcomingAfterNext);

        return {
          previousIndex: prev.activeIndex,
          activeIndex: nextIndex,
          mountedIndices: Array.from(nextMounted),
          resetTick: prev.resetTick,
        };
      });
    }, displayMs);

    return () => window.clearInterval(timerId);
  }, [total, displayMs, prefersReducedMotion, isTabHidden, resetTick]);

  const goToSlide = useCallback(
    (targetIndex) => {
      if (targetIndex < 0 || targetIndex >= total) return;

      preloadImage(slides[targetIndex]?.src);
      const upcomingAfterTarget = (targetIndex + 1) % total;
      if (!prefersReducedMotion) {
        preloadImage(slides[upcomingAfterTarget]?.src);
      }

      setSlideState((prev) => {
        if (prev.activeIndex === targetIndex) return prev;
        const nextMounted = new Set(prev.mountedIndices);
        nextMounted.add(prev.activeIndex);
        nextMounted.add(targetIndex);
        if (!prefersReducedMotion) {
          nextMounted.add(upcomingAfterTarget);
        }

        return {
          previousIndex: prev.activeIndex,
          activeIndex: targetIndex,
          mountedIndices: Array.from(nextMounted),
          resetTick: prev.resetTick + 1,
        };
      });
    },
    [total, slides, prefersReducedMotion]
  );

  return {
    activeIndex,
    previousIndex,
    mountedIndices,
    prefersReducedMotion,
    isTabHidden,
    goToSlide,
  };
}
