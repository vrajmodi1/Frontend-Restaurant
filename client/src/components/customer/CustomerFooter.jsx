import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BRAND_ASSETS } from '../../constants/brandAssets.js';
import BrandLogo from './BrandLogo.jsx';
import { Reveal } from './Reveal.jsx';

const DEMO_GSTINS = new Set(['29AABCS1429B1Z5']);
const DEMO_FSSAI = new Set(['11223344005566']);

const FOOTER_LEFT_LINKS = [
  { href: '/#featured', label: 'Signatures' },
  { href: '/#menu', label: 'Menu' },
  { href: '/#about', label: 'Heritage' },
  { href: '/#gallery', label: 'Gallery' },
  { href: '/#contact', label: 'Contact' },
];

function isGenuineTaxIdentifier(value, demoSet) {
  const normalized = String(value || '').trim();
  if (!normalized) return false;
  if (demoSet.has(normalized.toUpperCase())) return false;
  if (/demo|test|placeholder|sample|xxxx/i.test(normalized)) return false;
  return true;
}

/**
 * Customer-facing architectural Dark Luxury footer matching the attached reference:
 * bright full-bleed culinary backdrop, left/right navigation columns, and ornate
 * diamond-bordered center brand box with verified Spice Courtyard hospitality info.
 */
export default function CustomerFooter({ brandName = 'Spice Courtyard', restaurant }) {
  const showGstin = isGenuineTaxIdentifier(restaurant?.gstin, DEMO_GSTINS);
  const showFssai = isGenuineTaxIdentifier(restaurant?.fssaiNumber, DEMO_FSSAI);

  const phoneDisplay = restaurant?.contactPhone || '+91 80 4123 5678';
  const phoneHref = `tel:${phoneDisplay.replace(/[^+\d]/g, '')}`;
  const emailDisplay = restaurant?.contactEmail || 'hello@spicecourtyard.in';
  const emailHref = `mailto:${emailDisplay}`;
  const addressDisplay =
    restaurant?.address ||
    '42 Indiranagar 100 Feet Road, HAL 2nd Stage, Bengaluru, Karnataka 560038';
  const timingsDisplay = restaurant?.timings || 'Mon–Sun: 11:30 AM – 11:00 PM IST';
  const mapsHref = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addressDisplay)}`;

  const [guestEmail, setGuestEmail] = useState('');
  const [connectNotice, setConnectNotice] = useState('');

  function handleInquiryEmail(e) {
    e.preventDefault();
    const cleaned = guestEmail.trim();
    if (!cleaned || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
      setConnectNotice('Please enter a valid email address.');
      return;
    }
    setConnectNotice(`Ready to write our desk at ${emailDisplay} from ${cleaned}.`);
  }

  return (
    <footer
      id="footer"
      className="relative z-10 overflow-hidden border-t border-[#9F783C]/25 bg-[#090908] text-center text-[#CFC6B8]"
    >
      {/* Full-coverage culinary platter backdrop matching attached reference footer */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0">
        <img
          src={BRAND_ASSETS.footerBg}
          alt=""
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover object-center opacity-95 brightness-[1.28] contrast-[1.06] saturate-[1.08]"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#090908]/55 via-[#090908]/30 to-[#090908]/15" />
      </div>

      <div className="relative z-10 mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-24">
        <Reveal
          variant="up"
          className="grid grid-cols-2 items-start gap-x-6 gap-y-10 lg:grid-cols-[0.45fr_1fr_0.45fr] lg:items-center lg:gap-12"
        >
          {/* Center Featured Brand Card (visually central on desktop; first full-width on mobile stack) */}
          <div className="relative order-1 col-span-2 mx-auto w-full max-w-xl overflow-hidden bg-[#0E0D0B] px-6 py-10 shadow-2xl sm:px-14 sm:py-16 lg:order-2 lg:col-span-1 lg:max-w-none lg:px-14 lg:py-20">
            {/* Tile pattern inside brand card */}
            <div
              aria-hidden="true"
              style={{ backgroundImage: `url(${BRAND_ASSETS.footerFormBg})` }}
              className="pointer-events-none absolute inset-0 bg-top bg-repeat opacity-[0.88]"
            />
            {/* Ornate left & right gold diamond strips matching footer-form-pattern.svg */}
            <div
              aria-hidden="true"
              style={{ backgroundImage: `url(${BRAND_ASSETS.footerFormPatternSvg})` }}
              className="pointer-events-none absolute inset-y-0 left-0 w-[15px] bg-repeat-y opacity-90"
            />
            <div
              aria-hidden="true"
              style={{ backgroundImage: `url(${BRAND_ASSETS.footerFormPatternSvg})` }}
              className="pointer-events-none absolute inset-y-0 right-0 w-[15px] bg-repeat-y opacity-90"
            />

            <div className="relative z-10">
              <a
                href="/#top"
                className="inline-block focus-visible:ring-2 focus-visible:ring-[#E4C590] focus-visible:outline-none"
              >
                <BrandLogo
                  alt={`${brandName} Restaurant logo`}
                  className="mx-auto h-11 w-auto sm:h-12"
                />
              </a>

              <div className="mt-8 space-y-2 text-sm leading-relaxed text-[#CFC6B8]">
                <address className="not-italic">{addressDisplay}</address>
                <p>
                  <a
                    href={emailHref}
                    className="inline-block text-[#D6CEC2] transition-colors hover:text-[#E4C590] focus-visible:text-[#E4C590] focus-visible:outline-none"
                  >
                    {emailDisplay}
                  </a>
                </p>
                <p>
                  <a
                    href={phoneHref}
                    className="inline-block text-[#D6CEC2] transition-colors hover:text-[#E4C590] focus-visible:text-[#E4C590] focus-visible:outline-none"
                  >
                    Booking Request : {phoneDisplay}
                  </a>
                </p>
                <p className="text-[#E8DFD0]">Open : {timingsDisplay}</p>
                {(showGstin || showFssai) && (
                  <p className="pt-1 font-mono text-xs text-[#CFC6B8]">
                    {showGstin && <span>GSTIN: {restaurant.gstin}</span>}
                    {showGstin && showFssai && <span aria-hidden="true"> · </span>}
                    {showFssai && <span>FSSAI: {restaurant.fssaiNumber}</span>}
                  </p>
                )}
              </div>

              {/* Three rotating gold diamond ornaments matching reference */}
              <div aria-hidden="true" className="my-8 flex items-center justify-center gap-1">
                <span className="sc-separator-spin h-2 w-2 rotate-45 border border-[#E4C590]" />
                <span className="sc-separator-spin h-2 w-2 rotate-45 border border-[#E4C590]" />
                <span className="sc-separator-spin h-2 w-2 rotate-45 border border-[#E4C590]" />
              </div>

              <p className="font-[family-name:var(--font-hero-serif)] text-3xl leading-tight font-normal text-white sm:text-[2.1rem]">
                Hospitality Desk
              </p>
              <p className="mt-1.5 text-sm text-[#CFC6B8]">
                All prices in <span className="font-medium text-white">INR (₹)</span> · Direct table
                inquiries
              </p>

              <form
                onSubmit={handleInquiryEmail}
                className="mx-auto mt-6 flex max-w-md flex-col sm:flex-row"
                noValidate
              >
                <div className="relative flex-1">
                  <label htmlFor="footer-email-connect" className="sr-only">
                    Your email
                  </label>
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-white/80"
                  >
                    <rect x="3" y="5" width="18" height="14" rx="2" />
                    <path d="m3 7 9 6 9-6" />
                  </svg>
                  <input
                    id="footer-email-connect"
                    type="email"
                    value={guestEmail}
                    onChange={(e) => {
                      setGuestEmail(e.target.value);
                      if (connectNotice) setConnectNotice('');
                    }}
                    placeholder="Your email"
                    autoComplete="email"
                    className="min-h-13 w-full border border-white/10 bg-[#1B1C1D] py-3 pr-4 pl-11 text-sm text-white placeholder-[#D6CEC2]/80 transition-colors focus:border-[#E4C590] focus:outline-none"
                  />
                </div>
                <button type="submit" className="sc-btn-primary min-h-13 shrink-0 px-7 py-3">
                  Connect
                </button>
              </form>

              {connectNotice && (
                <p role="status" className="mt-3 text-xs text-[#E4C590]">
                  {connectNotice}{' '}
                  <a
                    href={`${emailHref}?subject=${encodeURIComponent(`Guest Inquiry (${guestEmail.trim()})`)}`}
                    className="underline hover:text-white"
                  >
                    Open Email Client →
                  </a>
                </p>
              )}
            </div>
          </div>

          {/* Left Navigation Column matching footer-list */}
          <ul className="order-2 grid gap-3.5 sm:gap-5 lg:order-1">
            {FOOTER_LEFT_LINKS.map((item) => (
              <li key={item.href}>
                <a
                  href={item.href}
                  className="inline-block font-[family-name:var(--font-hero-sans)] text-xs font-bold tracking-[2px] text-[#D6CEC2] uppercase transition-colors duration-200 hover:text-[#E4C590] focus-visible:text-[#E4C590] focus-visible:outline-none sm:tracking-[3px]"
                >
                  {item.label}
                </a>
              </li>
            ))}
          </ul>

          {/* Right Action & Directory Column matching footer-list */}
          <ul className="order-3 grid gap-3.5 sm:gap-5 lg:order-3">
            <li>
              <Link
                to="/login"
                className="inline-block font-[family-name:var(--font-hero-sans)] text-xs font-bold tracking-[2px] text-[#D6CEC2] uppercase transition-colors duration-200 hover:text-[#E4C590] focus-visible:text-[#E4C590] focus-visible:outline-none sm:tracking-[3px]"
              >
                Staff Portal
              </Link>
            </li>
            <li>
              <a
                href={mapsHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-block font-[family-name:var(--font-hero-sans)] text-xs font-bold tracking-[2px] text-[#D6CEC2] uppercase transition-colors duration-200 hover:text-[#E4C590] focus-visible:text-[#E4C590] focus-visible:outline-none sm:tracking-[3px]"
              >
                Google Map
              </a>
            </li>
            <li>
              <a
                href={phoneHref}
                className="inline-block font-[family-name:var(--font-hero-sans)] text-xs font-bold tracking-[2px] text-[#D6CEC2] uppercase transition-colors duration-200 hover:text-[#E4C590] focus-visible:text-[#E4C590] focus-visible:outline-none sm:tracking-[3px]"
              >
                Call Desk
              </a>
            </li>
            <li>
              <a
                href={emailHref}
                className="inline-block font-[family-name:var(--font-hero-sans)] text-xs font-bold tracking-[2px] text-[#D6CEC2] uppercase transition-colors duration-200 hover:text-[#E4C590] focus-visible:text-[#E4C590] focus-visible:outline-none sm:tracking-[3px]"
              >
                Email Desk
              </a>
            </li>
            <li>
              <a
                href="/#top"
                className="inline-block font-[family-name:var(--font-hero-sans)] text-xs font-bold tracking-[2px] text-[#D6CEC2] uppercase transition-colors duration-200 hover:text-[#E4C590] focus-visible:text-[#E4C590] focus-visible:outline-none sm:tracking-[3px]"
              >
                Back to Top
              </a>
            </li>
          </ul>
        </Reveal>

        {/* Copyright line & circular champagne Back-to-Top button matching reference bottom-right */}
        <div className="relative mt-10 pt-6 text-center text-xs tracking-wide text-[#D6CEC2] sm:mt-14">
          <p>
            © {new Date().getFullYear()} {brandName} · Prices in INR · Times in Asia/Kolkata
          </p>
        </div>
      </div>

      <a
        href="/#top"
        aria-label="Back to top"
        className="absolute right-6 bottom-6 z-20 hidden h-11 w-11 items-center justify-center rounded-full border border-[#E4C590] bg-[#E4C590] text-[#090908] shadow-lg transition-colors duration-200 hover:bg-white hover:text-[#090908] focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none sm:inline-flex"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          className="h-4 w-4"
        >
          <path d="m18 15-6-6-6 6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </a>
    </footer>
  );
}
