---
name: restaurant-ui-design
description: >-
  Use when designing, refactoring, or building UI screens, layouts, navigation,
  cards, tables, modals, forms, or dashboard widgets for Spice Courtyard
  across Guest, Owner, Receptionist, Chef, and Waiter interfaces.
---

# Spice Courtyard UI & Design System

Use this skill to keep every public, guest QR, and staff portal screen visually
cohesive, calm under service pressure, and consistent across all user roles.

## Brand & Visual Direction

- **Domain**: Warm modern Indian hospitality (*Spice Courtyard*).
- **Styling engine**: Tailwind CSS v4 (`@import "tailwindcss";` in
  `client/src/index.css`), migrating ad-hoc colors into CSS `@theme` tokens.
- **Locale defaults**: Currency in `INR` (`en-IN` via `formatInr` / `₹`),
  timestamps formatted in `Asia/Kolkata` (IST), and FSSAI Veg/Non-Veg marks via
  `VegBadge`.
- **Palette anchors**: Warm stone neutrals (`stone-50` canvas, `white` cards,
  `stone-200` borders, `stone-900` ink), Saffron/Amber primary (`amber-700`
  actions, `amber-800` hover), plus semantic status colors (emerald for
  available/paid/ready, orange for preparing, sky for waiting/info, red for
  alerts/cancelled/destructive, purple/blue/orange/emerald for role badges).

## Role & Surface Consistency

| Surface | Shell & Navigation | Density & Priority |
|---|---|---|
| Public (`HomePage`, `LoginPage`) | Sticky top header, editorial hero & menu grid | Spacious cards, clear primary CTA |
| Guest QR (`/t/:qrToken`, `/t/:qrToken/menu`) | Sticky header + bottom tab bar / sticky cart bar | Mobile-first, ≥44px touch targets, instant order/bill status |
| Staff Portal (`OWNER`, `RECEPTIONIST`) | Collapsible left sidebar (desktop) + drawer/top bar (mobile) | Multi-tab analytics, tables, attendance, billing, audit |
| Operations (`CHEF` KDS, `WAITER` Station) | High-contrast operational board with live Socket status & chimes | Elapsed timers, large tap targets, zero clutter |

## Mandatory UI Rules

1. **Reuse shared primitives**: Always extract and reuse `Button`, `Card`,
   `Modal`, `Badge`, `DataTable`, `EmptyState`, `Skeleton`, and `Toast` rather
   than repeating raw Tailwind modal/table/badge markup per page.
2. **Never use `window.confirm` or `window.alert`**: Android Chrome and mobile
   browsers suppress native dialogs unpredictably; always use an accessible
   in-app confirmation modal.
3. **Standardize state feedback**: Every async view must render explicit
   loading skeletons, actionable empty states, inline error banners, and
   non-blocking toast notifications.
4. **Consult the full token & component specification** before creating new
   components or refactoring existing pages:
   [design-system.md](./references/design-system.md).
