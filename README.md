# Spice Courtyard — Restaurant Management System

A QR-based restaurant ordering and management web application built for an Indian standalone restaurant (**Spice Courtyard**, Bengaluru).

> **Database Decision:** This project uses **MySQL 8.0.46** with **Prisma ORM 6.x (`provider = "mysql"`)**. PostgreSQL is **not** used anywhere in this repository.
>
> **Setup, Security, Backup & Deployment Guide:** See [SETUP_GUIDE.md](./SETUP_GUIDE.md) for full local setup, production deployment, secret generation, hosting comparison, and backup/restore instructions.

---

## Project Structure

```text
RestaurantManagementSystem/
  client/                    # React + Vite + Tailwind CSS + React Router + Recharts
  server/
    prisma/
      schema.prisma          # 13 models, MySQL provider, enums, Decimal money columns
      migrations/            # Versioned SQL migrations
      seed.js                # Idempotent seed script (Argon2 + 12 months sample sales)
    src/
      config/                # Environment validation & Prisma DB client
      controllers/           # Route controllers (health check in Phase 1)
      middleware/            # Centralized error handler & 404 handler
      routes/                # Express routes under /api
      services/              # Domain services (expanded in Phases 2–9)
      utils/                 # AppError & server-side GST/bill calculator
      app.js                 # Express app configuration
      server.js              # HTTP + Socket.IO server entry point
    .env.example             # Safe environment template
    .env                     # Local secrets (gitignored — never commit)
  .gitignore
  README.md
```

---

## Prerequisites

- Node.js `v20+` (verified on `v24.20.0`)
- npm `v10+` (verified on `11.19.0`)
- Git (verified on `2.55.0.windows.5`)
- MySQL Server `8.0.46` (running on `localhost:3306`)
- MySQL Workbench `8.0` (for database inspection and initial setup)

---

## Step 1: MySQL Workbench Database & Dedicated User Setup

Open **MySQL Workbench**, connect as your administrative user (e.g., `root`), and execute the SQL below. Replace `'270806'` with a strong password of your choice.

```sql
-- 1. Create the main application database (UTF-8 full Unicode support)
CREATE DATABASE IF NOT EXISTS restaurant_management_system
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

-- 2. Create the shadow database used by `prisma migrate dev`
--    (Allows a least-privilege user to run migrations without global CREATE DATABASE rights)
CREATE DATABASE IF NOT EXISTS restaurant_management_system_shadow
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

-- 3. Create a dedicated least-privilege application user
CREATE USER IF NOT EXISTS 'rms_app'@'localhost'
  IDENTIFIED BY '270806';

-- 4. Grant required schema & data privileges ONLY on the two project databases
GRANT SELECT, INSERT, UPDATE, DELETE,
      CREATE, ALTER, DROP, INDEX, REFERENCES,
      CREATE VIEW, SHOW VIEW, CREATE TEMPORARY TABLES
ON restaurant_management_system.* TO 'rms_app'@'localhost';

GRANT SELECT, INSERT, UPDATE, DELETE,
      CREATE, ALTER, DROP, INDEX, REFERENCES,
      CREATE VIEW, SHOW VIEW, CREATE TEMPORARY TABLES
ON restaurant_management_system_shadow.* TO 'rms_app'@'localhost';

FLUSH PRIVILEGES;
```

---

## Step 2: Configure Local Environment

Edit `server/.env` locally (do **not** share or commit this file) and replace `REPLACE_WITH_YOUR_PASSWORD` with the exact password you chose for `rms_app`:

```env
DATABASE_URL="mysql://rms_app:270806@localhost:3306/restaurant_management_system"
SHADOW_DATABASE_URL="mysql://rms_app:270806@localhost:3306/restaurant_management_system_shadow"
```

> If your password contains special URL characters (such as `@`, `#`, `:`, `/`, `?`, `%`), URL-encode them (e.g., `@` → `%40`).

---

## Step 3: Prisma Migrate & Seed

From `RestaurantManagementSystem/server`:

```powershell
npm run prisma:validate
npm run prisma:generate
npm run prisma:migrate
npm run prisma:seed
```

To verify seed idempotency, run `npm run prisma:seed` a second time — row counts remain identical.

---

## Step 4: Run Frontend & Backend

### Backend (`http://localhost:5000`)
```powershell
cd server
npm run dev
```
Health check endpoint: `GET http://localhost:5000/api/health`

### Frontend (`http://localhost:5173`)
```powershell
cd client
npm run dev
```

---

## Development-Only Seed Accounts

> **WARNING:** These credentials are strictly for **local development and testing**. Never use them in production. All passwords are stored as **Argon2id** hashes.

| Role | Name | Email | Phone | Password (Dev Only) |
| :--- | :--- | :--- | :--- | :--- |
| `OWNER` | Rajeshwar Rao | `owner@spicecourtyard.in` | `9845001001` | `Owner@Spice2026!` |
| `RECEPTIONIST` | Priya Nair | `reception@spicecourtyard.in` | `9845001002` | `Reception@Spice2026!` |
| `CHEF` | Vikramaditya Menon | `chef@spicecourtyard.in` | `9845001003` | `Chef@Spice2026!` |
| `WAITER` | Karthik Gowda | `waiter@spicecourtyard.in` | `9845001004` | `Waiter@Spice2026!` |

---

## Billing, Currency & Tax Defaults

- **Currency:** INR (`₹`)
- **Timezone:** `Asia/Kolkata`
- **Default GST:** `5.00%` (`2.50%` CGST + `2.50%` SGST) — editable in `settings`
- **Default Service Charge:** `0.00%` (off by default; GST applies if accepted and charged)
- **Payment Method (v1):** `CASH` (`UPI` and `CARD` supported in enum for future versions)
- **Revenue Rule:** Only `PAID` bills count toward revenue. Bills are never deleted.

---

## MySQL One-Open-Session-Per-Table Constraint Note

Migration `20261225184428_add_one_open_session_per_table` adds a MySQL 8.0 **VIRTUAL generated column** (`active_table_id`) with a `UNIQUE` index on `table_sessions`:

- Active sessions (`OPEN` / `BILL_REQUESTED`) compute `active_table_id = table_id` → duplicate active sessions for the same table are rejected by InnoDB (`ER_DUP_ENTRY` / Prisma `P2002`).
- Closed sessions compute `active_table_id = NULL` → unlimited historical closed sessions are allowed per table.
- Because Prisma 6.x cannot natively express MySQL generated columns inside `schema.prisma`, `prisma migrate diff` will suggest dropping `active_table_id`. When creating future migrations, always run `npx prisma migrate dev --create-only`, remove any `DROP COLUMN active_table_id` / `DROP INDEX table_sessions_active_table_id_key` lines from the generated SQL before applying, and keep transactional locking in Phase 4 session creation as defense in depth.

---

## Phase 2 Authentication & Security Architecture

### How Login & Sessions Work
- **Identifiers:** Staff log in with **email or phone number** + password (verified via **Argon2id**). Unknown identifiers perform a dummy Argon2id verification and return the same generic message to prevent user enumeration.
- **Short-Lived JWT Access Tokens:** Signed with `HS256` (strict algorithm allowlist, issuer, audience, expiry, `purpose: 'access'`), kept **in memory only** on the frontend (never `localStorage`).
- **Rotating Refresh Tokens:** Opaque CSPRNG tokens stored in **HTTP-only, `SameSite=Strict`, `Path=/api/auth` cookies**. Only **SHA-256 hashes** are stored in MySQL `refresh_tokens`.
- **Reuse Detection:** Replaying an already-rotated refresh token immediately revokes the **entire token family** and logs `REFRESH_TOKEN_REUSE_DETECTED` in `audit_logs`.
- **Logout & Idle Timeout:** Logout revokes the token family so both the refresh cookie **and** existing access tokens are immediately invalidated server-side. Sessions idle past `IDLE_TIMEOUT_MINUTES` (default `30m`) are automatically revoked.
- **Account Lockout & Rate Limiting:** Failed attempts increment `users.failed_login_attempts`; accounts lock for `LOCKOUT_DURATION_MINUTES` (default `15m`) after `MAX_FAILED_LOGIN_ATTEMPTS` (default `5`). Auth routes are rate-limited (`429`).
- **CSRF Protection:** Double-submit cookie (`csrf_token` cookie === `X-CSRF-Token` header, timing-safe comparison) plus `Origin` validation on `/api/auth/refresh` and `/api/auth/logout`.
- **Two-Factor Authentication (TOTP):** Available & recommended for `OWNER` and `RECEPTIONIST` (not required for `CHEF` or `WAITER` in v1). Secrets are encrypted at rest with **AES-256-GCM** using `TWO_FACTOR_ENCRYPTION_KEY`. Enabling 2FA generates **8 single-use recovery codes** stored as **Argon2id** hashes and displayed once.

### Authentication Endpoints (`/api/auth`)

| Method & Path | Auth / Protection | Purpose |
| :--- | :--- | :--- |
| `GET /api/auth/csrf` | Public | Issues CSRF double-submit cookie & token |
| `POST /api/auth/login` | Rate-limited | Email/phone + password login (returns `requires2FA` challenge if enabled) |
| `POST /api/auth/2fa/verify-login` | Rate-limited | Completes 2FA login via 6-digit TOTP or single-use recovery code |
| `POST /api/auth/refresh` | Cookie + CSRF | Rotates refresh token & issues fresh access JWT |
| `POST /api/auth/logout` | Cookie + CSRF | Revokes session family & clears cookies |
| `GET /api/auth/me` | Bearer JWT | Returns safe authenticated staff profile |
| `POST /api/auth/2fa/setup` | `OWNER`, `RECEPTIONIST` | Generates encrypted TOTP secret & QR code |
| `POST /api/auth/2fa/enable` | `OWNER`, `RECEPTIONIST` | Verifies TOTP code, enables 2FA, returns 8 recovery codes once |
| `POST /api/auth/2fa/disable` | `OWNER`, `RECEPTIONIST` | Disables 2FA (requires password + valid TOTP code) |
| `GET /api/auth/rbac/owner` | `OWNER` | RBAC verification scope |
| `GET /api/auth/rbac/operations` | `OWNER`, `RECEPTIONIST` | RBAC verification scope |
| `GET /api/auth/rbac/kitchen` | `OWNER`, `CHEF` | RBAC verification scope |
| `GET /api/auth/rbac/waiter` | `OWNER`, `WAITER` | RBAC verification scope |
| `GET /api/auth/rbac/waiter/:waiterId` | `OWNER` or matching `waiterId` | Server-side horizontal ownership check |

### Role Permissions Matrix

| Role | Access Scope | 2FA (v1) |
| :--- | :--- | :--- |
| `OWNER` | Full system access (staff, settings, audit, reports, operations, kitchen, waiter) | Supported & recommended |
| `RECEPTIONIST` | Operational restaurant management (no owner-only staff/security administration) | Supported & recommended |
| `CHEF` | Kitchen-related access only | Not required |
| `WAITER` | Assigned table & waiter-owned resources only | Not required |

### Phase 2 Environment Variables (`server/.env`)

See `server/.env.example` for placeholders (never commit real secrets):
- `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` (64+ hex chars each)
- `JWT_ISSUER`, `JWT_AUDIENCE`, `JWT_ACCESS_EXPIRES_IN`, `JWT_REFRESH_EXPIRES_IN`
- `TWO_FACTOR_ENCRYPTION_KEY` (64 hex chars = 32 bytes for AES-256-GCM), `TWO_FACTOR_ISSUER`
- `COOKIE_SECURE` (`false` for local HTTP dev; **must be `true` in production HTTPS**)
- `IDLE_TIMEOUT_MINUTES`, `MAX_FAILED_LOGIN_ATTEMPTS`, `LOCKOUT_DURATION_MINUTES`
- `LOGIN_RATE_LIMIT_WINDOW_MS`, `LOGIN_RATE_LIMIT_MAX`

### Running Automated Tests

```powershell
cd server
npm test
```

Runs `tests/auth.test.js` (18 security scenarios covering login, lockout, JWT expiry, refresh rotation, reuse detection, logout revocation, RBAC, ownership, 2FA + encryption at rest + recovery codes, and CSRF). Tests use isolated synthetic accounts and clean up after themselves without touching Phase 1 seed data.

---

## Phase 3 Menu Management & Public Homepage

### Public Endpoints (No Login Required — Active Records Only)
- `GET /api/menu/public/restaurant` — Restaurant name, address, timings, contact, GSTIN/FSSAI (demo), GST & service charge rates, policies.
- `GET /api/menu/public/categories` — Active categories sorted by `sortOrder` with active item counts.
- `GET /api/menu/public/featured?limit=6` — Popular dishes aggregated safely from non-cancelled historical `order_items`.
- `GET /api/menu/public/items` — Active items inside active categories (unavailable items remain visible as `"Sold out"`). Supports `search`, `categoryId`, `isVeg`, `minPrice`, `maxPrice`, `available`, `sortBy` (`name`/`price`/`category`/`popular`), `sortOrder`, `page`, `limit`.

### Staff Endpoints (`/api/menu` — Bearer JWT + RBAC)
- `GET /api/menu/categories`, `GET /api/menu/categories/:id` — All staff roles (`?includeInactive=true` supported).
- `POST /api/menu/categories`, `PATCH /api/menu/categories/:id`, `PATCH /api/menu/categories/:id/status` — `OWNER`, `RECEPTIONIST` only (soft deactivate/reactivate, never physically deleted).
- `GET /api/menu/items`, `GET /api/menu/items/:id` — All staff roles.
- `POST /api/menu/items`, `PATCH /api/menu/items/:id`, `PATCH /api/menu/items/:id/status` — `OWNER`, `RECEPTIONIST` only (server-validated INR `Decimal` price; historical `order_items` snapshots are never altered).
- `PATCH /api/menu/items/:id/availability` — `OWNER`, `RECEPTIONIST`, `CHEF` (emits `menu:availability` Socket.IO event).

### Frontend Routes
- `/` — Public Spice Courtyard homepage with hero, popular dishes, categories, live search, veg/non-veg & availability filters, sorting, pagination, policies & footer.
- `/staff/menu` — Protected staff menu management UI (full CRUD for `OWNER`/`RECEPTIONIST`, availability toggle for `CHEF`, read-only for `WAITER`).

### Running Tests
```powershell
cd server
npm test          # Runs both Phase 2 (auth) and Phase 3 (menu) test suites
npm run test:auth # Phase 2 tests only
npm run test:menu # Phase 3 tests only
```

---

## Phase 4 Tables, QR Codes & Guest Sessions

### Database Migration
- `20261225193939_add_table_qr_metadata` adds `label`, `qr_token_encrypted`, `qr_version`, and `qr_rotated_at` to `dining_tables` while preserving the `active_table_id` VIRTUAL generated column & unique index.
- `qr_token` stores **only the SHA-256 hash** of the CSPRNG QR token; `qr_token_encrypted` stores an AES-256-GCM encrypted copy for authorized printable QR previews/downloads.
- `table_sessions.session_token_hash` stores only the SHA-256 hash of each guest sitting's opaque session token.

### API Endpoints
- **`/api/tables`:**
  - `GET /api/tables`, `GET /api/tables/:id` (`OWNER`, `RECEPTIONIST`, `WAITER` own tables only)
  - `GET /api/tables/waiters/eligible` (`OWNER`, `RECEPTIONIST`)
  - `POST /api/tables`, `PATCH /api/tables/:id`, `PATCH /api/tables/:id/status` (`OWNER`, `RECEPTIONIST`; occupied tables cannot be deactivated)
  - `GET /api/tables/:id/qr`, `GET /api/tables/:id/qr/download` (printable SVG), `GET /api/tables/qr/download-all` (ZIP + print sheet), `POST /api/tables/:id/qr/regenerate` (revokes old QR immediately)
- **`/api/sessions`:**
  - `GET /api/sessions/qr/:qrToken` (Public, rate-limited)
  - `POST /api/sessions/open` (Public, rate-limited; InnoDB `FOR UPDATE` row lock + `active_table_id` unique index + least-loaded present waiter assignment)
  - `GET /api/sessions/current` (Guest `X-Session-Token` header)
  - `POST /api/sessions/:id/assign-waiter` (`OWNER`, `RECEPTIONIST`; active + PRESENT today only)
  - `POST /api/sessions/:id/close` (`OWNER`, `RECEPTIONIST`, or assigned `WAITER`; invalidates session token immediately, optional `rotateQr`)

### Socket.IO Security & Events
- Authenticated handshake (`auth.token` JWT for staff, `auth.sessionToken` for guest own room only). Unauthenticated/invalid sockets are rejected.
- Room-scoped events (no guest phone broadcasts): `table:status`, `session:created`, `waiter:assigned`, `waiter:assignment_pending`, `session:closed`, `session:validation_failed`, `menu:availability`.

### Frontend Routes
- `/staff/tables` — Table grid, occupancy & pending waiter alerts, add/edit/deactivate, QR preview/SVG/ZIP download/regenerate, manual waiter assignment, session close, live Socket.IO updates.
- `/t/:qrToken` — Mobile-first guest QR check-in page (validates QR, collects name + phone with privacy note, shows session status; menu ordering begins in Phase 5).

### Running Tests
```powershell
cd server
npm test            # Runs Phase 2 + Phase 3 + Phase 4 suites
npm run test:auth
npm run test:menu
npm run test:tables
```

---

## Phase 5 Guest Menu Browsing, Cart & Ordering

### Database Migration
- `20261225200000_add_order_idempotency_key` adds `orders.idempotency_key` (`VARCHAR(128) NULL`) and `UNIQUE(session_id, idempotency_key)` while preserving `active_table_id` & `table_sessions_active_table_id_key`.

### API Endpoints (`/api/orders`)
- `GET /api/orders/guest/menu` (`X-Session-Token`) — Restaurant profile, active table session, active categories, featured dishes.
- `GET /api/orders/guest/menu/items` (`X-Session-Token`) — Reuses Phase 3 menu search/filter/sort/pagination; active dishes in active categories only.
- `POST /api/orders/guest` (`X-Session-Token`, optional `Idempotency-Key`) — Strict Zod validation (rejects client-injected prices/discounts/GST/totals), transactional server-side integer-paise calculation, immutable item snapshots (`name`, `unit_price`, `tax_rate`). First order → `PENDING_APPROVAL`; subsequent orders after approval → `WAITING`.
- `GET /api/orders/guest`, `GET /api/orders/guest/:id` (`X-Session-Token`) — Scoped strictly to caller's own session.
- `POST /api/orders/guest/:id/cancel` (`X-Session-Token`) — Allowed only in `PENDING_APPROVAL` or `WAITING`; soft-cancelled with reason & audit log.
- `POST /api/orders/:id/approve` (`OWNER`, `RECEPTIONIST`, assigned `WAITER`) — Moves `PENDING_APPROVAL` → `WAITING` and unlocks direct-to-kitchen subsequent orders.

### Socket.IO Events Added
- Room-scoped, zero guest phone broadcasts: `order:created` (sent to Chef only when `WAITING`), `order:approved`, `order:status_changed`, `order:cancelled`.

### Frontend Routes
- `/t/:qrToken/menu` — Mobile-first guest menu browsing, cart drawer with cooking notes & GST estimate, `Idempotency-Key` order submission, and live order tracking with status timeline & permitted cancellation.

---

## Phase 6 Kitchen KDS, Waiter Station & Live Alerts

### Database Migration
- `20261225203500_add_order_status_audit_timestamps` adds `approved_at`, `preparing_by`, `preparing_at`, `ready_by`, `ready_at`, `served_by`, and `served_at` (optional `ON DELETE RESTRICT` FKs to `users`) on `orders`, preserving `active_table_id` & `table_sessions_active_table_id_key`.

### API Endpoints Added / Upgraded
- `GET /api/orders/pending` (`OWNER`, `RECEPTIONIST`, assigned `WAITER`) — Pending approval queue (oldest first).
- `POST /api/orders/:id/approve` (`OWNER`, `RECEPTIONIST`, assigned `WAITER`) — Atomic `PENDING_APPROVAL` → `WAITING` (duplicate-proof).
- `POST /api/orders/:id/reject` (`OWNER`, `RECEPTIONIST`, assigned `WAITER`) — Soft-cancels `PENDING_APPROVAL` with required reason & audit log.
- `GET /api/orders/kitchen` (`CHEF`) — `WAITING`, `PREPARING`, `READY` oldest-first with elapsed seconds.
- `POST /api/orders/:id/start-preparing` (`CHEF`) — Atomic `WAITING` → `PREPARING`.
- `POST /api/orders/:id/mark-ready` (`CHEF`) — Atomic `PREPARING` → `READY`; emits `order:ready` to assigned waiter room.
- `GET /api/orders/waiter` (`WAITER`) — Assigned tables, active order counts, ready orders, recent Call Waiter / Bill Requested alerts.
- `POST /api/orders/:id/mark-served` (`WAITER`, assigned table only) — Atomic `READY` → `SERVED`.
- `POST /api/sessions/current/call-waiter` (Guest `X-Session-Token`) — Targeted `waiter:call` alert + audit log.
- `POST /api/sessions/current/request-bill` (Guest `X-Session-Token`) — Transitions session `OPEN` → `BILL_REQUESTED` + targeted `bill:requested` alert.

### Frontend Routes
- `/staff/kitchen` (`CHEF`) — Tablet-friendly 3-column KDS board, ticking elapsed timers, `Start Preparing` / `Bell — Mark Ready`, live Sold-Out toggle drawer.
- `/staff/waiter` (`WAITER`) — Assigned tables, `Ready to Serve` alerts, pending approvals, `Call Waiter` & `Bill Requested` notifications, `Mark Served`.
- Global pending-order badge & real-time approval strip added to `StaffLayout` across all staff screens + `Reject` button added on `/staff/tables`.
- Guest `Call Waiter` & `Request Bill` buttons added on `/t/:qrToken/menu`.

### Running Tests
```powershell
cd server
npm test             # Runs all 5 suites (Phases 2–6)
npm run test:kitchen # Phase 6 suite only
```

---

## Phase 7 Billing, Cash Payments, PDF Receipts & Feedback

### Database Migration
- `20261225210600_add_phase7_billing_payment_fields` adds:
  - `table_sessions.closed_by` (optional `ON DELETE RESTRICT` FK to `users`)
  - `bills.gst_rate`, `bills.generated_by`
  - `payments.amount_received`, `payments.change_returned`, `payments.reference_number`, `payments.idempotency_key`
  - `feedback.bill_id` (optional FK to `bills`)
- Preserves `table_sessions.active_table_id` (`VIRTUAL GENERATED`) and `UNIQUE INDEX table_sessions_active_table_id_key`.

### API Endpoints
- **`/api/bills`:**
  - `GET /api/bills/guest` (Guest `X-Session-Token`) — Returns current session bill summary & served order breakdown.
  - `POST /api/bills/guest/service-charge` (Guest `X-Session-Token`) — Explicit guest consent toggle for optional service charge (recalculates SC + GST on SC server-side).
  - `GET /api/bills/guest/receipt` (Guest `X-Session-Token`) — Downloadable PDF receipt (blocked until bill is `PAID`).
  - `GET /api/bills`, `GET /api/bills/:id` (`OWNER`, `RECEPTIONIST`, `WAITER` own tables only) — Bill list & detail (revenue counts `PAID` bills only).
  - `GET /api/bills/:id/receipt` (`OWNER`, `RECEPTIONIST`, `WAITER` own tables only) — Printable/downloadable PDF receipt (`pdfkit`).
  - `POST /api/bills/session/:sessionId/generate` (`OWNER`, `RECEPTIONIST`, `WAITER` own tables only) — Aggregates `SERVED` orders only (excludes unserved/cancelled), exact integer-paise math, optional discount + mandatory reason (`OWNER`/`RECEPTIONIST` only), duplicate prevention (`409 BILL_ALREADY_EXISTS`).
  - `POST /api/bills/:billId/pay` (`OWNER`, `RECEPTIONIST`, `WAITER` own tables only, optional `Idempotency-Key`) — `CASH`-only payment, rejects `UPI`/`CARD` and underpayments, calculates exact change returned, unique reference (`PAY-YYYY-NNNN`), atomic `PAID` status update.
- **`/api/feedback`:**
  - `POST /api/feedback/guest` (Guest `X-Session-Token`) — Rating `1–5` + optional comment, allowed only after `PAID`, strictly once per session/bill.
  - `GET /api/feedback` (`OWNER`, `RECEPTIONIST`) — Feedback overview.
- **Session Closure (`POST /api/sessions/:id/close`):** Now records `closed_by` and `closed_at`, and rejects closing with `409 UNPAID_BILL` if a `PENDING` bill exists or `SERVED` orders lack a `PAID` bill.

### Socket.IO Events Added
- Room-scoped: `bill:generated`, `payment:received`, `bill:paid`, `feedback:submitted`.

### Frontend Routes
- `/staff/billing` (`OWNER`, `RECEPTIONIST`, `WAITER`) — Paid revenue KPI (PAID-only), pending bill requests, `Generate Bill` modal (discount + reason for `OWNER`/`RECEPTIONIST`), `Collect Cash` modal (live change preview, `Idempotency-Key`), `PDF` download, `Close Table`, `Guest Feedback` overview, live Socket.IO updates.
- `/t/:qrToken/menu` — Added `Bill & Receipt` tab with optional service charge consent toggle, `Download PDF Receipt` after `PAID`, and 1–5 star feedback submission.

### Running Tests
```powershell
cd server
npm test             # Runs all 6 suites (Phases 2–7) with --test-concurrency=1
npm run test:billing # Phase 7 billing suite only
```

---

## Phase 8 Receptionist Dashboard & Attendance Management

### Database Migration
- `20261225213500_add_attendance_checkin_checkout_fields` adds:
  - `attendance.check_in_at` (`DATETIME(3) NULL`)
  - `attendance.check_out_at` (`DATETIME(3) NULL`)
  - `attendance.correction_reason` (`TEXT NULL`)
  - `attendance.updated_by` (`INT NULL`, `ON DELETE RESTRICT` FK to `users`)
- Preserves `table_sessions.active_table_id` (`VIRTUAL GENERATED`) and `UNIQUE INDEX table_sessions_active_table_id_key`.

### API Endpoints Added (`OWNER` & `RECEPTIONIST` Only)
- `GET /api/receptionist/dashboard` — Live overview KPIs, table cards with session/order/bill status, waiter workload, active & recent orders, today's **PAID-only** revenue & cash collected, recent payments, and read-only feedback summary + rating distribution.
- `GET /api/attendance/today` — All active staff for a date (IST); unmarked staff are returned as `null` (**never auto-marked absent**). Supports `date`, `role`, `search`, `missingCheckoutOnly`.
- `GET /api/attendance/summary?month=YYYY-MM` — Per-staff monthly present/absent/missing-checkout/worked-minutes summary.
- `GET /api/attendance` — Attendance history filterable by `date`, `month`, `userId`, `status`, `missingCheckoutOnly`.
- `POST /api/attendance` — Mark `PRESENT` or `ABSENT` (prevents duplicates per staff member + date).
- `POST /api/attendance/check-in` — Record check-in time (IST) & mark `PRESENT` (rejects duplicates / already absent).
- `POST /api/attendance/check-out` — Record check-out time (rejects missing check-in or `checkOutAt < checkInAt`).
- `PATCH /api/attendance/:id/correct` — Correct attendance with **mandatory reason** (`min 5 chars`), preserving `oldValue` & `newValue` in `audit_logs`.
- `POST /api/sessions/:id/transfer` — Safe transactional transfer of an open session to another available active table (`FOR UPDATE` row locking; preserves orders, bills, payments & guest token).
- `POST /api/orders/:id/cancel` — Staff cancellation (`PENDING_APPROVAL` or `WAITING` only) with mandatory reason & audit entry.

### Attendance Rules (`Asia/Kolkata`)
- Duplicate records for the same `(user_id, date)` are blocked (`409`).
- Unmarked staff are **never** automatically marked `ABSENT`.
- Check-out before check-in is rejected (`400 INVALID_CHECKOUT_TIME`).
- Corrections require a mandatory reason and always write `ATTENDANCE_CORRECTED` with full `oldValue` and `newValue` to `audit_logs`.

### Socket.IO Events Added
- `attendance:updated` → `role:RECEPTIONIST`, `role:OWNER`, target `user:<userId>`.
- `session:transferred` → `role:RECEPTIONIST`, `role:OWNER`, assigned `user:<waiterId>`, `session:<sessionId>`.

### Frontend Route
- `/staff/receptionist` (`OWNER`, `RECEPTIONIST`) — Mobile-friendly tabbed workspace: **Overview**, **Tables & Move**, **Attendance** (today, missing check-out, history, monthly summary, mandatory-reason correction modal), **Waiters**, **Orders**, and **Revenue & Feedback** (with Recharts rating distribution chart).

### Running Tests
```powershell
cd server
npm test                  # Runs all 7 suites (Phases 2–8) with --test-concurrency=1
npm run test:receptionist # Phase 8 suite only
```

---

## Phase 9 Owner Dashboard, Analytics, PDF Reports, Settings & Audit Logs

> **Database Changes:** Zero schema migrations required — existing `settings`, `orders` timestamps (`ready_at`, `served_at`), `bills` indexes, and `audit_logs` already satisfy all Phase 9 requirements.

### API Endpoints (`/api/owner` — Strictly `OWNER` Only)
- `GET /api/owner/dashboard?period=3m` & `GET /api/owner/analytics?period=3m` — Predefined periods (`1m`, `3m`, `6m`, `12m`), equal-length immediately preceding period comparison (safe zero-baseline handling — never `NaN`/`Infinity`), **PAID-only** revenue, monthly time series, best & worst selling dishes (non-cancelled `order_items` snapshots), busy hours (`24` IST buckets) & day-of-week (`7` buckets), waiter performance (service time shown as `N/A` where `ready_at`/`served_at` are missing), live occupied tables & active staff.
- `GET /api/owner/reports/:type?period=3m` (or `?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD`) — Downloadable server-side PDF reports (`pdfkit`) with INR formatting, IST timestamps, and page numbers:
  - `revenue`
  - `monthly-sales`
  - `dishes`
  - `busy-hours`
  - `waiter-performance`
  - `feedback`
- `GET /api/owner/settings` & `PATCH /api/owner/settings` — Restaurant info, GSTIN/FSSAI, GST rate (`0–28%`, default `5%`, supports `18%`), optional service charge (`0–25%`, default `0%`), and policies. Updates write `SETTINGS_UPDATED` to `audit_logs` and **never alter historical bills**.
- `GET /api/owner/audit-logs` — Read-only paginated logs filterable by `startDate`, `endDate`, `userId`, `action`, `entity`. Passwords, hashes, JWTs, refresh tokens, 2FA secrets, recovery codes, and QR tokens are automatically redacted. No edit/delete routes exist.

### Frontend Route
- `/staff/owner` (`OWNER` only) — Tabbed console with **Analytics** (Recharts charts, KPI deltas, dish & waiter tables), **PDF Reports**, **Settings** (with confirmation modal), and **Audit Logs** (read-only JSON diff viewer + pagination).

### Running Tests
```powershell
cd server
npm test           # Runs all 8 suites (Phases 2–9) with --test-concurrency=1
npm run test:owner # Phase 9 suite only
```

---

## Current Status

- **Phase 1 (Project Setup, MySQL Database & Sample Data):** **Complete & Verified**
- **Phase 2 (Staff Login, JWT, RBAC, 2FA & Security):** **Complete & Verified** (`17/17` blocks)
- **Phase 3 (Menu Management & Public Homepage):** **Complete & Verified** (`9/9`)
- **Phase 4 (Tables, QR Codes, Guest Sessions & Waiter Assignment):** **Complete & Verified** (`15/15`)
- **Phase 5 (Guest Menu Browsing, Cart & Ordering):** **Complete & Verified** (`10/10`)
- **Phase 6 (Kitchen KDS, Waiter Station, Live Alerts & Approval Fix):** **Complete & Verified** (`6/6`)
- **Phase 7 (Billing, Cash Payments, PDF Receipts & Feedback):** **Complete & Verified** (`6/6`)
- **Phase 8 (Receptionist Dashboard & Attendance Management):** **Complete & Verified** (`4/4` blocks)
- **Phase 9 (Owner Dashboard, Analytics, PDF Reports, Settings & Audit Logs):** **Complete & Verified** (`5/5` blocks)
- **Phase 10 (Security Audit, Production Config, Restore Test & Final Documentation):** **Complete & Verified** (`6/6` blocks; **`78/78` total across Phases 2–10**; see [SETUP_GUIDE.md](./SETUP_GUIDE.md))

**All 10 planned phases are complete.** No further feature work or paid deployment is started.

