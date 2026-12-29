import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const MOCK_RESTAURANT = {
  restaurantName: 'Spice Courtyard',
  address: '42 Indiranagar 100 Feet Road, HAL 2nd Stage, Bengaluru, Karnataka 560038',
  timings: 'Mon–Sun: 11:30 AM – 11:00 PM IST',
  contactPhone: '+91 80 4123 5678',
  contactEmail: 'hello@spicecourtyard.in',
  gstin: '29AABCS1429B1Z5',
  fssaiNumber: '11223344005566',
  gstRate: '5.00',
  serviceChargeRate: '0.00',
  policies: 'All prices are in INR and exclude applicable GST.\nService charge is optional.',
};

const MOCK_ITEMS = [
  {
    id: 1,
    name: 'Paneer Tikka',
    categoryName: 'Starters',
    price: '280.00',
    isVeg: true,
    available: true,
    orderedCount: 18,
    description: 'Char-grilled cottage cheese cubes marinated in hung curd and Kashmiri spices.',
  },
  {
    id: 2,
    name: 'Dal Makhani',
    categoryName: 'Main Course',
    price: '310.00',
    isVeg: true,
    available: true,
    orderedCount: 24,
    description: 'Black lentils slow-simmered overnight with tomatoes, white butter, and cream.',
  },
];

test.describe('Customer-facing Spice Courtyard E2E, responsive & accessibility suite', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/menu/public/restaurant', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ restaurant: MOCK_RESTAURANT }),
      })
    );

    await page.route('**/api/menu/public/categories', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          categories: [
            { id: 1, name: 'Starters', description: 'Tandoor starters', itemCount: 1 },
            { id: 2, name: 'Main Course', description: 'Slow-simmered curries', itemCount: 1 },
          ],
        }),
      })
    );

    await page.route('**/api/menu/public/featured*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items: MOCK_ITEMS }),
      })
    );

    await page.route('**/api/menu/public/items*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: MOCK_ITEMS,
          pagination: {
            page: 1,
            totalPages: 1,
            total: 2,
            hasPreviousPage: false,
            hasNextPage: false,
          },
        }),
      })
    );

    await page.route('**/api/auth/csrf', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ csrfToken: 'test-csrf' }),
      })
    );

    await page.route('**/api/auth/refresh', (route) =>
      route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({
          success: false,
          error: { code: 'UNAUTHORIZED', message: 'No session' },
        }),
      })
    );
  });

  test('Home, Menu, About, Gallery & Contact render cleanly with zero critical/serious axe violations', async ({
    page,
  }, testInfo) => {
    const pageErrors = [];
    const consoleErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.goto('/');

    await expect(page.locator('#top h1')).toBeVisible();
    await expect(page.getByRole('heading', { name: /Signature Dishes/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: /The Tasting Menu/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Slow Fire, Whole Spices/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Inside Spice Courtyard/i })).toBeVisible();
    await expect(page.locator('#contact').getByText('42 Indiranagar 100 Feet Road')).toBeVisible();
    await expect(page.getByText('Paneer Tikka').first()).toBeVisible();

    // Verify official Logo.png loads cleanly with original 3584:1120 aspect ratio in Navbar & Footer
    const navLogo = page.locator('header img');
    await expect(navLogo).toHaveJSProperty('complete', true, { timeout: 12000 });
    await expect(navLogo).toHaveJSProperty('naturalWidth', 3584);
    const navLogoMetrics = await navLogo.evaluate((el) => ({
      naturalWidth: el.naturalWidth,
      naturalHeight: el.naturalHeight,
      rectWidth: el.getBoundingClientRect().width,
      rectHeight: el.getBoundingClientRect().height,
    }));
    expect(navLogoMetrics.naturalHeight).toBe(1120);
    expect(
      Math.abs(
        navLogoMetrics.rectWidth / navLogoMetrics.rectHeight -
          navLogoMetrics.naturalWidth / navLogoMetrics.naturalHeight
      )
    ).toBeLessThan(0.05);

    const footerLogo = page
      .locator('#footer')
      .getByRole('img', { name: 'Spice Courtyard Restaurant logo' });
    await expect(footerLogo).toHaveJSProperty('complete', true, { timeout: 12000 });
    await expect(footerLogo).toHaveJSProperty('naturalWidth', 3584);

    // Verify customer Navbar links are crisp white (#ffffff) and wired to /#section targets
    // and desktop hamburger menu button stays hidden on wide viewports (>= 1024px)
    const navMenuToggle = page.getByRole('button', { name: /navigation menu/i });
    if (testInfo.project.name === 'desktop-chromium') {
      await expect(navMenuToggle).toBeHidden();
    } else {
      await expect(navMenuToggle).toBeVisible();
    }

    const signaturesNavLink = page.locator('header nav a', { hasText: 'Signatures' });
    if (await signaturesNavLink.isVisible()) {
      await expect(signaturesNavLink).toHaveAttribute('href', '/#featured');
      const linkColor = await signaturesNavLink.evaluate((el) => window.getComputedStyle(el).color);
      expect(linkColor).toBe('rgb(255, 255, 255)');
    }

    // Verify rebuilt 3-slide centered Hero (5s rotation, 1.4s crossfade, old copy removed)
    const heroSection = page.locator('#top');
    await expect(heroSection.getByText(/Contemporary Indian Dining/i)).toHaveCount(0);
    await expect(heroSection.getByText(/Charcoal, Saffron & Courtyard/i)).toHaveCount(0);
    await expect(heroSection.getByRole('link', { name: 'Explore Menu' })).toHaveCount(0);

    const heroFirstSlide = page.getByTestId('hero-slideshow-image').first();
    await expect(heroFirstSlide).toHaveAttribute('data-active', 'true');
    await expect(heroFirstSlide).toHaveAttribute('data-slide-key', 'hero-slider-1');
    await expect(heroFirstSlide).toHaveJSProperty('naturalWidth', 1880);

    const heroTiming = await heroFirstSlide.evaluate((el) => {
      const style = window.getComputedStyle(el);
      return {
        transitionDuration: style.transitionDuration,
        animationDuration: style.animationDuration,
      };
    });
    expect(heroTiming.transitionDuration).toBe('1.4s');
    expect(heroTiming.animationDuration).toBe('5s');

    const heroIndicators = heroSection
      .getByRole('group', { name: 'Hero slide selection' })
      .getByRole('button');
    await expect(heroIndicators).toHaveCount(3);
    await expect(heroIndicators.first()).toHaveAttribute('aria-pressed', 'true');

    // Slide 1 copy + /#menu CTA
    await expect(heroSection.getByText('delightful experience')).toBeVisible();
    await expect(heroSection.locator('h1')).toHaveText(/Flavors Inspired by\s*the Seasons/);
    await expect(heroSection.getByRole('link', { name: 'View Our Menu' })).toHaveAttribute(
      'href',
      '/#menu'
    );

    // Manual indicator selection to Slide 2 sets Slide 2 active over opaque outgoing Slide 1
    await heroIndicators.nth(1).click();
    await expect(heroIndicators.nth(1)).toHaveAttribute('aria-pressed', 'true');
    await expect(heroSection.getByText('amazing & delicious')).toBeVisible();
    await expect(heroSection.locator('h1')).toHaveText(/Where every flavor\s*tells a story/);
    const heroSecondSlide = page.getByTestId('hero-slideshow-image').nth(1);
    await expect(heroSecondSlide).toHaveAttribute('data-active', 'true');
    await expect(heroFirstSlide).toHaveAttribute('data-outgoing', 'true');
    const outgoingOpacity = await heroFirstSlide.evaluate(
      (el) => window.getComputedStyle(el).opacity
    );
    expect(outgoingOpacity).toBe('1');

    // Remains on Slide 2 before 5s and advances automatically to Slide 3 after 5s
    await page.waitForTimeout(2000);
    await expect(heroIndicators.nth(1)).toHaveAttribute('aria-pressed', 'true');
    await page.waitForTimeout(3300);
    await expect(heroIndicators.nth(2)).toHaveAttribute('aria-pressed', 'true');
    await expect(heroSection.getByText('Traditional & Hygiene')).toBeVisible();
    await expect(heroSection.locator('h1')).toHaveText(/For the love of\s*delicious food/);

    // Ensure foreground hero container stacks cleanly above background scrims and run Axe on all 3 slides
    const heroZOrder = await heroSection.evaluate((section) => {
      const bg = section.querySelector('[aria-hidden="true"]');
      const fg = section.querySelector('.z-10');
      return {
        bgZ: bg ? Number(window.getComputedStyle(bg).zIndex) : -1,
        fgZ: fg ? Number(window.getComputedStyle(fg).zIndex) : -1,
      };
    });
    expect(heroZOrder.fgZ).toBeGreaterThan(heroZOrder.bgZ);

    for (let slideIdx = 0; slideIdx < 3; slideIdx += 1) {
      await heroIndicators.nth(slideIdx).click();
      await expect(heroIndicators.nth(slideIdx)).toHaveAttribute('aria-pressed', 'true');
      await expect(heroSection.locator('.sc-hero-text-reveal').last()).toHaveCSS('opacity', '1');
      const heroAxe = await new AxeBuilder({ page }).include('#top').analyze();
      const heroContrastOrCritical = heroAxe.violations.filter(
        (v) => v.impact === 'critical' || v.impact === 'serious'
      );
      expect(heroContrastOrCritical).toEqual([]);
    }

    const headerBgAtTop = await page
      .locator('header')
      .evaluate((el) => window.getComputedStyle(el).backgroundColor);
    expect(headerBgAtTop).toBe('rgba(0, 0, 0, 0)');

    // Clicking "View Our Menu" navigates cleanly to /#menu
    await heroIndicators.first().click();
    await heroSection.getByRole('link', { name: 'View Our Menu' }).click();
    await expect(page).toHaveURL(/#menu$/);

    // Scroll through Featured, Menu, About, Gallery & Contact to verify IntersectionObserver reveals and navbar transition
    for (const selector of [
      '#featured',
      '#menu',
      '#about',
      '#features',
      '#gallery',
      '#contact',
      '#footer',
    ]) {
      await page.locator(selector).scrollIntoViewIfNeeded();
      await page.waitForTimeout(100);
    }

    // Verify Signature Dishes section composition, cards & Browse Complete Menu CTA
    const featuredSection = page.locator('#featured');
    await expect(featuredSection.getByText('Curated by Our Kitchen')).toBeVisible();
    await expect(featuredSection.locator('article')).toHaveCount(2);
    await expect(featuredSection.locator('article', { hasText: 'Paneer Tikka' })).toBeVisible();
    await expect(
      featuredSection.getByRole('link', { name: 'Browse Complete Menu →' })
    ).toHaveAttribute('href', '/#menu');

    const galleryFigures = await page.locator('#gallery figure').all();
    for (const fig of galleryFigures) {
      await fig.scrollIntoViewIfNeeded();
    }
    await page.waitForTimeout(150);

    const headerBgScrolled = await page
      .locator('header')
      .evaluate((el) => window.getComputedStyle(el).backgroundColor);
    expect(headerBgScrolled).not.toBe('rgba(0, 0, 0, 0)');

    const revealedGalleryCount = await page.locator('#gallery [data-revealed="true"]').count();
    expect(revealedGalleryCount).toBeGreaterThanOrEqual(6);

    const overflowAfterScroll = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(overflowAfterScroll).toBe(false);

    // Confirm lazy section background images from supplied assets decoded properly
    for (const sectionSelector of ['#menu', '#about', '#contact', '#footer']) {
      const bgImgLoaded = await page
        .locator(`${sectionSelector} > div[aria-hidden="true"] img`)
        .first()
        .evaluate((el) => el.complete && el.naturalWidth > 0);
      expect(bgImgLoaded).toBe(true);
    }

    // Confirm smooth 420ms editorial dish-image hover timing without vertical card displacement
    const firstDishCard = page.locator('#menu article').first();
    const firstDishImg = firstDishCard.locator('img.sc-dish-image').first();
    if (await firstDishImg.count()) {
      const hoverMetrics = await firstDishImg.evaluate((el) => {
        const style = window.getComputedStyle(el);
        return { transitionDuration: style.transitionDuration };
      });
      expect(hoverMetrics.transitionDuration).toContain('0.42s');
    }

    // Scroll back up to verify revealed state persists without resetting
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.locator('#gallery [data-revealed="true"]').first()).toBeAttached();

    // Demo GSTIN/FSSAI placeholders must remain hidden on the public website
    await expect(page.getByText(/29AABCS1429B1Z5/)).toHaveCount(0);
    await expect(page.getByText(/11223344005566/)).toHaveCount(0);

    // Every in-page anchor href (#section or /#section) must resolve to a real DOM target
    const brokenAnchors = await page.evaluate(() => {
      const links = [...document.querySelectorAll('a[href^="#"], a[href^="/#"]')];
      return links
        .map((a) => a.getAttribute('href'))
        .filter((href) => {
          const hash = href?.replace(/^\//, '');
          return hash && hash !== '#' && !document.querySelector(hash);
        });
    });
    expect(brokenAnchors).toEqual([]);

    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(hasHorizontalOverflow).toBe(false);

    // Ensure hero slide CTA entrance animation (and any manual slide transition) settles before full-page Axe audit
    await page.mouse.move(0, 0);
    await expect(heroSection.locator('.sc-hero-text-reveal').last()).toHaveCSS('opacity', '1');

    const axeResults = await new AxeBuilder({ page }).analyze();
    const seriousOrCritical = axeResults.violations.filter(
      (v) => v.impact === 'critical' || v.impact === 'serious'
    );
    expect(seriousOrCritical).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(
      consoleErrors.filter((t) => !t.includes('socket.io') && !t.includes('401 (Unauthorized)'))
    ).toEqual([]);
    await expect(page).toHaveTitle(/Spice Courtyard/);
  });

  test('HomePage honors prefers-reduced-motion by disabling Ken Burns and reveal delays', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');

    const heroSlides = page.getByTestId('hero-slideshow-image');
    await expect(heroSlides).toHaveCount(1);
    const heroStyles = await heroSlides.first().evaluate((el) => {
      const style = window.getComputedStyle(el);
      return {
        animationName: style.animationName,
        transitionDuration: style.transitionDuration,
      };
    });
    expect(heroStyles.animationName).toBe('none');
    expect(heroStyles.transitionDuration).toBe('0s');

    const galleryFirstOpacity = await page
      .locator('#gallery .sc-reveal')
      .first()
      .evaluate((el) => window.getComputedStyle(el).opacity);
    expect(galleryFirstOpacity).toBe('1');

    const ambientOrbAnim = await page
      .locator('[data-testid="ambient-backdrop"] .sc-ambient-orb-a')
      .evaluate((el) => window.getComputedStyle(el).animationName);
    expect(ambientOrbAnim).toBe('none');

    const badge2ReducedAnim = await page
      .getByTestId('heritage-badge-2')
      .evaluate((el) => window.getComputedStyle(el).animationName);
    expect(badge2ReducedAnim).toBe('none');
  });

  test('Signature Dishes handles empty and API-error retry states cleanly with zero axe violations', async ({
    page,
  }) => {
    let failFeatured = true;
    await page.route('**/api/menu/public/featured**', (route) => {
      if (failFeatured) {
        return route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ error: { message: 'Temporary service error.' } }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items: [] }),
      });
    });

    await page.route('**/api/menu/public/items**', (route) => {
      if (failFeatured) {
        return route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ error: { message: 'Temporary service error.' } }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items: [], pagination: { page: 1, totalPages: 1, total: 0 } }),
      });
    });

    await page.goto('/');
    const featuredSection = page.locator('#featured');
    await featuredSection.scrollIntoViewIfNeeded();
    await expect(
      featuredSection.getByText('Kitchen highlights are temporarily unavailable')
    ).toBeVisible();

    const errorAxe = await new AxeBuilder({ page }).include('#featured').analyze();
    expect(
      errorAxe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')
    ).toEqual([]);

    failFeatured = false;
    await featuredSection.getByRole('button', { name: 'Retry' }).click();
    await expect(
      featuredSection.getByText(
        'Featured dishes will appear here once active menu items are available.'
      )
    ).toBeVisible();
  });

  test('Guest QR check-in and ordering flow preserves cart, notes, order placement & passes axe', async ({
    page,
  }) => {
    const orders = [];

    await page.route('**/api/sessions/qr/*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          restaurantName: 'Spice Courtyard',
          tableNumber: 4,
          tableLabel: 'Courtyard',
          seats: 4,
          status: 'AVAILABLE',
        }),
      })
    );

    await page.route('**/api/sessions/open', (route) =>
      route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          sessionToken: 'guest-test-session-token',
          session: {
            id: 101,
            tableNumber: 4,
            guestName: 'Aarav',
            status: 'ACTIVE',
            waiterName: 'Karthik Gowda',
          },
        }),
      })
    );

    await page.route('**/api/sessions/current', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          session: {
            id: 101,
            tableNumber: 4,
            guestName: 'Aarav',
            status: 'ACTIVE',
            waiterName: 'Karthik Gowda',
          },
        }),
      })
    );

    await page.route('**/api/orders/guest/menu/items*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items: MOCK_ITEMS }),
      })
    );

    await page.route('**/api/orders/guest/menu', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          restaurant: { name: 'Spice Courtyard', gstRate: '5.00' },
          session: {
            id: 101,
            tableNumber: 4,
            guestName: 'Aarav',
            status: 'ACTIVE',
            waiterName: 'Karthik Gowda',
          },
          categories: [
            { id: 1, name: 'Starters' },
            { id: 2, name: 'Main Course' },
          ],
          featured: MOCK_ITEMS,
        }),
      })
    );

    await page.route('**/api/orders/guest', async (route) => {
      if (route.request().method() === 'POST') {
        const created = {
          id: 501,
          orderNumber: 'ORD-2026-0501',
          status: 'WAITING',
          statusLabel: 'Waiting',
          createdAt: new Date().toISOString(),
          canGuestCancel: true,
          items: [
            {
              id: 1,
              name: 'Paneer Tikka',
              quantity: 1,
              notes: 'Less spicy',
              lineTotal: '280.00',
            },
          ],
          totals: {
            subtotal: '280.00',
            gstRate: '5.00',
            cgst: '7.00',
            sgst: '7.00',
            grandTotal: '294.00',
          },
        };
        orders.push(created);
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({ order: created }),
        });
      }

      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          orders,
          summary:
            orders.length > 0
              ? {
                  activeOrderCount: orders.length,
                  subtotal: '280.00',
                  gstRate: '5.00',
                  cgst: '7.00',
                  sgst: '7.00',
                  grandTotal: '294.00',
                }
              : null,
        }),
      });
    });

    await page.route('**/api/bills/guest', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ bill: null, serviceChargeRate: '0.00' }),
      })
    );

    await page.goto('/t/demo-qr-token');
    await expect(page.getByText('Table 4')).toBeVisible();
    await expect(page.locator('.sc-fade-up').first()).toHaveCSS('opacity', '1');

    const checkInAxe = await new AxeBuilder({ page }).analyze();
    expect(
      checkInAxe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')
    ).toEqual([]);

    await page.getByLabel('Your Name').fill('Aarav');
    await page.getByLabel('Phone Number').fill('9876543210');
    await page.getByRole('button', { name: /Check In to Table/i }).click();

    await page.getByRole('link', { name: /Browse Menu & Order/i }).click();
    await expect(page).toHaveURL(/\/t\/demo-qr-token\/menu$/);
    await expect(page.getByText('Table 4')).toBeVisible();

    await page.getByRole('button', { name: 'Add to Cart' }).first().click();
    await page.getByRole('button', { name: /View Cart & Order/i }).click();
    await page.getByLabel('Cooking note for Paneer Tikka').fill('Less spicy');

    const orderingAxe = await new AxeBuilder({ page }).analyze();
    expect(
      orderingAxe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')
    ).toEqual([]);

    await page.getByRole('button', { name: 'Place Order' }).click();
    await expect(page.getByText('ORD-2026-0501', { exact: true })).toBeVisible();
    await expect(page).toHaveTitle(/Table 4 Menu — Spice Courtyard/);
  });

  test('login page renders split-screen slideshow cleanly across viewports and passes axe checks', async ({
    page,
  }) => {
    const viewports = [
      { name: 'desktop', width: 1280, height: 800, expectSplit: true },
      { name: 'tablet', width: 768, height: 1024, expectSplit: true },
      { name: 'mobile', width: 375, height: 812, expectSplit: false },
    ];

    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/login');

      await expect(page.getByRole('heading', { name: 'Spice Courtyard' })).toBeVisible();
      const loginLogoImg = page.locator('main h1 img');
      await expect(loginLogoImg).toHaveJSProperty('naturalWidth', 3584);
      const isCenteredLogo = await loginLogoImg.evaluate((el) => {
        const logoBox = el.getBoundingClientRect();
        const headingWrap = el.closest('div')?.getBoundingClientRect();
        if (!headingWrap) return false;
        const logoMid = logoBox.x + logoBox.width / 2;
        const wrapMid = headingWrap.x + headingWrap.width / 2;
        return Math.abs(logoMid - wrapMid) < 3;
      });
      expect(isCenteredLogo).toBe(true);
      await expect(page.getByLabel('Email or Phone Number')).toBeVisible();
      await expect(page.getByTestId('login-slideshow-image')).toHaveCount(7);

      const slideshowBox = await page
        .getByRole('region', { name: 'Spice Courtyard visual showcase' })
        .boundingBox();
      const mainBox = await page.locator('main').boundingBox();
      expect(slideshowBox).not.toBeNull();
      expect(mainBox).not.toBeNull();

      if (vp.expectSplit) {
        expect(slideshowBox.width).toBeGreaterThan(vp.width * 0.5);
        expect(mainBox.x).toBeGreaterThanOrEqual(slideshowBox.width - 2);
      } else {
        expect(mainBox.y).toBeGreaterThanOrEqual(slideshowBox.height - 2);
      }

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      expect(overflow).toBe(false);

      const axeResults = await new AxeBuilder({ page }).analyze();
      const seriousOrCritical = axeResults.violations.filter(
        (v) => v.impact === 'critical' || v.impact === 'serious'
      );
      expect(seriousOrCritical).toEqual([]);
    }

    // Verify 5s slide display duration, 1.5s crossfade, and non-blocking form controls
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/login');
    const firstSlide = page.getByTestId('login-slideshow-image').first();
    const secondSlide = page.getByTestId('login-slideshow-image').nth(1);
    await expect(firstSlide).toHaveAttribute('data-active', 'true');

    const crossfadeDuration = await firstSlide.evaluate(
      (el) => window.getComputedStyle(el).transitionDuration
    );
    expect(crossfadeDuration).toBe('1.5s');

    // Remains on initial slide before 5 seconds
    await page.waitForTimeout(2000);
    await expect(firstSlide).toHaveAttribute('data-active', 'true');

    // Advances to second slide after 5 seconds while keeping outgoing frame opaque underneath
    await page.waitForTimeout(3300);
    await expect(secondSlide).toHaveAttribute('data-active', 'true');
    await expect(firstSlide).toHaveAttribute('data-outgoing', 'true');
    const outgoingOpacity = await firstSlide.evaluate((el) => window.getComputedStyle(el).opacity);
    expect(outgoingOpacity).toBe('1');

    await page.getByLabel('Email or Phone Number').fill('chef@spicecourtyard.in');
    await page.getByLabel('Password', { exact: true }).fill('secret123');
    await page.getByRole('button', { name: 'Show password' }).click();
    await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'text');
  });

  test('Tasting Menu section supports filtering, sorting, clear/reset, error retry, responsive layout & axe', async ({
    page,
  }) => {
    const MENU_CATALOG = [
      ...MOCK_ITEMS,
      {
        id: 3,
        name: 'Murgh Dum Biryani',
        categoryId: 2,
        categoryName: 'Main Course',
        price: '420.00',
        isVeg: false,
        available: true,
        orderedCount: 30,
        description: 'Aged basmati layered over spiced chicken in a sealed handi.',
      },
      {
        id: 4,
        name: 'Tandoori Prawns',
        categoryId: 1,
        categoryName: 'Starters',
        price: '540.00',
        isVeg: false,
        available: false,
        orderedCount: 9,
        description: 'Ajwain-kissed jumbo prawns seared over glowing charcoal.',
      },
    ];

    let failMenuApi = false;
    await page.route('**/api/menu/public/items*', (route) => {
      if (failMenuApi) {
        return route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ error: { message: 'Menu service temporarily unreachable.' } }),
        });
      }
      const url = new URL(route.request().url());
      const search = (url.searchParams.get('search') || '').trim().toLowerCase();
      const categoryId = url.searchParams.get('categoryId');
      const isVeg = url.searchParams.get('isVeg');
      const available = url.searchParams.get('available');
      const sortBy = url.searchParams.get('sortBy') || 'name';
      const sortOrder = url.searchParams.get('sortOrder') || 'asc';

      let filtered = [...MENU_CATALOG];
      if (search) {
        filtered = filtered.filter((item) => item.name.toLowerCase().includes(search));
      }
      if (categoryId) {
        filtered = filtered.filter(
          (item) => String(item.categoryId || (item.id === 1 ? 1 : 2)) === categoryId
        );
      }
      if (isVeg === 'true') filtered = filtered.filter((item) => item.isVeg === true);
      if (isVeg === 'false') filtered = filtered.filter((item) => item.isVeg === false);
      if (available === 'true') filtered = filtered.filter((item) => item.available === true);

      filtered.sort((a, b) => {
        if (sortBy === 'price') {
          return sortOrder === 'asc'
            ? Number(a.price) - Number(b.price)
            : Number(b.price) - Number(a.price);
        }
        if (sortBy === 'popular') {
          return Number(b.orderedCount) - Number(a.orderedCount);
        }
        return a.name.localeCompare(b.name);
      });

      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: filtered,
          pagination: {
            page: 1,
            totalPages: 1,
            total: filtered.length,
            hasPreviousPage: false,
            hasNextPage: false,
          },
        }),
      });
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    const menuSection = page.locator('#menu');
    await menuSection.scrollIntoViewIfNeeded();

    await expect(menuSection.locator('article')).toHaveCount(4);

    // Search + conditional Clear button
    const searchInput = menuSection.getByLabel('Search dishes');
    await searchInput.fill('Biryani');
    await expect(menuSection.locator('article')).toHaveCount(1);
    await expect(menuSection.getByText('Murgh Dum Biryani')).toBeVisible();
    await menuSection.getByRole('button', { name: 'Clear search' }).click();
    await expect(searchInput).toHaveValue('');
    await expect(menuSection.locator('article')).toHaveCount(4);

    // Dietary segmented filter + Available-only switch + Sorting
    await menuSection.getByRole('button', { name: 'Non-Veg' }).click();
    await expect(menuSection.locator('article')).toHaveCount(2);
    await menuSection.getByRole('switch', { name: 'Available only' }).click();
    await expect(menuSection.locator('article')).toHaveCount(1);
    await expect(menuSection.getByText('Murgh Dum Biryani')).toBeVisible();

    await menuSection.getByRole('button', { name: 'All', exact: true }).click();
    await menuSection.getByRole('switch', { name: 'Available only' }).click();
    await menuSection.getByLabel('Sort menu items').selectOption('price-desc');
    await expect(menuSection.locator('article h3').first()).toHaveText('Tandoori Prawns');

    // Empty state + Reset Filters
    await searchInput.fill('Unicorn Curry');
    await expect(menuSection.getByText('No dishes match your filters')).toBeVisible();
    await menuSection.getByRole('button', { name: 'Reset Filters' }).click();
    await expect(searchInput).toHaveValue('');
    await expect(menuSection.locator('article')).toHaveCount(4);

    // API error state + Retry recovery
    failMenuApi = true;
    await menuSection.getByRole('button', { name: 'Veg', exact: true }).click();
    await expect(menuSection.getByRole('alert')).toHaveText(/Menu service temporarily unreachable/);
    failMenuApi = false;
    await menuSection.getByRole('button', { name: 'Retry' }).click();
    await expect(menuSection.locator('article')).toHaveCount(2);

    // Responsive & Axe WCAG audit across desktop, tablet & mobile
    for (const vp of [
      { width: 1280, height: 800 },
      { width: 768, height: 1024 },
      { width: 375, height: 812 },
    ]) {
      await page.setViewportSize(vp);
      await menuSection.scrollIntoViewIfNeeded();
      await page.waitForTimeout(100);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth
      );
      expect(overflow).toBe(false);

      const menuAxe = await new AxeBuilder({ page }).include('#menu').analyze();
      expect(
        menuAxe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')
      ).toEqual([]);
    }
  });

  test('Food photography and Contact Us reservation card render cleanly, validate, and pass axe across viewports', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');

    for (const selector of [
      '#featured',
      '#menu',
      '#about',
      '#features',
      '#gallery',
      '#contact',
      '#footer',
    ]) {
      const section = page.locator(selector);
      await section.scrollIntoViewIfNeeded();
      const imgs = await section.locator('img').all();
      for (const img of imgs) {
        if (await img.isVisible()) {
          await img.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
          await expect(img).toHaveJSProperty('complete', true, { timeout: 10000 });
          const naturalWidth = await img.evaluate((el) => el.naturalWidth);
          expect(naturalWidth).toBeGreaterThan(0);
        }
      }
    }

    // Verify large bright culinary banners & shared ambient animated background
    await expect(page.getByTestId('ambient-backdrop')).toBeAttached();
    const orbAnimationName = await page
      .locator('[data-testid="ambient-backdrop"] .sc-ambient-orb-a')
      .evaluate((el) => window.getComputedStyle(el).animationName);
    expect(orbAnimationName).not.toBe('none');

    for (const headingRegex of [/Saffron Dum Biryani/i, /Clay-Oven Signatures/i]) {
      const heading = page.getByRole('heading', { name: headingRegex });
      await heading.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await expect(heading).toBeVisible();
    }

    // Verify overlapping Heritage badges (badge-2 rotating centered in front, badge-1 & badge-3 stationary behind)
    const aboutSection = page.locator('#about');
    await aboutSection.scrollIntoViewIfNeeded();
    const badgeMetrics = await aboutSection.evaluate(() => {
      const b1 = document.querySelector('[data-testid="heritage-badge-1"]');
      const b2 = document.querySelector('[data-testid="heritage-badge-2"]');
      const b3 = document.querySelector('[data-testid="heritage-badge-3"]');
      return {
        b1Z: b1 ? Number(window.getComputedStyle(b1).zIndex) : 0,
        b3Z: b3 ? Number(window.getComputedStyle(b3).zIndex) : 0,
        b2WrapZ: b2?.parentElement ? Number(window.getComputedStyle(b2.parentElement).zIndex) : 0,
        b1Anim: b1 ? window.getComputedStyle(b1).animationName : '',
        b3Anim: b3 ? window.getComputedStyle(b3).animationName : '',
        b2Anim: b2 ? window.getComputedStyle(b2).animationName : '',
        b2Origin: b2 ? window.getComputedStyle(b2).transformOrigin : '',
      };
    });
    expect(badgeMetrics.b2WrapZ).toBeGreaterThan(badgeMetrics.b1Z);
    expect(badgeMetrics.b2WrapZ).toBeGreaterThan(badgeMetrics.b3Z);
    expect(badgeMetrics.b1Anim).toBe('none');
    expect(badgeMetrics.b3Anim).toBe('none');
    expect(badgeMetrics.b2Anim).not.toBe('none');

    // Verify 3 distinct Features icons load cleanly with zero axe violations
    const featuresSection = page.locator('#features');
    await featuresSection.scrollIntoViewIfNeeded();
    const featureImgs = await featuresSection.getByRole('img').all();
    expect(featureImgs).toHaveLength(3);
    const featureSrcs = new Set();
    for (const fImg of featureImgs) {
      featureSrcs.add(await fImg.getAttribute('src'));
    }
    expect(featureSrcs.size).toBe(3);

    const contactSection = page.locator('#contact');
    await expect(contactSection.getByRole('heading', { name: 'Online Reservation' })).toBeVisible();
    await expect(contactSection.getByRole('heading', { name: 'Contact Us' })).toBeVisible();
    await expect(
      contactSection.getByRole('link', { name: /View on Google Maps/i })
    ).toHaveAttribute('href', /google\.com\/maps/);

    // Reservation validation and confirmation summary
    await contactSection.getByRole('button', { name: 'Book A Table' }).click();
    await expect(contactSection.getByRole('alert')).toHaveText(/Please enter your name/);

    await contactSection.getByLabel('Your Name').fill('Meera Nair');
    await contactSection.getByLabel('Phone Number').fill('9876501234');
    await contactSection.getByLabel('Party Size').selectOption('3 Persons');
    await contactSection.getByLabel('Reservation Date').fill('2026-12-31');
    await contactSection.getByLabel('Preferred Time').selectOption('08:00 pm');
    await contactSection.getByLabel(/Message/).fill('Outdoor seating preferred');
    await contactSection.getByRole('button', { name: 'Book A Table' }).click();

    await expect(contactSection.getByRole('status')).toHaveText(/Thank you, Meera Nair/);
    await expect(
      contactSection.getByRole('link', { name: 'Send Request via Email' })
    ).toHaveAttribute('href', /mailto:hello@spicecourtyard\.in/);
    await contactSection.getByRole('button', { name: 'Edit Inquiry' }).click();
    await expect(contactSection.getByLabel('Your Name')).toHaveValue('Meera Nair');

    for (const vp of [
      { width: 1280, height: 800 },
      { width: 768, height: 1024 },
      { width: 375, height: 812 },
    ]) {
      await page.setViewportSize(vp);
      await contactSection.scrollIntoViewIfNeeded();
      await page.waitForTimeout(100);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth
      );
      expect(overflow).toBe(false);

      const contactAxe = await new AxeBuilder({ page }).include('#contact').analyze();
      expect(
        contactAxe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')
      ).toEqual([]);

      const footerAxe = await new AxeBuilder({ page }).include('#footer').analyze();
      expect(
        footerAxe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')
      ).toEqual([]);
    }
  });
});
