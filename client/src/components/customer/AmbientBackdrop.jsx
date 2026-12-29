import { BRAND_ASSETS } from '../../constants/brandAssets.js';

/**
 * Shared Dark Luxury animated obsidian background rendered subtly behind customer views.
 * Uses GPU-composited radial gradient transforms and honors prefers-reduced-motion.
 */
export default function AmbientBackdrop({ position = 'fixed', className = '' }) {
  const posClass = position === 'absolute' ? 'absolute' : 'fixed';

  return (
    <div
      aria-hidden="true"
      data-testid="ambient-backdrop"
      className={`pointer-events-none ${posClass} inset-0 z-0 overflow-hidden bg-[#090908] ${className}`}
    >
      {/* Moving subtle charcoal sheen gradient */}
      <div
        className="sc-ambient-wave absolute -inset-12"
        style={{
          background:
            'linear-gradient(135deg, rgba(28, 24, 20, 0.72) 0%, rgba(11, 10, 9, 0.25) 48%, rgba(32, 26, 20, 0.62) 100%)',
        }}
      />

      {/* Slow drifting warm champagne-gold upper ambient highlight */}
      <div
        className="sc-ambient-orb-a absolute -top-44 -right-32 h-[34rem] w-[34rem] rounded-full sm:h-[46rem] sm:w-[46rem]"
        style={{
          background:
            'radial-gradient(circle at center, rgba(228, 197, 144, 0.085) 0%, rgba(212, 175, 99, 0.025) 45%, transparent 72%)',
        }}
      />

      {/* Slow drifting muted bronze lower ambient counter-glow */}
      <div
        className="sc-ambient-orb-b absolute -bottom-44 -left-32 h-[32rem] w-[32rem] rounded-full sm:h-[44rem] sm:w-[44rem]"
        style={{
          background:
            'radial-gradient(circle at center, rgba(159, 120, 60, 0.08) 0%, rgba(159, 120, 60, 0.02) 48%, transparent 74%)',
        }}
      />

      {/* Subtle architectural botanical lattice pattern from supplied brand assets */}
      <div
        style={{ backgroundImage: `url(${BRAND_ASSETS.imgPatternSvg})` }}
        className="absolute inset-0 bg-repeat opacity-[0.025]"
      />
    </div>
  );
}
