import { BRAND_ASSETS } from '../../constants/brandAssets.js';
import { useMobileCarousel } from '../../hooks/useMobileCarousel.js';
import GoldSeparator from './GoldSeparator.jsx';
import { MobileCarouselDots } from './MobileCarousel.jsx';
import { LuxuryImage, Reveal } from './Reveal.jsx';

const GALLERY_ITEMS = [
  {
    src: '/images/hero-courtyard.jpg',
    alt: 'Warm evening dining room inside Spice Courtyard with brass pendant lighting',
    caption: 'The Evening Courtyard',
    subtitle: 'Brass lanterns, dark teakwood, and unhurried Indiranagar evenings',
    tag: 'Ambience',
    spanClass: 'lg:col-span-7 lg:row-span-2',
    aspectClass: 'aspect-[4/3] lg:aspect-auto lg:h-full lg:min-h-[470px]',
  },
  {
    src: BRAND_ASSETS.serviceTandoorImg,
    alt: 'Charcoal-seared tandoor platter garnished with herbs and spiced chutney on dark slate',
    caption: 'From the Clay Tandoor',
    subtitle: 'Charred skewers with Kashmiri chilli and fresh mint',
    tag: 'Tandoor',
    spanClass: 'lg:col-span-5',
    aspectClass: 'aspect-[4/3] sm:aspect-[16/10]',
  },
  {
    src: '/images/gallery-ambience.jpg',
    alt: 'Whole Indian spices including cardamom, saffron, and star anise in brass bowls on dark marble',
    caption: 'Whole Spice Craft',
    subtitle: 'Green cardamom, saffron, and star anise toasted fresh daily',
    tag: 'Pantry',
    spanClass: 'lg:col-span-5',
    aspectClass: 'aspect-[4/3] sm:aspect-[16/10]',
  },
  {
    src: BRAND_ASSETS.eventPlatterImg,
    alt: 'Hand-rolled stuffed spiced flatbread wraps garnished with cilantro on ceramic stoneware',
    caption: 'Hand-Rolled Spiced Wraps',
    subtitle: 'Crisp skillet flatbreads filled with slow-cooked masala potatoes',
    tag: 'Tasting Plate',
    spanClass: 'lg:col-span-4',
    aspectClass: 'aspect-[4/3]',
  },
  {
    src: '/images/dish-dessert.jpg',
    alt: 'Warm saffron gulab jamun with pistachios alongside spiced brass masala chai',
    caption: 'Saffron Sweets & Chai',
    subtitle: 'Pistachio-dusted gulab jamun and hand-brewed spiced chai',
    tag: 'Finale',
    spanClass: 'lg:col-span-4',
    aspectClass: 'aspect-[4/3]',
  },
  {
    src: BRAND_ASSETS.eventBrothImg,
    alt: 'Steaming spiced vegetable broth finished with a squeeze of fresh lime in obsidian bowl',
    caption: 'Citrus-Tempered Shorba',
    subtitle: 'Whole-spice winter broth bright with hand-pressed lime',
    tag: 'Broth & Spices',
    spanClass: 'lg:col-span-4',
    aspectClass: 'aspect-[4/3]',
  },
];

export default function GallerySection({ brandName }) {
  const { trackRef, activeIndex, handleScroll, scrollToIndex, handleTabKeyDown } =
    useMobileCarousel(GALLERY_ITEMS);

  return (
    <section
      id="gallery"
      className="relative z-10 scroll-mt-20 overflow-hidden bg-[#090908]/72 py-16 text-[#E8DFD0] sm:py-24"
    >
      <div
        aria-hidden="true"
        style={{ backgroundImage: `url(${BRAND_ASSETS.imgPatternSvg})` }}
        className="pointer-events-none absolute top-0 bottom-0 left-0 z-0 hidden w-24 bg-repeat opacity-[0.07] lg:block"
      />
      <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6">
        <Reveal
          variant="up"
          className="mb-10 flex flex-col justify-between gap-4 border-b border-[#9F783C]/20 pb-8 md:flex-row md:items-end"
        >
          <div>
            <p className="text-xs font-semibold tracking-[0.28em] text-[#D8BD86] uppercase">
              Atmosphere &amp; Craft
            </p>
            <GoldSeparator className="mt-2.5" />
            <h2 className="mt-3 font-serif text-4xl font-semibold tracking-tight text-[#E8DFD0] sm:text-5xl">
              Inside <em className="font-normal text-[#D8BD86] italic">{brandName}</em>
            </h2>
          </div>
          <p className="max-w-md text-sm leading-relaxed text-[#CFC6B8]">
            An intimate interplay of obsidian stone, warm brass glow, and wood-fired regional
            cooking composed for memorable dinners.
          </p>
        </Reveal>

        {/* Mobile horizontal scroll-snap carousel; preserved Asymmetrical Editorial Gallery Grid on sm+ */}
        <div
          role="region"
          aria-roledescription="carousel"
          aria-label="Atmosphere and Craft gallery"
          className="relative"
        >
          <div
            ref={trackRef}
            onScroll={handleScroll}
            style={{ touchAction: 'pan-x pan-y', overscrollBehaviorX: 'contain' }}
            className="sc-no-scrollbar -mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-2 motion-safe:scroll-smooth sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-5 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-12"
          >
            {GALLERY_ITEMS.map((item, index) => (
              <Reveal
                as="figure"
                key={item.src}
                variant="up"
                delay={index * 85}
                className={`group relative w-[74vw] max-w-[300px] shrink-0 snap-start overflow-hidden rounded-3xl border border-[#9F783C]/25 bg-[#141210] transition-[border-color,box-shadow] duration-500 hover:border-[#E6C27A]/60 hover:shadow-[0_24px_60px_-20px_rgba(212,175,99,0.24)] sm:w-auto sm:max-w-none sm:shrink ${item.spanClass}`}
              >
                <div
                  className={`relative h-full w-full overflow-hidden bg-[#12110F] ${item.aspectClass}`}
                >
                  <LuxuryImage
                    src={item.src}
                    alt={item.alt}
                    loading="lazy"
                    className="sc-dish-image h-full w-full object-cover brightness-[1.16] contrast-[1.05] saturate-[1.08]"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#090908]/68 via-[#090908]/10 to-transparent"
                  />
                  <figcaption className="absolute right-0 bottom-0 left-0 p-6 sm:p-7">
                    <span className="inline-block rounded-full border border-[#D4AF63]/45 bg-[#090908]/80 px-2.5 py-0.5 text-[10px] font-semibold tracking-[0.2em] text-[#E6C27A] uppercase backdrop-blur-sm">
                      {item.tag}
                    </span>
                    <p className="mt-2.5 font-serif text-2xl font-semibold text-[#F5EFE6] sm:text-3xl">
                      {item.caption}
                    </p>
                    <p className="mt-1 text-sm text-[#CFC6B8]">{item.subtitle}</p>
                  </figcaption>
                </div>
              </Reveal>
            ))}
          </div>

          <MobileCarouselDots
            items={GALLERY_ITEMS}
            activeIndex={activeIndex}
            ariaLabel="Atmosphere and Craft gallery"
            onSelect={scrollToIndex}
            onKeyDown={handleTabKeyDown}
          />
        </div>
      </div>
    </section>
  );
}
