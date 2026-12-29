import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import BrandLogo from './BrandLogo.jsx';

const NAV_LINKS = [
  { href: '/#featured', label: 'Signatures' },
  { href: '/#menu', label: 'Menu' },
  { href: '/#about', label: 'Heritage' },
  { href: '/#gallery', label: 'Gallery' },
  { href: '/#contact', label: 'Contact' },
];

export default function CustomerNavbar({ brandName, restaurant }) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  const phoneDisplay = restaurant?.contactPhone || '+91 80 4123 5678';
  const phoneHref = `tel:${phoneDisplay.replace(/[^+\d]/g, '')}`;
  const emailDisplay = restaurant?.contactEmail || 'hello@spicecourtyard.in';
  const emailHref = `mailto:${emailDisplay}`;

  useEffect(() => {
    function onScroll() {
      setScrolled(window.scrollY > 48);
    }
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const isSolid = scrolled || mobileMenuOpen;

  return (
    <header
      className={`fixed top-0 right-0 left-0 z-40 border-b text-white transition-[background-color,border-color,box-shadow,backdrop-filter] duration-500 ease-out ${
        isSolid
          ? 'border-[#9F783C]/25 bg-[#090908]/95 shadow-lg backdrop-blur-xl'
          : 'border-transparent bg-transparent shadow-none'
      }`}
    >
      {!isSolid && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-b from-[#090908]/50 to-transparent"
        />
      )}

      {/* Top information strip visible when unscrolled on desktop */}
      {!isSolid && (
        <div className="hidden border-b border-white/15 drop-shadow-[0_1px_4px_rgba(0,0,0,0.7)] lg:block">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-2 text-[11px] font-medium tracking-wide text-white">
            <div className="flex items-center gap-3">
              <span>
                {restaurant?.address || '42 Indiranagar 100 Feet Road, HAL 2nd Stage, Bengaluru'}
              </span>
              <span aria-hidden="true" className="h-1.5 w-1.5 rotate-45 border border-[#E4C590]" />
              <span>{restaurant?.timings || 'Mon–Sun: 11:30 AM – 11:00 PM IST'}</span>
            </div>
            <div className="flex items-center gap-3">
              <a
                href={phoneHref}
                className="text-white transition-colors hover:text-[#E4C590] focus-visible:text-[#E4C590] focus-visible:outline-none"
              >
                {phoneDisplay}
              </a>
              <span aria-hidden="true" className="h-1.5 w-1.5 rotate-45 border border-[#E4C590]" />
              <a
                href={emailHref}
                className="text-white transition-colors hover:text-[#E4C590] focus-visible:text-[#E4C590] focus-visible:outline-none"
              >
                {emailDisplay}
              </a>
            </div>
          </div>
        </div>
      )}

      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6 sm:py-4">
        <a
          href="/#top"
          className="group flex items-center rounded-lg py-0.5 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
        >
          <BrandLogo
            alt={`${brandName} Restaurant logo`}
            className="h-8 w-auto transition-opacity duration-300 group-hover:opacity-90 sm:h-10 lg:h-11"
          />
        </a>

        <nav aria-label="Primary navigation" className="hidden items-center gap-7 lg:flex xl:gap-9">
          {NAV_LINKS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="group relative py-2 font-[family-name:var(--font-hero-sans)] text-xs font-bold tracking-[0.2em] text-white uppercase drop-shadow-sm transition-colors duration-300 hover:text-[#E4C590] focus-visible:text-[#E4C590] focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
            >
              <span>{item.label}</span>
              <span
                aria-hidden="true"
                className="absolute right-0 bottom-0 left-0 h-[4px] origin-center scale-x-0 border-y border-[#E4C590] transition-transform duration-300 ease-out group-hover:scale-x-100 group-focus-visible:scale-x-100"
              />
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-3">
          <Link
            to="/login"
            className="sc-btn-primary min-h-9 px-5 py-2 max-sm:px-3.5 max-sm:py-1.5 max-sm:text-[10px] max-sm:tracking-[1.6px] sm:min-h-10"
          >
            Staff Portal
          </Link>

          <button
            type="button"
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-customer-nav"
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="sc-btn-secondary min-h-10 min-w-10 px-3 text-sm lg:hidden"
          >
            {mobileMenuOpen ? '✕' : '☰'}
          </button>
        </div>
      </div>

      {mobileMenuOpen && (
        <nav
          id="mobile-customer-nav"
          aria-label="Mobile navigation"
          className="sc-mobile-drawer border-t border-[#9F783C]/25 bg-[#0D0C0B]/98 px-4 py-4 backdrop-blur-xl lg:hidden"
        >
          <div className="flex flex-col gap-1">
            {NAV_LINKS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className="group flex min-h-11 items-center justify-between border-b border-white/10 px-4 text-xs font-bold tracking-[0.18em] text-white uppercase transition-colors duration-300 last:border-b-0 hover:bg-[#E4C590]/10 hover:text-[#E4C590]"
              >
                <span>{item.label}</span>
                <span
                  aria-hidden="true"
                  className="text-[#E4C590] transition-transform duration-300 motion-safe:group-hover:translate-x-1"
                >
                  →
                </span>
              </a>
            ))}
          </div>
        </nav>
      )}
    </header>
  );
}
