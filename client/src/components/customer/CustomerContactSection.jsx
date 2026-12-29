import { useState } from 'react';
import { BRAND_ASSETS } from '../../constants/brandAssets.js';
import { Reveal } from './Reveal.jsx';

const PARTY_OPTIONS = [
  '1 Person',
  '2 Persons',
  '3 Persons',
  '4 Persons',
  '5 Persons',
  '6 Persons',
  '7+ Persons',
];

const TIME_SLOTS = ['12:00 pm', '01:30 pm', '07:00 pm', '08:00 pm', '09:00 pm', '10:00 pm'];

/**
 * Customer-facing Online Reservation & Contact Us two-column section matching
 * the Dark Luxury design reference with verified restaurant details and bright ambient backdrop.
 */
export default function CustomerContactSection({ restaurant }) {
  const phoneDisplay = restaurant?.contactPhone || '+91 80 4123 5678';
  const phoneHref = `tel:${phoneDisplay.replace(/[^+\d]/g, '')}`;
  const emailDisplay = restaurant?.contactEmail || 'hello@spicecourtyard.in';
  const emailHref = `mailto:${emailDisplay}`;
  const addressDisplay =
    restaurant?.address ||
    '42 Indiranagar 100 Feet Road, HAL 2nd Stage, Bengaluru, Karnataka 560038';
  const timingsDisplay = restaurant?.timings || 'Mon–Sun: 11:30 AM – 11:00 PM IST';
  const mapsHref = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addressDisplay)}`;

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [partySize, setPartySize] = useState('1 Person');
  const [date, setDate] = useState('');
  const [timeSlot, setTimeSlot] = useState('08:00 pm');
  const [message, setMessage] = useState('');
  const [formError, setFormError] = useState('');
  const [submittedRequest, setSubmittedRequest] = useState(null);

  function handleSubmit(e) {
    e.preventDefault();
    const trimmedName = name.trim();
    const digits = phone.replace(/\D/g, '');

    if (trimmedName.length < 2) {
      setFormError('Please enter your name so our host desk can address your request.');
      return;
    }
    if (digits.length < 7) {
      setFormError('Please enter a valid contact phone number.');
      return;
    }

    setFormError('');
    setSubmittedRequest({
      name: trimmedName,
      phone: phone.trim(),
      partySize,
      date: date || 'Flexible date',
      timeSlot,
      message: message.trim(),
    });
  }

  const mailtoInquiryHref = submittedRequest
    ? `mailto:${emailDisplay}?subject=${encodeURIComponent(
        `Table Reservation Inquiry — ${submittedRequest.name} (${submittedRequest.partySize})`
      )}&body=${encodeURIComponent(
        [
          `Guest Name: ${submittedRequest.name}`,
          `Phone: ${submittedRequest.phone}`,
          `Party Size: ${submittedRequest.partySize}`,
          `Date: ${submittedRequest.date}`,
          `Preferred Time: ${submittedRequest.timeSlot}`,
          submittedRequest.message ? `Message: ${submittedRequest.message}` : '',
        ]
          .filter(Boolean)
          .join('\n')
      )}`
    : emailHref;

  return (
    <section
      id="contact"
      className="relative z-10 scroll-mt-20 overflow-hidden border-t border-[#9F783C]/25 bg-[#090908] text-[#D6CEC2]"
    >
      {/* Full-section testimonial culinary photography backdrop (testimonial-bg.jpg) */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0">
        <img
          src={BRAND_ASSETS.testimonialBg}
          alt=""
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover object-top opacity-[0.95] brightness-[1.35] contrast-[1.06] saturate-[1.08]"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#090908]/45 via-[#090908]/50 to-[#090908]/80" />
      </div>

      {/* Bottom-right floating culinary accent from Style Guide Assets */}
      <img
        src={BRAND_ASSETS.shape7Png}
        alt=""
        aria-hidden="true"
        loading="lazy"
        decoding="async"
        className="sc-move-anim pointer-events-none absolute right-2 bottom-8 z-20 hidden w-36 opacity-95 brightness-110 drop-shadow-2xl select-none lg:block xl:right-6 xl:w-44"
      />

      <div className="relative z-10 mx-auto max-w-6xl px-4 pt-20 pb-20 sm:px-6 sm:pt-28 sm:pb-28">
        {/* Centered Guest Testimonial Quote matching screenshot reference over testimonial-bg */}
        <Reveal variant="up" className="mx-auto max-w-4xl pb-16 text-center sm:pb-24">
          <div
            aria-hidden="true"
            className="font-[family-name:var(--font-hero-serif)] text-6xl leading-[0.7] text-[#FAF6EE] sm:text-7xl"
          >
            &rdquo;
          </div>
          <blockquote className="mt-4 font-[family-name:var(--font-hero-serif)] text-3xl leading-[1.24] font-normal tracking-tight text-[#FAF6EE] drop-shadow-[0_2px_12px_rgba(0,0,0,0.65)] sm:text-4xl lg:text-[3.1rem]">
            I wanted to thank you for inviting me down for that amazing dinner the other night. The
            food was extraordinary.
          </blockquote>

          <div aria-hidden="true" className="my-8 flex items-center justify-center gap-1.5">
            <span className="sc-separator-spin h-2 w-2 rotate-45 border border-[#E4C590]" />
            <span className="sc-separator-spin h-2 w-2 rotate-45 border border-[#E4C590]" />
            <span className="sc-separator-spin h-2 w-2 rotate-45 border border-[#E4C590]" />
          </div>

          <div className="flex flex-col items-center">
            <img
              src={BRAND_ASSETS.testiAvatar}
              alt="Portrait of Sam Jhonson"
              width={96}
              height={96}
              loading="lazy"
              decoding="async"
              className="h-24 w-24 rounded-full border border-[#E4C590]/45 object-cover shadow-lg"
            />
            <p className="mt-3.5 font-[family-name:var(--font-hero-sans)] text-xs font-bold tracking-[0.28em] text-[#E4C590] uppercase drop-shadow-[0_1px_6px_rgba(0,0,0,0.75)]">
              Sam Jhonson
            </p>
          </div>
        </Reveal>

        <Reveal
          variant="up"
          className="grid grid-cols-1 overflow-hidden border border-[#9F783C]/35 bg-[#090908] shadow-2xl lg:grid-cols-[1.55fr_0.85fr]"
        >
          {/* Left Panel: Online Reservation Form */}
          <div className="p-6 sm:p-10 lg:p-14">
            <h2 className="text-center font-[family-name:var(--font-hero-serif)] text-4xl font-normal tracking-tight text-[#FAF6EE] sm:text-5xl">
              Online Reservation
            </h2>
            <p className="mt-3 text-center text-sm text-[#D6CEC2]">
              Booking request{' '}
              <a
                href={phoneHref}
                className="font-medium text-[#E4C590] underline decoration-[#E4C590]/60 underline-offset-4 transition-colors hover:text-[#FAF6EE]"
              >
                {phoneDisplay}
              </a>{' '}
              or fill out the inquiry form
            </p>

            {submittedRequest ? (
              <div
                role="status"
                className="mt-8 rounded-xl border border-[#E4C590]/45 bg-[#141210] p-6 text-center sm:p-8"
              >
                <p className="font-[family-name:var(--font-hero-sans)] text-xs font-bold tracking-[0.28em] text-[#E4C590] uppercase">
                  Inquiry Prepared
                </p>
                <h3 className="mt-2 font-[family-name:var(--font-hero-serif)] text-2xl font-normal text-[#FAF6EE]">
                  Thank you, {submittedRequest.name}
                </h3>
                <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[#CFC6B8]">
                  Request details prepared for {submittedRequest.partySize} on{' '}
                  <strong className="text-[#FAF6EE]">{submittedRequest.date}</strong> at{' '}
                  <strong className="text-[#FAF6EE]">{submittedRequest.timeSlot}</strong>. Send
                  directly to our host desk or call {phoneDisplay} to confirm availability.
                </p>

                <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                  <a href={mailtoInquiryHref} className="sc-btn-primary min-h-11 px-6 py-2.5">
                    Send Request via Email
                  </a>
                  <button
                    type="button"
                    onClick={() => setSubmittedRequest(null)}
                    className="sc-btn-secondary min-h-11 px-5 py-2.5"
                  >
                    Edit Inquiry
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="mt-9 space-y-4" noValidate>
                {formError && (
                  <div
                    role="alert"
                    className="border border-red-400/45 bg-red-950/60 px-4 py-3 text-sm text-red-100"
                  >
                    {formError}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="res-name" className="sr-only">
                      Your Name
                    </label>
                    <input
                      id="res-name"
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Your Name"
                      autoComplete="name"
                      required
                      className="min-h-13 w-full border border-white/10 bg-[#161718] px-4 py-3 text-sm text-[#FAF6EE] placeholder-[#CFC6B8]/80 transition-colors focus:border-[#E4C590] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="res-phone" className="sr-only">
                      Phone Number
                    </label>
                    <input
                      id="res-phone"
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="Phone Number"
                      autoComplete="tel"
                      required
                      className="min-h-13 w-full border border-white/10 bg-[#161718] px-4 py-3 text-sm text-[#FAF6EE] placeholder-[#CFC6B8]/80 transition-colors focus:border-[#E4C590] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div className="relative">
                    <label htmlFor="res-guests" className="sr-only">
                      Party Size
                    </label>
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#FAF6EE]/80"
                    >
                      <path d="M20 21a8 8 0 0 0-16 0" strokeLinecap="round" />
                      <circle cx="12" cy="8" r="4" />
                    </svg>
                    <select
                      id="res-guests"
                      value={partySize}
                      onChange={(e) => setPartySize(e.target.value)}
                      className="min-h-13 w-full appearance-none border border-white/10 bg-[#161718] py-3 pr-9 pl-10 text-sm text-[#FAF6EE] transition-colors focus:border-[#E4C590] focus:outline-none"
                    >
                      {PARTY_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-[#CFC6B8]"
                    >
                      <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </div>

                  <div className="relative">
                    <label htmlFor="res-date" className="sr-only">
                      Reservation Date
                    </label>
                    <input
                      id="res-date"
                      type="date"
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                      aria-label="Reservation Date"
                      className="min-h-13 w-full border border-white/10 bg-[#161718] px-4 py-3 text-sm text-[#FAF6EE] [color-scheme:dark] transition-colors focus:border-[#E4C590] focus:outline-none"
                    />
                  </div>

                  <div className="relative">
                    <label htmlFor="res-time" className="sr-only">
                      Preferred Time
                    </label>
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#FAF6EE]/80"
                    >
                      <circle cx="12" cy="12" r="9" />
                      <path d="M12 7v5l3 2" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    <select
                      id="res-time"
                      value={timeSlot}
                      onChange={(e) => setTimeSlot(e.target.value)}
                      className="min-h-13 w-full appearance-none border border-white/10 bg-[#161718] py-3 pr-9 pl-10 text-sm text-[#FAF6EE] transition-colors focus:border-[#E4C590] focus:outline-none"
                    >
                      {TIME_SLOTS.map((slot) => (
                        <option key={slot} value={slot}>
                          {slot}
                        </option>
                      ))}
                    </select>
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-[#CFC6B8]"
                    >
                      <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </div>
                </div>

                <div>
                  <label htmlFor="res-message" className="sr-only">
                    Message or seating preference
                  </label>
                  <textarea
                    id="res-message"
                    rows={4}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Message"
                    className="w-full resize-none border border-white/10 bg-[#161718] p-4 text-sm text-[#FAF6EE] placeholder-[#CFC6B8]/80 transition-colors focus:border-[#E4C590] focus:outline-none"
                  />
                </div>

                <button type="submit" className="sc-btn-primary min-h-13 w-full px-6 py-3.5">
                  Book A Table
                </button>
              </form>
            )}
          </div>

          {/* Right Panel: Patterned Contact Us Column */}
          <div className="relative flex flex-col justify-center overflow-hidden border-t border-[#9F783C]/20 bg-[#0D0C0B] p-8 text-center sm:p-10 lg:border-t-0 lg:border-l lg:border-[#9F783C]/20 lg:p-12">
            <div
              aria-hidden="true"
              style={{ backgroundImage: `url(${BRAND_ASSETS.formPatternPng})` }}
              className="pointer-events-none absolute inset-0 bg-repeat opacity-[0.2]"
            />
            <div className="relative z-10">
              <h3 className="font-[family-name:var(--font-hero-serif)] text-4xl leading-[1.08] font-normal text-[#FAF6EE] sm:text-5xl">
                Contact Us
              </h3>

              <div className="mt-8">
                <p className="font-[family-name:var(--font-hero-sans)] text-xs font-bold tracking-wider text-[#FAF6EE]">
                  Booking Request
                </p>
                <a
                  href={phoneHref}
                  className="sc-contact-underline mt-2 inline-block font-[family-name:var(--font-hero-sans)] text-2xl font-normal tracking-wide text-[#E4C590] transition-colors hover:text-[#FAF6EE] focus-visible:ring-2 focus-visible:ring-[#E4C590] focus-visible:outline-none"
                >
                  {phoneDisplay}
                </a>
              </div>

              <span
                aria-hidden="true"
                className="mx-auto my-6 block h-2 w-2 rotate-45 border border-[#E4C590]"
              />

              <div className="space-y-6 text-sm leading-relaxed text-[#CFC6B8]">
                <div>
                  <p className="font-[family-name:var(--font-hero-sans)] text-xs font-bold tracking-wider text-[#FAF6EE]">
                    Location
                  </p>
                  <p className="mx-auto mt-1.5 max-w-xs">{addressDisplay}</p>
                  <a
                    href={mapsHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="sc-btn-text mt-2 inline-block underline decoration-[#E4C590]/40 underline-offset-4"
                  >
                    View on Google Maps ↗
                  </a>
                </div>

                <div>
                  <p className="font-[family-name:var(--font-hero-sans)] text-xs font-bold tracking-wider text-[#FAF6EE]">
                    Opening Hours
                  </p>
                  <p className="mt-1.5 text-[#E8DFD0]">{timingsDisplay}</p>
                </div>

                <div>
                  <p className="font-[family-name:var(--font-hero-sans)] text-xs font-bold tracking-wider text-[#FAF6EE]">
                    Email Desk
                  </p>
                  <a
                    href={emailHref}
                    className="mt-1.5 inline-block text-[#E8DFD0] transition-colors hover:text-[#E4C590] focus-visible:ring-2 focus-visible:ring-[#E4C590] focus-visible:outline-none"
                  >
                    {emailDisplay}
                  </a>
                </div>
              </div>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
