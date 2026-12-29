---
name: restaurant-accessibility
description: >-
  Use when auditing or implementing WCAG 2.1 AA accessibility, keyboard
  navigation, modal focus trapping, form labeling, live regions, or color
  contrast in `client/src/`.
---

# Spice Courtyard Accessibility (WCAG 2.1 AA)

Use this skill for all UI components, forms, modals, charts, and live alerts
across guest and staff experiences.

## Known Accessibility Gaps to Fix During Refactoring

1. **Unlabeled Form Controls**: Several forms in `OwnerDashboardPage.jsx`,
   `MenuManagementPage.jsx`, `TablesManagementPage.jsx`, `BillingPage.jsx`,
   `ReceptionistDashboardPage.jsx`, and `GuestOrderingPage.jsx` render `<label>`
   elements without `htmlFor` + matching `id` (or `aria-label` on filter
   selects/dates). Always associate every `<label htmlFor="...">` with its input.
2. **Custom Modals Lack Dialog Semantics & Focus Trap**: Modals currently use
   plain `<div className="fixed inset-0 z-50 ...">`. Replace with a shared
   `<Modal>` component (or native `<dialog>`) implementing:
   - `role="dialog"` and `aria-modal="true"`
   - `aria-labelledby` pointing to the modal heading
   - `Escape` key dismissal (when not busy)
   - Focus move on open and focus restoration on close
   - `Tab` / `Shift+Tab` focus containment
3. **Interactive Star Ratings & Dietary Filters**: Ensure star rating buttons in
   `GuestOrderingPage.jsx` have descriptive `aria-label="Rate 4 stars"` and
   `aria-pressed`, and toggle buttons communicate `aria-pressed` state.
4. **Live Regions for Real-Time Alerts**:
   - Use `role="alert"` (`aria-live="assertive"`) for critical errors and urgent
     staff alerts (new pending approval, waiter call, bill request).
   - Use `role="status"` (`aria-live="polite"`) for non-blocking success notices
     and live Socket connection indicators.
5. **Color Contrast & Non-Color Indicators**:
   - Never rely solely on color for status or dietary type: pair `VegBadge`
     circles/borders with `aria-label` and optional text; pair order/table status
     colors with explicit text labels (`PENDING_APPROVAL`, `READY`, `PAID`).
   - Verify `>= 4.5:1` contrast for normal text (watch light `stone-400` text on
     `stone-50`/`white`, and `amber-700` / `emerald-700` text contrast).
6. **Navigation & Landmarks**:
   - Include a skip-to-content link (`<a href="#main-content" className="sr-only focus:not-sr-only ...">`),
     proper `<header>`, `<nav aria-label="...">`, `<main>`, and `<footer>`
     landmarks, and visible `focus-visible:ring-2` styles on every interactive element.
