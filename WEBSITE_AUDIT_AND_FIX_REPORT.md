# Spice Courtyard — Complete Website Audit & Fix Report

**Audit & Resolution Date:** 2026-12-28
**Application:** Spice Courtyard Restaurant Management System
**Stack:** React / Vite / Tailwind CSS (`client/`), Node.js 24 / Express 5 / Socket.IO (`server/`), Prisma 6.19.3, Supabase PostgreSQL 17.12 (`pttylwphpxgynwvwjpag`, `ap-south-1`)
**Runtime Database:** Supabase PostgreSQL 17 ONLY (`POSTGRES_DATABASE_URL`, `server/prisma-postgresql/schema.prisma`, `server/generated/postgresql/`). MySQL (`server/prisma/schema.prisma`, `server/backups/`) remains untouched as historical backup/rollback reference.

---

## 1. Every Issue Discovered & Root Cause

| ID | Severity | Issue | Root Cause | Resolution |
|---|---|---|---|---|
| **C1** | Critical | Supabase Session Pooler exhaustion (`EMAXCONNSESSION: pool_size: 15`) returning HTTP `503` on `/api/health` | Prisma default pool (`CPU × 2 + 1`, 17–25 on multi-core hosts) exceeded Supabase Supavisor Session Pooler's 15-client cap (`pg_stat_activity` showed 15 `idle` Supavisor sessions). | **FIXED** — Bounded `connection_limit=5`, `pool_timeout=20`, `sslmode=require`, `pgbouncer=true` on port `6543`, optional `DATABASE_CONNECTION_LIMIT` override + validation (`1–100`). |
| **H1** | High | Concurrent `billNumber` (`INV-YYYY-XXXX`) and `referenceNumber` (`PAY-YYYY-XXXX`) collisions | `generateBillForSession` and `recordCashPayment` computed `maxSeq + 1` inside a lock covering only that session/bill, and misreported any `P2002` as `BILL_ALREADY_EXISTS`. | **FIXED** — Added `isUniqueTarget(err, columnName)` and safe retry loops (up to 3 attempts) on `bill_number`/`reference_number` collisions, returning idempotent result on concurrent `idempotency_key` races. |
| **H2** | High | Guest service-charge consent toggle race against payment recording | `updateGuestServiceChargeConsent` did not lock the `bills` row with `FOR UPDATE` before checking `status === 'PENDING'` and recalculating `total`. | **FIXED** — Added `SELECT id, status FROM bills WHERE session_id = ... FOR UPDATE` inside the transaction to serialize with `recordCashPayment`. |
| **H3** | High | Stale JWT tokens & infinite reconnection loops on Socket.IO clients | All 6 staff Socket.IO consumers captured a static `token` at mount (breaking after 15m JWT expiry), and guest sockets had no `reconnectionAttempts` cap or stop on `SESSION_INVALID`. | **FIXED** — Shared `createStaffSocket()` (dynamic `auth` callback, silent refresh once, `reconnectionAttempts: 15`, stop on `SESSION_REVOKED`) and `createGuestSocket()` (`reconnectionAttempts: 10`, stop on `SESSION_INVALID`) in `client/src/utils/socket.js`. Zero pages call `io(SOCKET_URL)` directly. |
| **H4** | High | `apiDownloadBlob` failed on `401 TOKEN_EXPIRED` | Download helper lacked silent JWT refresh retry (unlike `apiFetch`). | **FIXED** — Added single silent refresh + retry on `401 TOKEN_EXPIRED`. |
| **H5** | High | Missing `employmentStatus === 'ACTIVE'` enforcement in auth flows | Login, 2FA login verification, refresh rotation, HTTP middleware, and Socket.IO handshake checked `user.active` only. | **FIXED** — Enforced `employmentStatus === 'ACTIVE'` across `loginStaff`, `verifyTwoFactorLogin`, `rotateRefreshToken`, `authenticate`, and `initSocketServer`. |
| **H6** | High | Unvalidated `status`/`limit` query params in `handleListBills` | Raw query params passed to Prisma caused `PrismaClientValidationError` on invalid enum values. | **FIXED** — Strict validation (`PENDING`, `PAID`, `CANCELLED`; `limit` integer `1–100`) returning `400 VALIDATION_ERROR`. |
| **H7** | High | `client/vercel.json` missing `/api/:path*` rewrite | Empty `VITE_API_BASE_URL` (needed for `SameSite=Strict` cookies on Vercel) requires proxying `/api/:path*` to the live Render backend URL. | **MANUAL STEP** — Cannot invent live Render URL; exact config snippet provided in Section 6. |
| **M1** | Medium | `TablesManagementPage.jsx` missed `session:transferred` socket event | Table cards stayed stale after transferring a session from Receptionist Hub. | **FIXED** — Added `session:transferred` listener triggering live refresh. |
| **M2** | Medium | `LoginPage.jsx` ignored `location.state?.from` | Users redirected by `ProtectedRoute` always landed on `/staff` instead of their requested `/staff/*` route. | **FIXED** — Redirects to validated internal `/staff*` path after login/2FA. |
| **M3** | Medium | `SecuritySettingsPage.jsx` disable-2FA inputs lacked accessible labels | Inputs relied on `placeholder` only. | **FIXED** — Added `aria-label` attributes. |
| **M4** | Medium | Runtime DB role (`postgres`) has `BYPASSRLS` | RLS is enabled on all 19 `public` tables with no `anon`/`authenticated` policies (blocking PostgREST Data API), while Prisma connects as `postgres`. | **DOCUMENTED & PREPARED** — Created reviewable template [server/scripts/least-privilege-role.sql](file:///c:/Users/Pratham/Desktop/Bundal%20Hackathon/Restaurant/RestaurantManagementSystem/server/scripts/least-privilege-role.sql); NOT applied to prod without staging test & approval. |
| **M5** | Low | `settings.gst_rate` is `10.00%` | Preserved faithfully from migrated MySQL source DB without silent change. | **NEEDS OWNER CONFIRMATION** (`10.00%` vs `5.00%`). |
| **M6** | Low | Unimplemented feature scope gaps | Staff CRUD API/UI (`/api/owner/staff`), Inventory API/UI (5 tables empty), `UPI`/`CARD` payment gateways (enum ready; `CASH` only in v1), and image file uploads (URL-based `imageUrl` only). | **DOCUMENTED** (not fabricated). |
| **M7** | Low | 6 optional covering indexes flagged by Supabase Performance Advisor (`INFO`) | Audit-user FK columns (`attendance_marked_by_fkey`, `bills_generated_by_fkey`, `orders_preparing_by_fkey`, `orders_ready_by_fkey`, `orders_served_by_fkey`, `table_sessions_closed_by_fkey`). | **DOCUMENTED** (low impact at current scale). |
| **M8** | Low | Legacy docs & stray root file | `README.md` still has legacy MySQL notes; untracked stray file `t-Path .prisma.config.ts` exists at repo root. | **DOCUMENTED** (kept untouched pending approval). |

---

## 2. Exact Fixes & Modified / Created Files

### Newly Created Files
- `server/src/utils/normalize.js` — `normalizeNameKey()` (`NFC` + `trim` + `toLowerCase`).
- `server/scripts/migrate-mysql-to-postgres.js` — atomic migration utility (already executed once; do NOT re-run against populated Supabase).
- `server/scripts/verify-migration.js` — full read-only reconciliation + rollback-only constraint probe script.
- `server/scripts/least-privilege-role.sql` — optional hardened `spice_app` (`NOBYPASSRLS`) role template (NOT executed).
- `client/src/utils/socket.js` — shared `createStaffSocket()` and `createGuestSocket()` helpers.
- `MIGRATION_REPORT.md` — full MySQL → Supabase migration record.
- `WEBSITE_AUDIT_AND_FIX_REPORT.md` — this report.

### Modified Files (`git diff --stat`: 36 files changed, +525 / −193 lines)
- **Backend DB, Config & Runtime:** `server/src/config/db.js`, `server/src/config/env.js`, `server/src/config/socket.js`, `server/src/controllers/health.controller.js`, `server/src/controllers/billing.controller.js`, `server/src/middleware/auth.js`, `server/src/middleware/errorHandler.js`, `server/src/services/auth.service.js`, `server/src/services/billing.service.js`, `server/src/services/menu.service.js`, `server/src/services/order.service.js`, `server/src/services/table.service.js`, `server/src/utils/billing.js`, `server/src/server.js`, `server/prisma/seed.js`, `server/package.json`
- **Frontend:** `client/src/utils/api.js`, `client/src/components/StaffLayout.jsx`, `client/src/pages/LoginPage.jsx`, `client/src/pages/OwnerDashboardPage.jsx`, `client/src/pages/KitchenDashboardPage.jsx`, `client/src/pages/WaiterDashboardPage.jsx`, `client/src/pages/BillingPage.jsx`, `client/src/pages/ReceptionistDashboardPage.jsx`, `client/src/pages/TablesManagementPage.jsx`, `client/src/pages/SecuritySettingsPage.jsx`, `client/src/pages/GuestOrderingPage.jsx`, `client/src/pages/GuestTableEntryPage.jsx`
- **Tests:** `server/tests/auth.test.js`, `server/tests/owner.test.js`, `server/tests/security.test.js` *(plus untracked `server/tests/phase1-schema.test.js`)*
- **CI & Deployment:** `.github/workflows/ci.yml`, `render.yaml.example`, `server/.env.example`, `server/Dockerfile`
- **Pre-existing dirty file (not modified by this task):** `server/prisma/schema.prisma` (retained as MySQL historical source reference)

---

## 3. Supabase Connection Pooling Guidance (Port 5432 vs 6543)

- **Supabase Session Pooler (port `5432`):**
  - Supports prepared statements & Prisma transactions natively.
  - Free/small tier enforces **`pool_size: 15`** across *all* clients combined.
  - Current runtime fix caps Prisma to `connection_limit=5` per Node.js process (`pool_timeout=20`, `sslmode=require`), configurable via `DATABASE_CONNECTION_LIMIT`.
  - **Multi-instance math:** Keep `instances × connection_limit ≤ 12` (leaving headroom for migrations/monitoring).
- **Supabase Transaction Pooler (port `6543`):**
  - Recommended for higher concurrency or multiple Render instances.
  - Requires `?sslmode=require&pgbouncer=true&connection_limit=10` (`db.js` automatically appends `pgbouncer=true` when port `6543` is detected).
  - Do **not** run DDL migrations through port `6543`; use port `5432` or the direct connection string for DDL.

---

## 4. Tests Actually Executed & Results

| Check | Result | Details |
|---|---|---|
| `node --check` (all edited backend files) | **PASS** | `db.js`, `env.js`, `socket.js`, `auth.service.js`, `billing.service.js`, `billing.controller.js`, `auth.js` |
| `npx prisma validate --schema=prisma-postgresql/schema.prisma` | **PASS** | Valid PostgreSQL schema (Prisma `6.19.3`) |
| `node --test tests/security.test.js` | **PASS (8/8)** | Includes `POSTGRES_DATABASE_URL`, TLS requirement, and `DATABASE_CONNECTION_LIMIT` validation |
| `qa-unit-and-socket.mjs` (unit + validation + Socket.IO auth) | **PASS (5/5)** | Exact paise math (3 scenarios), `normalizeNameKey`, owner deltas/ranges, billing query validation, Socket.IO rejections (`AUTH_REQUIRED`, `UNAUTHORIZED`, `SESSION_INVALID`) |
| `cd client && npm run build` | **PASS** | Built in `6.45s` (`dist/assets/index-BMHS7YEb.js`, 967.16 kB) |
| Frontend secret scan (`dist/assets/*.js`) | **PASS** | `SECRET_HITS=0` |
| Direct `io(SOCKET_URL` page scan (`client/src/`) | **PASS** | Only 2 hits, both inside `client/src/utils/socket.js` |
| `git diff --check` | **PASS** | Exit code `0` (zero whitespace/conflict errors; LF/CRLF notices only) |
| `git diff --stat` | **PASS** | 36 files changed, 525 insertions(+), 193 deletions(−) |

### Not Executed (and Why)
- Mutating integration tests (`auth`, `menu`, `tables`, `orders`, `kitchen-waiter`, `billing`, `receptionist`, `owner`, `phase1-schema`) and concurrent DB write stress tests were **NOT run against production Supabase** to avoid inserting/deleting synthetic data, modifying `settings`, or churning `audit_logs` in production.
- No local PostgreSQL/Docker/Supabase CLI is installed on this Windows host.
- **Configured solution:** `.github/workflows/ci.yml` runs the entire test suite (including `phase1-schema.test.js`) against an ephemeral **`postgres:17`** container on GitHub Actions.

---

## 5. Database Integrity Verification

Verified read-only on Supabase PostgreSQL (`pttylwphpxgynwvwjpag`) — zero tables dropped, reset, truncated, or seeded, zero historical records altered:
- Migrated baseline intact (`users: 9`, `categories: 8`, `menu_items: 35`, `dining_tables: 13`, `feedback: 166`, `settings: 1` with `gst_rate = 10.00%`).
- Live post-migration operational activity confirmed clean (`table_sessions: 407`, `orders: 479`, `order_items: 1,410`, `bills: 399`, `payments: 387`, `attendance: 367`, `audit_logs: 409`, `refresh_tokens: 5`), proving sequences are synchronized with zero ID collisions.
- Original migration financial reconciliation (`verify-migration.js`): **₹6,94,319.08** across 386 `PAID` bills and 386 payments (**₹0.00 variance**).
- All 12 custom unique indexes (partial active session + 11 functional `LOWER(...)`), ICU collation on `name_key`, and RLS on all 19 `public` tables remain intact.

---

## 6. Deployment Configuration & Remaining Manual Steps

1. **Configure `client/vercel.json`** with your live Render backend URL (required when `VITE_API_BASE_URL` is empty for `SameSite=Strict` cookies):
   ```json
   {
     "rewrites": [
       { "source": "/api/:path*", "destination": "https://<YOUR-RENDER-SERVICE>.onrender.com/api/:path*" },
       { "source": "/(.*)", "destination": "/index.html" }
     ]
   }
   ```
   Set `VITE_SOCKET_URL=https://<YOUR-RENDER-SERVICE>.onrender.com` in Vercel.
2. **Set env vars on Render & local `server/.env`:** Ensure `POSTGRES_DATABASE_URL` includes `?sslmode=require&connection_limit=5&pool_timeout=20` (or port `6543` with `&pgbouncer=true&connection_limit=10`), and set `DATABASE_CONNECTION_LIMIT=5`. See `render.yaml.example` for all required keys.
3. **Run `.github/workflows/ci.yml`** on GitHub Actions to verify all 9 mutating integration tests + `phase1-schema.test.js` pass against ephemeral `postgres:17`.
4. **Confirm GST rate** (`10.00%` currently in `settings`) vs `5.00%` India standalone default.
5. **Restart any running local backend dev server** so it picks up the bounded pool (`connection_limit=5`) and new retry/auth/lock fixes.
6. **Optional hardening/cleanup (approval required):** Review & test `server/scripts/least-privilege-role.sql` on staging, add the 6 optional FK covering indexes, update `README.md` for PostgreSQL, remove stray `t-Path .prisma.config.ts`, and retire legacy MySQL archive files once production sign-off is complete.

---

## 7. Issues That Could Not Safely Be Fixed Automatically

- **`client/vercel.json` proxy destination:** Requires the real deployed Render URL (must not be invented).
- **Least-privilege DB role switch (`spice_app`):** Requires staging validation, password generation, and explicit approval before changing live Supabase roles or Render credentials.
- **GST rate (`10.00%` vs `5.00%`):** Business/tax decision requiring owner confirmation.
- **Missing feature modules:** Owner Staff CRUD, Inventory CRUD, online payment gateways (`UPI`/`CARD`), and image file uploads require new API/UI scope decisions.
- **Live concurrent write/rollback integration testing:** Requires an isolated disposable PostgreSQL 17 database (Docker/local Postgres unavailable here; configured in GitHub Actions CI).

---

## 8. Critical Investigation: "Website Data Not Appearing in Supabase"

**Verdict:** **Database writes ARE reaching and committing to Supabase PostgreSQL (`pttylwphpxgynwvwjpag`).** Zero writes went to local MySQL.

### Confirmed Database Identity Comparison (Secrets Redacted)

| Source | `current_database()` | `current_user` | `current_schema()` | `inet_server_addr()` | `inet_server_port()` | Engine |
|---|---|---|---|---|---|---|
| **Runtime Prisma (`server/src/config/db.js`)** | `postgres` | `postgres` | `public` | `2406:da1a:109c:2601:1734:53fa:c1a4:d1c3/128` | `5432` | PostgreSQL 17.12 |
| **Supabase MCP (`pttylwphpxgynwvwjpag`)** | `postgres` | `postgres` | `public` | `2406:da1a:109c:2601:1734:53fa:c1a4:d1c3/128` | `5432` | PostgreSQL 17.12 |

- **Env URL metadata (`server/.env`):** `POSTGRES_DATABASE_URL` = `postgresql://postgres.pttylwphpxgynwvwjpag@aws-1-ap-south-1.pooler.supabase.com:5432/postgres` (no query params in file; `db.js` appends `connection_limit=5&pool_timeout=20&sslmode=require` at runtime).
- **Runtime Prisma client:** `server/generated/postgresql/index.js` (`provider = "postgresql"`, `url = env("POSTGRES_DATABASE_URL")`).
- **MySQL runtime imports in `server/src/`:** **0** (confirmed via `Select-String`).
- **Local MySQL (`restaurant_management_system`) latest rows:** Unchanged since migration — `table_sessions` max `482` (`406`), `orders` max `551` (`478`), `bills` max `410` (`398`), `payments` max `397` (`386`), `attendance` max `383` (`363`), `audit_logs` max `2370` (`389`), `refresh_tokens` max `665` (`183`).

### End-to-End Trace of All 6 Write Workflows (with Live Supabase Evidence)

| # | Workflow | Frontend → Route → Middleware → Controller → Service → Prisma Op | Swallowed Errors? | Live Committed Supabase Rows (2026-12-28 UTC / IST) |
|---|---|---|---|---|
| 1 | **Guest places order** | `GuestOrderingPage.jsx` → `POST /api/orders/guest` → `orderRateLimiter` → `handlePlaceGuestOrder` → `order.service.js:placeGuestOrder` → `$transaction` + `FOR UPDATE` + `tx.order.create({ items: { create } })` + `tx.auditLog.create` | None (only `P2002` idempotency lookup) | `orders #552–#554`, `order_items` up to `#1504`, `audit_logs #2396–#2397` (`09:22 UTC` / `14:52 IST`) |
| 2 | **Waiter updates order** | `WaiterDashboardPage.jsx` / `TablesManagementPage.jsx` → `POST /api/orders/:id/approve` or `/mark-served` → `authenticate`, `requireRole` → `handleApproveOrder`/`handleMarkServed` → `order.service.js` → `$transaction` + `tx.order.updateMany` + `tx.auditLog.create` | None | `orders #552–#554` (`approved_at`, `served_at`, `status='SERVED'`), `audit_logs #2398–#2399, #2404–#2405` (`09:23 UTC` / `14:53 IST`) |
| 3 | **Kitchen updates order status** | `KitchenDashboardPage.jsx` → `POST /api/orders/:id/start-preparing` or `/mark-ready` → `authenticate`, `requireRole('CHEF')` → `order.service.js:transitionKitchenOrder` → `$transaction` + `tx.order.updateMany` + `tx.auditLog.create` | None | `orders #552–#554` (`preparing_at`, `ready_at`), `audit_logs #2400–#2403` (`09:23 UTC` / `14:53 IST`) |
| 4 | **Table session create / transfer / close / QR** | `GuestTableEntryPage.jsx` / `ReceptionistDashboardPage.jsx` / `TablesManagementPage.jsx` → `/api/sessions/open`, `/:id/transfer`, `/:id/close`, `/api/tables/:id/qr/regenerate` → `table.service.js` → `$transaction` + `FOR UPDATE` + `tableSession.create`/`update` + `auditLog.create` | None | `table_sessions #487–#489` (created, transferred `#2395`, closed `#2412, #2417`), QR rotated on Table `#4` (`audit_logs #2423`, `09:36:10 UTC` / `15:06 IST`) |
| 5 | **Cashier generates bill** | `BillingPage.jsx` → `POST /api/bills/session/:sessionId/generate` → `authenticate`, `requireRole('OWNER','RECEPTIONIST','WAITER')` → `handleGenerateBill` → `billing.service.js:generateBillForSession` → `$transaction` + `FOR UPDATE` + `tx.bill.create` + `tx.auditLog.create` | None (retries `bill_number` race, throws `409` on duplicate) | `bills #411` (`INV-2026-0399`, ₹280.50), `#412` (`INV-2026-0400`, ₹4,301.00), `#413` (`INV-2026-0401`, ₹5,082.00), `audit_logs #2409, #2413` |
| 6 | **Cashier records payment** | `BillingPage.jsx` → `POST /api/bills/:billId/pay` → `authenticate`, `requireRole('OWNER','RECEPTIONIST','WAITER')` → `handleRecordPayment` → `billing.service.js:recordCashPayment` → `$transaction` + `FOR UPDATE` + `tx.payment.create` + `tx.bill.update({ status: 'PAID' })` + `tx.auditLog.create` | None (retries `reference_number` race, idempotent on `idempotency_key`) | `payments #398` (`PAY-2026-0009`), `#399` (`PAY-2026-0010`, change ₹199.00), `#400` (`PAY-2026-0011`, change ₹918.00), `audit_logs #2410–#2411, #2414–#2415` |

*Additional confirmed live writes:* `feedback #171` (5★, `09:25:33 UTC`), `attendance #384–#387` (`09:14–09:33 UTC`), `refresh_tokens #7` (`09:30:11 UTC`).

### Why Data May Appear Missing When Looking in Supabase
1. **Supabase Table Editor sort order & pagination:** Tables have 360–1,414+ rows; new rows (`id=487–489`, `552–554`, `411–413`, `398–400`, `2395–2423`) appear on the **last page** unless sorted by `id DESC` or `created_at DESC` (and refreshed).
2. **Intermittent `EMAXCONNSESSION` 503 prior to pooling fix:** Earlier, Prisma's default pool size exhausted Supavisor Session Pooler's 15-client cap (`pool_size: 15`). Fixed in `server/src/config/db.js` (`connection_limit=5`).
3. **Local vs deployed environment:** Only `server/.env`, `server/.env.example`, `client/.env.example`, and root `.env` exist locally (no `client/.env`). Note that the frontend reads **`VITE_API_BASE_URL`** and **`VITE_SOCKET_URL`** (not `VITE_API_URL`). For a deployed Vercel frontend, `client/vercel.json` still needs the `/api/:path*` rewrite pointing to the deployed Render service (and Render must have `POSTGRES_DATABASE_URL` pointing to `pttylwphpxgynwvwjpag`).

### Safe Diagnostic Added
- Updated `checkDatabaseConnection()` in [server/src/config/db.js](file:///c:/Users/Pratham/Desktop/Bundal%20Hackathon/Restaurant/RestaurantManagementSystem/server/src/config/db.js) and `getHealth()` in [server/src/controllers/health.controller.js](file:///c:/Users/Pratham/Desktop/Bundal%20Hackathon/Restaurant/RestaurantManagementSystem/server/src/controllers/health.controller.js) to expose `name`, `user`, `schema`, `serverAddress`, `serverPort`, and `version` on `GET /api/health` in **development/non-production only**. Production mode continues hiding all DB metadata (verified by `node --test tests/security.test.js` — **8/8 PASS**).
- Also verified `checkDatabaseConnection()` directly against live Supabase PostgreSQL (exit code `0`).

