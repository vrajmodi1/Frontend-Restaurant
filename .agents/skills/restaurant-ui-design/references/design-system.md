# Spice Courtyard Design System Specification

A unified, hospitality-grade design system for **Spice Courtyard** built on
Tailwind CSS v4 (`@theme` tokens in `client/src/index.css`) and consistent across
Public, Guest QR, Owner, Receptionist, Chef (KDS), and Waiter interfaces.

---

## 1. Design Tokens (`@theme` in Tailwind v4)

### Color Palette

| Token Group | Role | Tailwind Mapping / Value | Usage |
|---|---|---|---|
| **Surface** | Canvas | `stone-50` (`#fafaf9`) | App background |
| | Elevated Card | `#ffffff` | Cards, panels, modals, tables |
| | Subtle Inset | `stone-100` (`#f5f5f4`) | Summary tiles, table headers, nested panels |
| **Text / Ink** | Primary | `stone-900` (`#1c1917`) | Headings, primary values |
| | Secondary | `stone-600` (`#57534e`) | Descriptions, helper text |
| | Muted | `stone-500` (`#78716c`) | Metadata, timestamps (avoid `stone-400` on white for body text) |
| **Borders** | Default / Subtle | `stone-200` / `stone-300` | Card borders, input borders |
| **Brand Primary** | Saffron / Amber | `amber-700` (`#b45309`), hover `amber-800`, tint `amber-50` | Primary CTAs, active nav, brand badge |
| **Semantic** | Success / Available / Paid / Ready | `emerald-700`, tint `emerald-50`, border `emerald-200` | Paid bills, ready dishes, available tables, veg mark |
| | Warning / Pending / Occupied | `amber-800`, tint `amber-50`/`100`, border `amber-300` | Pending approval, occupied tables, 2FA prompt |
| | Info / Waiting | `sky-800`, tint `sky-50`/`100`, border `sky-300` | Kitchen waiting queue, operational info |
| | Preparing / Active Heat | `orange-800`, tint `orange-50`/`100`, border `orange-300` | Kitchen preparing state |
| | Danger / Cancelled / Sold Out | `red-700`, tint `red-50`, border `red-200` | Errors, cancellations, destructive actions, non-veg mark |
| **Role Badges** | `OWNER` | `purple-100` / `purple-800` / `purple-200` | Owner console & header badge |
| | `RECEPTIONIST` | `blue-100` / `blue-800` / `blue-200` | Receptionist workspace |
| | `CHEF` | `orange-100` / `orange-800` / `orange-200` | Kitchen Display System |
| | `WAITER` | `emerald-100` / `emerald-800` / `emerald-200` | Waiter station |

### Typography

- **UI Sans**: System/Inter stack (`'Inter', ui-sans-serif, system-ui, sans-serif`) for crisp dashboard legibility.
- **Display Serif** (Public hero & dish initials): `'Playfair Display', Georgia, serif` (optional subset) for hospitality warmth.
- **Tabular & Monospace**: `font-mono tabular-nums` for INR totals, GST breakdowns, order/bill numbers (`ORD-...`, `INV-...`), elapsed KDS timers, and 2FA OTP codes.
- **Scale**:
  - Page Title (`h1`): `text-2xl font-bold tracking-tight text-stone-900`
  - Section Title (`h2`): `text-lg font-semibold text-stone-900`
  - Card / Modal Title (`h3`): `text-base font-semibold text-stone-900`
  - Body: `text-sm leading-relaxed`
  - Micro / Table Headers / Badges: `text-xs font-semibold` (avoid `< 11px` for readable labels)

### Spacing, Radius & Elevation

- **Spacing rhythm**: `4px` base grid (`gap-3` / `12px` compact controls, `gap-4` / `16px` grid cards, `p-5` or `p-6` card padding, `space-y-6` page sections).
- **Border Radius**:
  - Inputs & Buttons: `rounded-xl` (`12px`)
  - Compact icon/table buttons & badges: `rounded-lg` (`8px`) / `rounded-full`
  - Cards & Modals: `rounded-2xl` (`16px`)
  - Mobile Bottom Sheets: `rounded-t-3xl` (`24px`)
- **Shadows**:
  - Cards: `shadow-sm` + `border border-stone-200`
  - Hoverable cards: `hover:shadow-md transition-shadow`
  - Sticky bars / Drawers: `shadow-lg`
  - Modals: `shadow-xl` with `bg-black/45 backdrop-blur-[1px]`

---

## 2. Core Component Library Blueprint (`client/src/components/ui/`)

1. **`Button`**: Variants (`primary`, `secondary`, `outline`, `ghost`, `danger`, `success`), sizes (`sm`, `md`, `lg`, `icon`), built-in `loading` spinner + `disabled:opacity-60`, `min-h-10` (or `min-h-11` on touch/guest screens).
2. **`Card` (`CardHeader`, `CardBody`, `CardFooter`)**: Unified `rounded-2xl border border-stone-200 bg-white shadow-sm`.
3. **`Badge` & `StatusBadge`**: Standardized pill with dot/icon + label so status is never color-only.
4. **`FormField` / `Input` / `Select` / `Textarea`**: Auto-wired `id` + `<label htmlFor>` + `aria-invalid` + `aria-describedby` error/hint slot.
5. **`DataTable`**: Sticky header, `tabular-nums` numeric alignment, horizontal scroll wrapper on tablet, and optional mobile card-row renderer (`renderMobileRow`).
6. **`Modal` & `ConfirmDialog`**: Accessible `<dialog>` or portal with focus trap, `Escape` close, `aria-labelledby`, and consistent header/body/footer layout (eliminates `window.confirm`).
7. **`Navigation` & `Sidebar` (`StaffLayout`)**:
   - **Desktop (`lg+`)**: Fixed/collapsible `240px` left sidebar grouped by *Operations*, *Management*, and *Account* + compact top context bar (live Socket indicator, pending approvals pill, user role badge, sign out).
   - **Mobile (`<lg`)**: Top header with drawer toggle + slide-over navigation drawer.
   - **Guest QR**: Sticky top session bar + bottom navigation tabs (`Menu`, `Orders`, `Bill`) + sticky cart summary bar.
8. **`Dashboard` Primitives**:
   - `StatCard` (label, `tabular-nums` value, `DeltaBadge`, subtle icon)
   - `ChartCard` (title, period badge, `ResponsiveContainer` wrapper, empty/loading guard)
   - `LiveStatusPill` (Connected / Reconnecting indicator for Socket.IO screens)
9. **`Feedback States`**:
   - `Skeleton` (`SkeletonCard`, `SkeletonTable`, `SkeletonKpiGrid`) matching final geometry to prevent CLS
   - `EmptyState` (icon, concise title, explanation, optional reset/action CTA)
   - `ErrorBanner` (`role="alert"`, message, optional retry action)
   - `ToastContainer` (`aria-live="polite"` / `assertive`, auto-dismissible with manual close, replacing scattered `notice` banners)
