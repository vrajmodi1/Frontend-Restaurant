import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Shared mobile-only horizontal scroll-snap state & keyboard/dot navigation.
 * Keeps desktop grid layouts completely untouched while powering swipe + dots below `sm`.
 */
export function useMobileCarousel(items = [], { gapPx = 16 } = {}) {
  const trackRef = useRef(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const total = items.length;
  const firstKey = items[0]?.id ?? items[0]?.title ?? items[0]?.src ?? null;
  const safeActiveIndex = total > 0 ? Math.min(activeIndex, total - 1) : 0;

  useEffect(() => {
    if (trackRef.current) {
      trackRef.current.scrollLeft = 0;
    }
  }, [total, firstKey]);

  const handleScroll = useCallback(() => {
    const track = trackRef.current;
    if (!track || total <= 1) return;
    const firstCard = track.firstElementChild;
    const step = firstCard ? firstCard.getBoundingClientRect().width + gapPx : track.clientWidth * 0.78;
    if (step <= 0) return;
    const idx = Math.round(track.scrollLeft / step);
    setActiveIndex(Math.max(0, Math.min(total - 1, idx)));
  }, [gapPx, total]);

  const scrollToIndex = useCallback(
    (index) => {
      const track = trackRef.current;
      if (!track || total <= 1) return;
      const clamped = Math.max(0, Math.min(total - 1, index));
      const targetEl = track.children[clamped];
      if (!targetEl) return;
      const prefersReduced =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      track.scrollTo({
        left: targetEl.offsetLeft - 16,
        behavior: prefersReduced ? 'auto' : 'smooth',
      });
      setActiveIndex(clamped);
    },
    [total]
  );

  const handleTabKeyDown = useCallback(
    (e, index) => {
      if (total <= 1) return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        scrollToIndex(index + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        scrollToIndex(index - 1);
      }
    },
    [scrollToIndex, total]
  );

  return {
    trackRef,
    activeIndex: safeActiveIndex,
    total,
    handleScroll,
    scrollToIndex,
    handleTabKeyDown,
  };
}

