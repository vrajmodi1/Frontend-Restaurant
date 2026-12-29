import { useMobileCarousel } from '../../hooks/useMobileCarousel.js';
import DishCard from '../DishCard.jsx';
import { MobileCarouselDots } from './MobileCarousel.jsx';
import { Reveal } from './Reveal.jsx';

/**
 * Responsive dish container:
 * - Mobile (< 640px / < sm): Horizontal CSS scroll-snap carousel showing ~1.2–1.35 cards
 *   with subtle swipe indicator & pagination dots, zero autoplay.
 * - Tablet & Desktop (>= 640px / sm+): Preserves the exact 2-col / 3-col grid layout unchanged.
 */
export default function MobileDishCarousel({
  items = [],
  featured = false,
  ariaLabel = 'Dish selection',
  staggerStepMs = 80,
}) {
  const { trackRef, activeIndex, handleScroll, scrollToIndex, handleTabKeyDown } =
    useMobileCarousel(items);

  return (
    <div role="region" aria-roledescription="carousel" aria-label={ariaLabel} className="relative">
      <div
        ref={trackRef}
        onScroll={handleScroll}
        style={{ touchAction: 'pan-x pan-y', overscrollBehaviorX: 'contain' }}
        className="sc-no-scrollbar -mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-2 motion-safe:scroll-smooth sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-6 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-3"
      >
        {items.map((item, index) => (
          <Reveal
            key={item.id}
            variant="up"
            delay={Math.min(index % 3, 2) * staggerStepMs}
            className="w-[74vw] max-w-[300px] shrink-0 snap-start sm:w-auto sm:max-w-none sm:shrink"
          >
            <DishCard item={item} featured={featured} />
          </Reveal>
        ))}
      </div>

      <MobileCarouselDots
        items={items}
        activeIndex={activeIndex}
        ariaLabel={ariaLabel}
        onSelect={scrollToIndex}
        onKeyDown={handleTabKeyDown}
      />
    </div>
  );
}
