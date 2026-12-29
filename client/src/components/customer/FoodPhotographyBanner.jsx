import GoldSeparator from './GoldSeparator.jsx';
import { LuxuryImage, Reveal } from './Reveal.jsx';

/**
 * Wide, bright editorial culinary showcase banner connecting homepage sections
 * with natural food photography, directional readability scrims, and subtle hover zoom.
 */
export default function FoodPhotographyBanner({
  src,
  alt,
  eyebrow,
  title,
  accentTitle,
  description,
  ctaLabel,
  ctaHref,
  objectPosition = 'object-center',
}) {
  return (
    <section className="group relative z-10 overflow-hidden border-y border-[#9F783C]/30 bg-[#0D0C0B]">
      <div className="relative flex min-h-[270px] w-full items-end sm:min-h-[310px] lg:min-h-[340px] lg:items-center">
        <LuxuryImage
          src={src}
          alt={alt}
          loading="lazy"
          className={`sc-dish-image absolute inset-0 h-full w-full object-cover ${objectPosition} brightness-[1.18] contrast-[1.06] saturate-[1.1]`}
        />

        {/* Directional readability scrim keeping the food subject vivid */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#090908]/88 via-[#090908]/45 to-transparent lg:bg-gradient-to-r lg:from-[#090908]/80 lg:via-[#090908]/22 lg:to-transparent"
        />

        <div className="relative z-10 mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-11">
          <Reveal variant="up" className="max-w-xl">
            <p className="font-[family-name:var(--font-hero-sans)] text-xs font-bold tracking-[0.36em] text-[#E4C590] uppercase drop-shadow-[0_2px_8px_rgba(0,0,0,0.7)]">
              {eyebrow}
            </p>
            <GoldSeparator className="mt-2.5 mb-3" />
            <h2 className="font-[family-name:var(--font-hero-serif)] text-3xl leading-[1.08] font-normal tracking-tight text-[#FAF6EE] drop-shadow-[0_2px_12px_rgba(0,0,0,0.75)] sm:text-4xl lg:text-[2.65rem]">
              {title} {accentTitle && <span className="text-[#E4C590]">{accentTitle}</span>}
            </h2>
            {description && (
              <p className="mt-3 max-w-lg text-sm leading-relaxed text-[#E8DFD0] drop-shadow-[0_1px_6px_rgba(0,0,0,0.75)] sm:text-base">
                {description}
              </p>
            )}
            {ctaLabel && ctaHref && (
              <div className="mt-5">
                <a href={ctaHref} className="sc-btn-outline min-h-11 px-7 py-2.5 backdrop-blur-xs">
                  {ctaLabel}
                </a>
              </div>
            )}
          </Reveal>
        </div>
      </div>
    </section>
  );
}
