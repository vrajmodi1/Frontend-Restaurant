---
name: restaurant-responsive-design
description: >-
  Use when designing or fixing mobile, tablet, and desktop layouts, responsive
  tables, sidebars, bottom bars, or touch interactions in `client/src/`.
---

# Spice Courtyard Responsive Design Standards

Use this skill to ensure every interface works smoothly across mobile guest
phones, waiter tablets, kitchen KDS displays, and desktop reception/owner monitors.

## Target Devices & Breakpoints

Use Tailwind v4 mobile-first breakpoints (`sm: 640px`, `md: 768px`, `lg: 1024px`,
`xl: 1280px`):

- **360px–480px (Guest phones & Waiter handhelds)**: Single-column cards,
  sticky bottom navigation/cart bar, full-width or bottom-sheet modals, no
  horizontal page overflow.
- **768px–1023px (Tablets / POS / Kitchen KDS)**: 2-column grids, collapsible
  sidebar drawer, 2- or 3-column KDS board with sticky column headers.
- **1024px+ (Reception & Owner Desktop)**: Persistent left sidebar (`240px`),
  multi-card KPI rows (`grid-cols-4`), side-by-side analytics charts, and wide
  data tables.

## Layout & Component Rules

1. **Staff Shell (`StaffLayout`)**:
   - Replace the wrapping multi-link top header with a persistent collapsible
     left sidebar on `lg+` and a slide-over drawer + compact top bar on `<lg`.
   - Keep the global pending-approval alert strip pinned cleanly without causing
     layout shift (`CLS`).
2. **Responsive Data Tables**:
   - Wrap desktop tables in `overflow-x-auto` with sticky headers where tall.
   - For high-frequency operational views (tables, orders, bills, attendance) on
     mobile (`<md`), provide a stacked card layout or condensed key-value view
     instead of forcing wide horizontal scrolling.
3. **Touch & Mobile Ergonomics**:
   - Minimum `44x44px` (`min-h-11 min-w-11`) hit area for waiter/guest/KDS
     buttons, quantity steppers, and star-rating controls.
   - Respect safe-area insets (`pb-[env(safe-area-inset-bottom)]`) on fixed
     bottom guest cart bars and mobile action bars.
   - Avoid `hover`-only affordances: every action (edit, approve, reject,
     serve) must be visibly reachable on touch screens.
4. **Modals & Drawers**:
   - Use bottom-sheet presentation (`items-end sm:items-center`, `rounded-t-3xl sm:rounded-2xl`)
     on mobile and `max-h-[90dvh] overflow-y-auto` so tall forms never clip
     when the mobile virtual keyboard opens.
5. **Responsive Charts (`recharts`)**:
   - Always render inside `<ResponsiveContainer width="100%" height={...}>` with
     explicit pixel height on the wrapper container and concise tick labels on
     narrow viewports.
