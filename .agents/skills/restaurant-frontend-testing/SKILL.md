---
name: restaurant-frontend-testing
description: >-
  Use when setting up or running frontend linting, formatting, component tests,
  Playwright browser E2E tests, responsive checks, accessibility audits, or
  production build verification in `client/`.
---

# Spice Courtyard Frontend Testing & Quality Workflow

Use this skill to verify frontend changes systematically without polluting
production Supabase data or leaking secrets.

## Safety Rules for Testing

1. **Never point automated E2E or mutating tests at production Supabase or live
   production APIs.** Mock REST/Socket responses in component/E2E tests (e.g.,
   MSW or Playwright `page.route`), or run against an isolated local/ephemeral
   test backend.
2. **Verify `client/node_modules` exists before running scripts**: If missing,
   install dependencies cleanly (`npm ci` in `client/`).

## Quality Verification Pipeline

Run checks in this order before considering any frontend change complete:

1. **Static Analysis & Formatting**:
   - ESLint (React, React Hooks, `jsx-a11y`, unused imports)
   - Prettier formatting check
   - Optional JSDoc/TypeScript check (`tsc --noEmit` if `jsconfig.json` enabled)
2. **Component & Hook Unit Tests (Vitest + React Testing Library)**:
   - Test `apiFetch` refresh/CSRF retry, `AuthContext` login/2FA flows,
     `VegBadge`, `DishCard`, cart paise estimator, and role-gated `ProtectedRoute`.
3. **Browser & Responsive E2E Tests (Playwright)**:
   - Test mocked/isolated flows across `375x812` (mobile guest), `768x1024`
     (tablet KDS/waiter), and `1280x800` (desktop owner/receptionist).
4. **Accessibility & Performance Checks**:
   - Run `@axe-core/playwright` (or Chrome DevTools / Lighthouse) on `/`,
     `/login`, `/t/:qrToken/menu`, and `/staff/*` routes.
   - Verify no large chart chunks (`recharts`) load on `/` or `/t/:qrToken/menu`.
5. **Production Build & Secret Scan**:
   - Run `npm run build` in `client/`.
   - Confirm zero secret patterns (`POSTGRES_DATABASE_URL`, `JWT_ACCESS_SECRET`,
     etc.) appear in `client/dist/`, matching `.github/workflows/ci.yml`.

See [quality-workflow.md](./references/quality-workflow.md) for recommended tool
configs and npm scripts ready to adopt upon approval.
