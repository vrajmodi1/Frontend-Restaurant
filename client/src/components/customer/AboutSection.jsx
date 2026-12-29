import { BRAND_ASSETS } from '../../constants/brandAssets.js';
import GoldSeparator from './GoldSeparator.jsx';
import { LuxuryImage, Reveal } from './Reveal.jsx';

export default function AboutSection({ brandName, restaurant }) {
  const policies = restaurant?.policies
    ? restaurant.policies.split('\n').filter(Boolean)
    : [
        'All prices are in INR and exclude applicable GST (5% — CGST 2.5% + SGST 2.5%).',
        'Service charge is optional and is never added without explicit guest consent.',
      ];

  return (
    <section
      id="about"
      className="relative z-10 scroll-mt-20 overflow-hidden border-y border-[#9F783C]/20 bg-[#0D0C0B]/78 py-16 text-[#E8DFD0] sm:py-24"
    >
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0">
        <img
          src={BRAND_ASSETS.testimonialBg}
          alt=""
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover object-center opacity-[0.42] brightness-[1.3] contrast-[1.05]"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#0D0C0B]/85 via-[#0D0C0B]/62 to-[#0D0C0B]/88" />
        <img
          src={BRAND_ASSETS.shape8Png}
          alt=""
          loading="lazy"
          decoding="async"
          className="sc-move-anim absolute top-16 right-8 hidden w-24 opacity-95 brightness-110 xl:block"
        />
      </div>

      <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6">
        <div className="grid grid-cols-1 items-start gap-12 lg:grid-cols-12">
          {/* Left Editorial Column */}
          <Reveal variant="left" delay={40} className="lg:col-span-6">
            <p className="text-xs font-semibold tracking-[0.28em] text-[#D8BD86] uppercase">
              Heritage &amp; Philosophy
            </p>
            <GoldSeparator className="mt-2.5" />
            <h2 className="mt-3 font-serif text-4xl font-semibold tracking-tight text-[#E8DFD0] sm:text-5xl">
              Slow Fire, <em className="font-normal text-[#D8BD86] italic">Whole Spices</em> &amp;
              Warmth
            </h2>

            <blockquote className="mt-6 border-l-2 border-[#D4AF63]/60 pl-5 font-serif text-xl leading-relaxed text-[#E6DDD0] italic">
              &ldquo;Every dish begins hours before evening service—tempering whole spices in copper
              handis and roasting over glowing charcoal.&rdquo;
            </blockquote>

            <p className="mt-6 text-base leading-relaxed text-[#CFC6B8]">
              On Indiranagar&rsquo;s 100 Feet Road, {brandName} brings together regional Indian
              kitchens—from overnight-simmered Dal Makhani and smoky clay-oven kebabs to coastal
              coconut curries and saffron-infused dum biryani.
            </p>
            <p className="mt-4 text-base leading-relaxed text-[#CFC6B8]">
              Each table blends attentive fine-dining hospitality with effortless QR menu browsing,
              live kitchen updates, and clear GST billing—with no app download or account signup
              required.
            </p>

            <Reveal
              as="dl"
              variant="up"
              delay={140}
              className="mt-9 grid grid-cols-1 gap-5 border-t border-[#9F783C]/25 pt-7 sm:grid-cols-3"
            >
              <div>
                <dt className="text-[11px] font-medium tracking-[0.2em] text-[#ABA090] uppercase">
                  Evening &amp; Lunch
                </dt>
                <dd className="mt-1.5 text-sm font-semibold text-[#F5EFE6]">
                  {restaurant?.timings || 'Mon–Sun: 11:30 AM – 11:00 PM IST'}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-medium tracking-[0.2em] text-[#ABA090] uppercase">
                  Tax Transparency
                </dt>
                <dd className="mt-1.5 text-sm font-semibold text-[#E6C27A]">
                  GST {restaurant?.gstRate || '5.00'}% (CGST + SGST)
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-medium tracking-[0.2em] text-[#ABA090] uppercase">
                  Service Charge
                </dt>
                <dd className="mt-1.5 text-sm font-semibold text-[#F5EFE6]">
                  {Number(restaurant?.serviceChargeRate || 0) > 0
                    ? `${restaurant.serviceChargeRate}% (Optional)`
                    : 'Optional (0.00%)'}
                </dd>
              </div>
            </Reveal>
          </Reveal>

          {/* Right Photographic & Policy Column */}
          <div className="relative space-y-6 pt-6 sm:pt-8 lg:col-span-6">
            <div
              aria-hidden="true"
              style={{ backgroundImage: `url(${BRAND_ASSETS.imgPatternSvg})` }}
              className="pointer-events-none absolute -top-4 -right-4 hidden h-64 w-32 bg-repeat opacity-[0.18] sm:block"
            />

            {/* Overlapping Three-Badge Composition (stationary upright badge-2 inner disk + badge-1 behind rotating outer ring) */}
            <div
              aria-hidden="true"
              data-testid="heritage-badges"
              className="pointer-events-none absolute -top-8 -right-2 z-30 h-32 w-32 select-none sm:-top-10 sm:-right-5 sm:h-36 sm:w-36"
            >
              <img
                src={BRAND_ASSETS.badge1Png}
                alt=""
                width={28}
                height={41}
                loading="lazy"
                decoding="async"
                data-testid="heritage-badge-1"
                className="absolute top-1/2 left-1/2 z-10 h-auto w-6 -translate-x-1/2 -translate-y-1/2 object-contain opacity-90 drop-shadow-md"
              />
              <img
                src={BRAND_ASSETS.badge2Png}
                alt=""
                width={133}
                height={134}
                loading="lazy"
                decoding="async"
                data-testid="heritage-badge-3"
                className="absolute inset-0 z-10 h-full w-full object-contain drop-shadow-lg"
              />
              <div className="absolute inset-0 z-20 flex items-center justify-center">
                <img
                  src={BRAND_ASSETS.badge2BgPng}
                  alt=""
                  width={133}
                  height={134}
                  loading="lazy"
                  decoding="async"
                  data-testid="heritage-badge-2"
                  className="sc-badge-spin h-full w-full object-contain drop-shadow-md"
                />
              </div>
            </div>

            <div className="relative z-10 grid grid-cols-1 gap-4 sm:grid-cols-12">
              <Reveal
                variant="right"
                delay={100}
                className="group relative overflow-hidden rounded-3xl border border-[#9F783C]/30 bg-[#141210] transition-[border-color,box-shadow] duration-500 hover:border-[#E6C27A]/55 hover:shadow-[0_18px_46px_-18px_rgba(212,175,99,0.22)] sm:col-span-7"
              >
                <LuxuryImage
                  src="/images/gallery-chef.jpg"
                  alt="Artisan chef garnishing a fine-dining Indian curry with brass tongs and saffron"
                  loading="lazy"
                  className="sc-dish-image aspect-[4/3] h-full w-full object-cover brightness-[1.16] contrast-[1.05] saturate-[1.08]"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#090908]/35 via-transparent to-transparent"
                />
              </Reveal>
              <Reveal
                variant="right"
                delay={200}
                className="group relative overflow-hidden rounded-3xl border border-[#9F783C]/30 bg-[#141210] transition-[border-color,box-shadow] duration-500 hover:border-[#E6C27A]/55 hover:shadow-[0_18px_46px_-18px_rgba(212,175,99,0.22)] sm:col-span-5"
              >
                <LuxuryImage
                  src="/images/dish-curry.jpg"
                  alt="Slow-simmered Dal Makhani in hammered copper ware with blistered garlic naan"
                  loading="lazy"
                  className="sc-dish-image aspect-[4/3] h-full w-full object-cover brightness-[1.16] contrast-[1.05] saturate-[1.08]"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#090908]/35 via-transparent to-transparent"
                />
              </Reveal>
              <Reveal
                variant="up"
                delay={230}
                className="group relative overflow-hidden rounded-3xl border border-[#9F783C]/30 bg-[#141210] transition-[border-color,box-shadow] duration-500 hover:border-[#E6C27A]/55 hover:shadow-[0_18px_46px_-18px_rgba(212,175,99,0.22)] sm:col-span-12"
              >
                <LuxuryImage
                  src={BRAND_ASSETS.aboutBannerImg}
                  alt="Warm lantern-lit courtyard dining room prepared for evening dinner service"
                  loading="lazy"
                  className="sc-dish-image aspect-[16/10] h-full w-full object-cover object-center brightness-[1.16] contrast-[1.05] saturate-[1.08]"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#090908]/35 via-transparent to-transparent"
                />
              </Reveal>
            </div>

            <Reveal
              variant="up"
              delay={260}
              className="rounded-3xl border border-[#9F783C]/30 bg-[#141210] p-6 shadow-xl transition-[border-color] duration-500 hover:border-[#D4AF63]/50 sm:p-7"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[#9F783C]/20 pb-3.5">
                <h3 className="font-serif text-2xl font-semibold text-[#F5EFE6]">
                  Guest &amp; Billing Policies
                </h3>
                <span className="text-[10px] font-semibold tracking-[0.2em] text-[#E6C27A] uppercase">
                  Transparent INR
                </span>
              </div>
              <ul className="mt-4 space-y-3 text-sm leading-relaxed text-[#CFC6B8]">
                {policies.map((line, i) => (
                  <li key={i} className="flex gap-3">
                    <span
                      aria-hidden="true"
                      className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#D4AF63]"
                    />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </Reveal>
          </div>
        </div>
      </div>
    </section>
  );
}
