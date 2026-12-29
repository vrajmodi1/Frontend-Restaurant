---
name: restaurant-react-standards
description: >-
  Use when writing, reviewing, or refactoring React 19 components, hooks,
  page decomposition, Socket.IO effects, or routing in `client/src/`.
---

# Spice Courtyard React & Architecture Standards

Use this skill whenever modifying or decomposing frontend code in `client/src/`.
Also pair with the installed `react-best-practices` skill for performance rules.

## Stack Facts (Verified)

- **React**: `19.1.0` (`StrictMode`, JSX without TypeScript currently).
- **Routing**: `react-router-dom` `7.6.0` with `React.lazy` + `Suspense` in
  `client/src/App.jsx` and role gating via `ProtectedRoute.jsx`.
- **Bundler**: Vite `6.3.5` + `@vitejs/plugin-react` `4.4.1`.
- **Charts**: `recharts` `2.15.3` (keep lazy-loaded inside Owner/Receptionist
  routes; never import in `HomePage`, `LoginPage`, or guest routes).
- **Real-time**: `socket.io-client` `4.8.4` via `createStaffSocket()` /
  `createGuestSocket()` in `client/src/utils/socket.js`.

## Component & File Architecture

1. **Decompose oversized page monoliths**: Pages exceeding ~300 lines (such as
   `ReceptionistDashboardPage.jsx`, `GuestOrderingPage.jsx`,
   `TablesManagementPage.jsx`, `MenuManagementPage.jsx`, and
   `OwnerDashboardPage.jsx`) should be split into feature folders under
   `client/src/features/<domain>/`:
   - `components/` (presentational UI & modals)
   - `hooks/` (data fetching, Socket.IO sync, timers)
   - `utils/` (pure formatters and derived calculations)
2. **Eliminate duplicated helpers**: Import `formatInr` from a shared
   `client/src/utils/formatters.js` (currently duplicated in `DishCard.jsx` and
   `OwnerDashboardPage.jsx`) and IST date/time formatters rather than defining
   local copies in each page.
3. **Single source of truth for status styles**: Centralize
   `ORDER_STATUS_STYLES`, `TABLE_STATUS_STYLES`, and `BILL_STATUS_STYLES`
   mappings instead of duplicating them across `ReceptionistDashboardPage`,
   `WaiterDashboardPage`, `TablesManagementPage`, `BillingPage`, and
   `GuestOrderingPage`.

## Hooks, Effects & Real-Time Sync

1. **Never call `io(...)` directly in components**: Always use
   `createStaffSocket()` or `createGuestSocket()` from
   `client/src/utils/socket.js` so JWT refresh and reconnect caps remain intact.
2. **Clean up every listener and timer**: Every `useEffect` creating a socket,
   `setInterval`, or `setTimeout` must return a cleanup function (`socket.disconnect()`,
   `clearInterval`, `clearTimeout`), and avoid stale closures by stabilizing
   callbacks with `useCallback` or refs.
3. **Re-sync on socket `connect`**: Always reload authoritative server state on
   the `connect` event so reconnects recover missed broadcasts.
4. **Abort stale async fetches**: For debounced search/filter effects (like
   `HomePage`, `MenuManagementPage`, `GuestOrderingPage`), guard against out-of-order
   responses using `AbortController` or an active-mount flag.
5. **Preserve error boundaries & chunk reload recovery**: Keep route-level lazy
   loading wrapped in `ErrorBoundary.jsx`.
