import { BRAND_ASSETS } from '../../constants/brandAssets.js';

/**
 * Decorative gold diamond separator ornament from the supplied Dark Luxury asset kit.
 */
export default function GoldSeparator({ centered = false, className = '' }) {
  return (
    <img
      src={BRAND_ASSETS.separatorSvg}
      alt=""
      aria-hidden="true"
      width={97}
      height={13}
      className={`h-3 w-24 select-none ${centered ? 'mx-auto' : ''} ${className}`}
    />
  );
}
