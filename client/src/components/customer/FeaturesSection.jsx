import { BRAND_ASSETS } from '../../constants/brandAssets.js';
import { useMobileCarousel } from '../../hooks/useMobileCarousel.js';
import GoldSeparator from './GoldSeparator.jsx';
import { MobileCarouselDots } from './MobileCarousel.jsx';
import { Reveal } from './Reveal.jsx';

const FEATURES_ITEMS = [
  {
    icon: BRAND_ASSETS.featuresIcon1,
    alt: 'Fresh produce and whole spice culinary ingredients emblem',
    title: 'Whole Spices & Freshly Prepared',
    description:
      'Prepared to order with toasted whole spices, slow-simmered dals, and stone-ground chutneys.',
  },
  {
    icon: BRAND_ASSETS.featuresIcon2,
    alt: 'Set fine-dining table emblem representing warm courtyard hospitality',
    title: 'Courtyard Dining & QR Service',
    description:
      'Brass-lit dining rooms blending attentive table hospitality with instant QR menu ordering.',
  },
  {
    icon: BRAND_ASSETS.featuresIcon3,
    alt: 'Chef kitchen team emblem representing regional culinary craft',
    title: 'Copper Handi & Tandoor Craft',
    description:
      'Glowing clay ovens, overnight-simmered gravies, and clear INR pricing excluding applicable GST.',
  },
];

/**
 * Customer-facing Three-Feature Dark Luxury section showcasing supplied features-icon
 * artwork in a responsive 3-column desktop, 2-column tablet, and single-column mobile grid.
 */
export default function FeaturesSection() {
  const { trackRef, activeIndex, handleScroll, scrollToIndex, handleTabKeyDown } =
    useMobileCarousel(FEATURES_ITEMS);

  return (
    <section
      id="features"
      className="relative z-10 overflow-hidden border-b border-[#9F783C]/20 bg-[#090908]/76 py-16 text-[#FAF6EE] sm:py-24"
    >
      <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6">
        <Reveal variant="up" className="mx-auto mb-12 max-w-2xl text-center">
          <p className="font-[family-name:var(--font-hero-sans)] text-xs font-bold tracking-[0.38em] text-[#E4C590] uppercase">
            Our Craft &amp; Hospitality
          </p>
          <GoldSeparator centered className="mt-3.5 mb-5" />
          <h2 className="font-[family-name:var(--font-hero-serif)] text-4xl leading-tight font-normal tracking-tight text-[#FAF6EE] sm:text-5xl">
            Why Dine With <span className="text-[#E4C590]">Us</span>
          </h2>
        </Reveal>

        <div
          role="region"
          aria-roledescription="carousel"
          aria-label="Our Craft and Hospitality"
          className="relative"
        >
          <div
            ref={trackRef}
            onScroll={handleScroll}
            style={{ touchAction: 'pan-x pan-y', overscrollBehaviorX: 'contain' }}
            className="sc-no-scrollbar -mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-2 motion-safe:scroll-smooth sm:mx-0 sm:grid sm:grid-cols-1 sm:gap-6 sm:overflow-visible sm:px-0 sm:pb-0 md:grid-cols-2 lg:grid-cols-3"
          >
            {FEATURES_ITEMS.map((item, index) => (
              <Reveal
                key={item.title}
                variant="up"
                delay={index * 90}
                className={`group flex h-full w-[74vw] max-w-[300px] shrink-0 snap-start flex-col items-center rounded-2xl border border-[#9F783C]/30 px-7 py-10 text-center transition-colors duration-300 hover:border-[#E4C590]/65 sm:w-auto sm:max-w-none sm:shrink ${
                  index % 2 === 0 ? 'bg-[#141210]/95' : 'bg-[#0F0E0C]/95'
                }`}
              >
                <div className="mb-6 flex h-24 w-28 items-center justify-center">
                  <img
                    src={item.icon}
                    alt={item.alt}
                    width={100}
                    height={80}
                    loading="lazy"
                    decoding="async"
                    className="h-20 w-auto object-contain transition-transform duration-300 ease-out motion-safe:group-hover:scale-105"
                  />
                </div>
                <h3 className="font-[family-name:var(--font-hero-serif)] text-2xl font-normal tracking-tight text-[#FAF6EE] sm:text-[1.7rem]">
                  {item.title}
                </h3>
                <p className="mt-3 max-w-xs text-sm leading-relaxed text-[#CFC6B8]">
                  {item.description}
                </p>
              </Reveal>
            ))}
          </div>

          <MobileCarouselDots
            items={FEATURES_ITEMS}
            activeIndex={activeIndex}
            ariaLabel="Our Craft and Hospitality"
            onSelect={scrollToIndex}
            onKeyDown={handleTabKeyDown}
          />
        </div>
      </div>
    </section>
  );
}
