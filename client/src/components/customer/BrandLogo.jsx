import { BRAND_ASSETS } from '../../constants/brandAssets.js';

/**
 * Renders the official transparent Spice Courtyard Restaurant logo (`assets/images/Logo.png`)
 * from one centralized asset import while preserving its natural 3584x1120 aspect ratio.
 */
export default function BrandLogo({
  alt = 'Spice Courtyard Restaurant logo',
  className = 'h-10 w-auto',
  loading = 'eager',
  decoding = 'async',
}) {
  return (
    <img
      src={BRAND_ASSETS.officialLogo}
      alt={alt}
      width={3584}
      height={1120}
      loading={loading}
      decoding={decoding}
      draggable={false}
      className={`block shrink-0 object-contain select-none ${className}`}
    />
  );
}
