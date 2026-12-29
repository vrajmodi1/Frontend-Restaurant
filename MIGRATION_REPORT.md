# Spice Courtyard — MySQL to Supabase PostgreSQL Migration Report

**Migration Date:** 2026-12-28
**Source Database:** MySQL 8.0.46 (`restaurant_management_system`, `localhost:3306`)
**Target Database:** Supabase PostgreSQL 17.12 (`postgres`, project ref `pttylwphpxgynwvwjpag`, region `ap-south-1` / Mumbai)
**ORM:** Prisma 6.19.3 (unchanged major/minor version)
**Status:** Schema created, 4,060/4,060 approved rows migrated, reconciled, verified, and runtime switched to Supabase PostgreSQL ONLY.

---

## 1. Architecture Summary

### Original Architecture
- **Backend:** Node.js 24 / Express 5 / Socket.IO / Prisma 6.19.3 (`@prisma/client`, provider `mysql`)
- **Database:** Local MySQL 8.0.46 (`utf8mb4_unicode_ci`) using `DATABASE_URL`
- **Active table session rule:** MySQL `VIRTUAL GENERATED` column `table_sessions.active_table_id` + unique index
- **Frontend:** React / Vite / Tailwind CSS (`client/`)

### Final Architecture
- **Backend:** Node.js / Express 5 / Socket.IO / Prisma 6.19.3 (`server/generated/postgresql`, provider `postgresql`)
- **Database:** Supabase PostgreSQL 17.12 ONLY (`POSTGRES_DATABASE_URL`, TLS via `?sslmode=require`)
- **No dual-database runtime:** Zero MySQL imports or queries remain anywhere in `server/src/`.
- **Active table session rule:** PostgreSQL partial unique index `table_sessions_active_table_id_key` on `("table_id") WHERE "status" <> 'CLOSED'`
- **Supabase Data API protection:** Row Level Security (RLS) enabled on all 19 `public` tables with no permissive `anon`/`authenticated` policies; the Express + Prisma backend connects as `postgres` (`rolbypassrls = true`).
- **Historical source retention:** `server/prisma/schema.prisma`, local MySQL database, and verified backups remain untouched as archive/rollback references until explicit approval to remove them.

---

## 2. Backups Created Before Migration

Both backups are stored in `server/backups/` (gitignored):

| Backup Type | File | Size | Contents | SHA-256 |
|---|---|---:|---|---|
| Native SQL dump (`mysqldump`) | `server/backups/mysql-dump-2026-12-28T08-49-17-647Z.sql` | 608,937 bytes | 20 tables (incl. `_prisma_migrations`), `--single-transaction --no-tablespaces --triggers --set-gtid-purged=OFF --default-character-set=utf8mb4`, `Dump completed` verified | `a7caf1a0785d427333026fbd0d13e7bf486aa981d5376ebbefecdd21c4df6690` |
| Lossless JSON snapshot | `server/backups/mysql-backup-2026-12-28T08-47-53-123Z.json` | 1,652,594 bytes | 19 app tables, 4,243 rows, Decimals serialized as exact strings, per-table checksums verified | `3b78b6b9bc1660350b0ba667940ac288d69e0369e12d83256f3736531870101b` |

Note: MySQL source audit confirmed **0 triggers**, **0 stored routines**, **0 views**, and **1 real generated column** (`table_sessions.active_table_id`).

---

## 3. Schema & Compatibility Changes

### Prisma Schema (`server/prisma-postgresql/schema.prisma`)
- All **19 models**, **9 enums**, column mappings, nullable flags, defaults, timestamps, `DECIMAL` precisions, primary keys, indexes, and **31 foreign keys** match the MySQL schema.
- Fixed formatting/indentation on `Category` and `MenuItem`.
- `prisma validate --schema=prisma-postgresql/schema.prisma` and `prisma generate --schema=prisma-postgresql/schema.prisma` both succeed with Prisma `6.19.3`.
- Verified `server/prisma-postgresql/initial-schema.sql` matches `prisma migrate diff --from-empty --to-schema-datamodel prisma-postgresql/schema.prisma --script` with zero differences.

### Case-Insensitive Uniqueness & Pattern Matching (`server/prisma-postgresql/custom-constraints.sql`)
Preserved MySQL `utf8mb4_unicode_ci` uniqueness semantics **without** mutating display values and **without** applying nondeterministic collations to columns queried with `LIKE` / `ILIKE` / `startsWith` / `contains`:

1. **Dedicated ICU collation (`public.app_case_accent_insensitive`)** (`provider = icu, locale = 'und-u-ks-level1', deterministic = false`):
   - Applied **only** to normalized key columns: `categories.name_key` (`VARCHAR(100)`) and `menu_items.name_key` (`VARCHAR(150)`).
   - Display columns `categories.name` and `menu_items.name` remain deterministic so `contains` searches work cleanly.
2. **Functional case-insensitive unique indexes** (base columns stay deterministic so `startsWith` / `contains` work):
   - `users_email_lower_key` — `LOWER("email")`
   - `users_phone_lower_key` — `LOWER("phone")`
   - `dining_tables_qr_token_lower_key` — `LOWER("qr_token")`
   - `bills_bill_number_lower_key` — `LOWER("bill_number")`
   - `orders_session_id_idempotency_key_lower_key` — `("session_id", LOWER("idempotency_key"))`
   - `payments_idempotency_key_lower_key` — `LOWER("idempotency_key")`
   - `payments_reference_number_lower_key` — `LOWER("reference_number")`
   - `refresh_tokens_token_hash_lower_key` — `LOWER("token_hash")`
   - `table_sessions_session_token_hash_lower_key` — `LOWER("session_token_hash")`
   - `ingredients_name_lower_key` — `LOWER("name")`
   - `suppliers_name_lower_key` — `LOWER("name")`
3. **Active table session constraint:**
   - `table_sessions_active_table_id_key` — `UNIQUE ("table_id") WHERE "status" <> 'CLOSED'`
4. **Row Level Security:**
   - Enabled on all 19 `public` tables. Supabase Security Advisor reported **0 errors, 0 warnings** (only expected `INFO: rls_enabled_no_policy` notices).

---

## 4. Test Accounts & Foreign-Key Audit

All **9** `users` records were inspected before migration:

| ID | Role | Email | Active | Uppercase in Email | FK References |
|---:|---|---|---:|---:|---|
| 1 | OWNER | `owner@spicecourtyard.in` | `true` | No | `approvedOrders:1, attendanceRecords:1, updatedAttendance:3, auditLogs:30, refreshTokens:36` |
| 2 | RECEPTIONIST | `reception@spicecourtyard.in` | `true` | No | `approvedOrders:106, receivedPayments:121, closedSessions:2, attendanceRecords:1, markedAttendance:363, updatedAttendance:1, auditLogs:175, refreshTokens:99` |
| 3 | CHEF | `chef@spicecourtyard.in` | `true` | No | `preparingOrders:14, readyOrders:14, attendanceRecords:1, auditLogs:46, refreshTokens:27` |
| 4 | WAITER | `waiter@spicecourtyard.in` | `true` | No | `assignedSessions:405, approvedOrders:366, servedOrders:12, receivedPayments:265, generatedBills:8, closedSessions:8, attendanceRecords:360, auditLogs:57, refreshTokens:21` |
| 145 | OWNER | `tabletest-my3hjdja-owner@spicecourtyard.test` | `false` | No | None |
| 146 | RECEPTIONIST | `tabletest-my3hjdja-receptionist@spicecourtyard.test` | `false` | No | None |
| 147 | CHEF | `tabletest-my3hjdja-chef@spicecourtyard.test` | `false` | No | None |
| 148 | WAITER | `tabletest-my3hjdja-waiterA@spicecourtyard.test` | `false` | **Yes (`A`)** | None |
| 149 | WAITER | `tabletest-my3hjdja-waiterB@spicecourtyard.test` | `false` | **Yes (`B`)** | **`assignedSessions: 1` (Session `#435`, Table 3, `CLOSED`, 1 order)** |

**Decision:** All 9 users were preserved with exact original email casing and `active` flags so session `#435` and its historical order retain complete referential integrity. Inactive test accounts `#145–#148` were also retained as-is pending explicit owner approval if cleanup is later desired.

---

## 5. Files Changed & Created

### New Files
- `server/src/utils/normalize.js` — `normalizeNameKey()` (`NFC` + `trim` + `toLowerCase`) matching MySQL key normalization without altering display text.
- `server/scripts/migrate-mysql-to-postgres.js` — atomic, preflight-checked, read-only-source migration utility (`--dry-run` supported).
- `server/scripts/verify-migration.js` — row-count, financial, row-by-row, sequence, index/collation/RLS, and rollback-only constraint verification suite.
- `MIGRATION_REPORT.md` — this report.

### Updated Schema & Runtime Files
- `server/prisma-postgresql/schema.prisma` — cleaned formatting on `Category` / `MenuItem`.
- `server/prisma-postgresql/custom-constraints.sql` — idempotent collation, partial unique index, 11 functional case-insensitive unique indexes, and RLS lockdown on all 19 tables.
- `server/src/config/db.js` — switched to `../../generated/postgresql/index.js`; replaced `SELECT DATABASE()` with `SELECT current_database()` and `version()`.
- `server/src/config/env.js` — switched required DB env key to `POSTGRES_DATABASE_URL` with URL scheme and production TLS (`sslmode=require` / `verify-full` / `verify-ca`) validation.
- `server/src/controllers/health.controller.js` — reports `engine: 'PostgreSQL'`.
- `server/src/middleware/errorHandler.js` — switched `Prisma` import to PostgreSQL client.
- `server/src/middleware/auth.js` — updated comment to PostgreSQL.
- `server/src/services/auth.service.js` — switched `Prisma` import to PostgreSQL client; case-insensitive email lookup (`mode: 'insensitive'`) preserving stored display casing.
- `server/src/services/menu.service.js` — populates/queries `nameKey` via `normalizeNameKey()` on create/update/duplicate checks; replaced `CAST(SUM(oi.quantity) AS UNSIGNED)` with `COALESCE(SUM(oi.quantity), 0)::bigint` and quoted camelCase aliases; added `mode: 'insensitive'` to `name` / `description` `contains` searches.
- `server/src/services/billing.service.js` — added `mode: 'insensitive'` on `billNumber` and `referenceNumber` `startsWith` prefix queries.
- `server/src/services/order.service.js` — updated comment to PostgreSQL.
- `server/src/services/table.service.js` — updated comment to PostgreSQL partial unique index.
- `server/src/utils/billing.js` — updated JSDoc `Prisma.Decimal` import paths.
- `server/src/server.js` — updated startup log messages from MySQL to PostgreSQL.
- `server/prisma/seed.js` — switched to PostgreSQL client, populates `nameKey`, refuses to run when `NODE_ENV=production` unless `ALLOW_PRODUCTION_SEED=true`.
- `server/prisma/seedInventory.js` — switched to PostgreSQL client, `SELECT current_database()`, case-insensitive name lookups.
- `client/src/pages/OwnerDashboardPage.jsx` — updated loading text from MySQL to PostgreSQL.

### Updated Tests, Build, CI & Deployment Config
- `server/tests/phase1-schema.test.js` — checks `pg_indexes` for `table_sessions_active_table_id_key` partial unique index and PG FK error code `23503`.
- `server/tests/security.test.js` — validates `POSTGRES_DATABASE_URL` and production TLS enforcement; scans responses for PostgreSQL SQL error patterns.
- `server/tests/auth.test.js`, `server/tests/owner.test.js` — updated comments from MySQL to PostgreSQL.
- `server/package.json` — updated Prisma scripts to target `prisma-postgresql/schema.prisma`, added `db:migrate:from-mysql` and `db:verify-migration`.
- `server/Dockerfile` — copies/generates `prisma-postgresql` and ships `generated/postgresql` in runtime stage.
- `.github/workflows/ci.yml` — switched CI database service from `mysql:8.0` to `postgres:17`, applies `initial-schema.sql` + `custom-constraints.sql`, runs `prisma:seed`, `phase1-schema.test.js`, `npm test`, and scans `client/dist/` for `POSTGRES_DATABASE_URL|DATABASE_URL|postgresql://|mysql://`.
- `render.yaml.example` — switched to `POSTGRES_DATABASE_URL` and PostgreSQL Prisma generate command.
- `server/.env.example` — documented Supabase PostgreSQL pooler URL with `?sslmode=require`.

> **Note:** `@prisma/client` remains in `server/package.json` temporarily solely so the historical migration/verification scripts (`scripts/migrate-mysql-to-postgres.js`, `scripts/verify-migration.js`) can read the MySQL source database. No runtime file in `server/src/` imports `@prisma/client`.

---

## 6. Row Count & Sequence Reconciliation

Verified via `node scripts/verify-migration.js` (exit code `0`):

| Table | MySQL Source | PostgreSQL Target | Status | Max ID | Sequence `last_value` | `is_called` |
|---|---:|---:|---|---:|---:|---|
| `attendance` | 363 | 363 | OK | 383 | 383 | `true` |
| `audit_logs` | 389 | 389 | OK | 2370 | 2370 | `true` |
| `bills` | 398 | 398 | OK | 410 | 410 | `true` |
| `categories` | 8 | 8 | OK | 48 | 49 | `true` |
| `dining_tables` | 13 | 13 | OK | 31 | 31 | `true` |
| `feedback` | 166 | 166 | OK | 170 | 170 | `true` |
| `ingredients` | 0 | 0 | OK | 0 | 1 | `false` |
| `menu_items` | 35 | 35 | OK | 122 | 122 | `true` |
| `order_items` | 1,408 | 1,408 | OK | 1498 | 1498 | `true` |
| `orders` | 478 | 478 | OK | 551 | 551 | `true` |
| `payments` | 386 | 386 | OK | 397 | 397 | `true` |
| `purchases` | 0 | 0 | OK | 0 | 1 | `false` |
| `recipe_items` | 0 | 0 | OK | 0 | 1 | `false` |
| `refresh_tokens` | 183 | **0** | Excluded (intended) | 0 | 1 | `false` |
| `settings` | 1 | 1 | OK | 1 | 1 | `true` |
| `stock_movements` | 0 | 0 | OK | 0 | 1 | `false` |
| `suppliers` | 0 | 0 | OK | 0 | 1 | `false` |
| `table_sessions` | 406 | 406 | OK | 482 | 484 | `true` |
| `users` | 9 | 9 | OK | 149 | 150 | `true` |
| **TOTAL** | **4,243** | **4,060** | **EXACT MATCH** | — | — | — |

*(Note: `categories`, `table_sessions`, and `users` sequence values incremented by 1–2 during the rolled-back uniqueness constraint probes in `verify-migration.js` — PostgreSQL sequences are non-transactional by design, so next inserts remain strictly above `MAX(id)` with zero collision risk.)*

---

## 7. Financial Reconciliation

| Metric | MySQL Source | Supabase PostgreSQL Target | Variance |
|---|---:|---:|---:|
| Paid bills count | 386 | 386 | 0 |
| Paid subtotal | ₹6,65,742.00 | ₹6,65,742.00 | ₹0.00 |
| Paid discount | ₹4,487.00 | ₹4,487.00 | ₹0.00 |
| Paid service charge | ₹0.00 | ₹0.00 | ₹0.00 |
| Paid CGST | ₹16,532.04 | ₹16,532.04 | ₹0.00 |
| Paid SGST | ₹16,532.04 | ₹16,532.04 | ₹0.00 |
| Paid total | ₹6,94,319.08 | ₹6,94,319.08 | ₹0.00 |
| Cancelled bills count | 12 | 12 | 0 |
| Cancelled total | ₹22,102.56 | ₹22,102.56 | ₹0.00 |
| Payments count | 386 | 386 | 0 |
| Payments amount total | ₹6,94,319.08 | ₹6,94,319.08 | ₹0.00 |
| Payments `amount_received` | ₹3,146.90 | ₹3,146.90 | ₹0.00 |
| Payments `change_returned` | ₹0.00 | ₹0.00 | ₹0.00 |

Row-by-row comparisons also passed identically for:
- `users` (9/9, preserving exact email casing)
- `categories` (8/8, display `name` + normalized `nameKey`)
- `menu_items` (35/35, display `name` + normalized `nameKey` + exact `price`)
- `bills` (398/398, exact `sessionId`, `billNumber`, all monetary columns, `status`)
- `payments` (386/386, exact `billId`, `method`, `amount`, `referenceNumber`, `receivedById`)
- `order_items` (1,408/1,408, exact `orderId`, `menuItemId`, snapshot `name`, `unitPrice`, `taxRate`, `quantity`)
- `table_sessions` (406/406, exact `tableId`, `waiterId`, `status`)

---

## 8. Verification & Test Results

| Check | Result | Notes |
|---|---|---|
| `prisma validate --schema=prisma-postgresql/schema.prisma` | **PASS** | Prisma 6.19.3 |
| `prisma generate --schema=prisma-postgresql/schema.prisma` | **PASS** | Generated to `server/generated/postgresql/` |
| `migrate-mysql-to-postgres.js --dry-run` | **PASS** | Preflight clean, 4,060 rows staged |
| `migrate-mysql-to-postgres.js` (live atomic import) | **PASS** | 4,060 rows inserted, 19 sequences synced, `refresh_tokens=0` |
| `verify-migration.js` (full reconciliation + rollback probes) | **PASS** | Exit code 0; duplicate email case, duplicate category case, and duplicate active session all rejected with `P2002` |
| `node --test tests/security.test.js` | **PASS (8/8)** | Helmet, CORS, JSON/SQLi handling, auth guards, PG env & TLS checks |
| Read-only live Express + service smoke test (16 checks) | **PASS (16/16)** | `/api/health`, public menu/featured/case-insensitive search, `getOwnerAnalytics(12m)`, `getOwnerSettings`, `listAuditLogs`, `getReceptionistDashboard`, `listFeedbackOverview`, `listBillsForStaff`, `getAttendanceOverview`, `listTables`, case-insensitive `#149` email lookup, `startsWith` prefix queries |
| Client production build (`cd client && npm run build`) | **PASS** | Built cleanly in 3.38s (`0` secret pattern hits in `client/dist/`) |
| Supabase Security Advisor (`get_advisors` `security`) | **PASS** | 0 warnings/errors; 19 expected `INFO: rls_enabled_no_policy` |
| Supabase Performance Advisor (`get_advisors` `performance`) | **INFO** | 6 optional covering indexes suggested for user audit FK columns (`attendance_marked_by_fkey`, `bills_generated_by_fkey`, `orders_preparing_by_fkey`, `orders_ready_by_fkey`, `orders_served_by_fkey`, `table_sessions_closed_by_fkey`); no urgent action required at current scale |
| Mutating integration tests (`auth`, `menu`, `tables`, `orders`, `kitchen-waiter`, `billing`, `receptionist`, `owner`, `phase1-schema`) | **NOT RUN against prod Supabase** | Intentionally skipped against the live production Supabase database to avoid inserting/deleting synthetic rows or mutating `settings` / `audit_logs` in production. Configured in `.github/workflows/ci.yml` to run against an ephemeral `postgres:17` container. |

---

## 9. Deployment & Environment Variables

### Required Production Environment Variables (backend)
- `NODE_ENV=production`
- `POSTGRES_DATABASE_URL` — Supabase Session Pooler connection string (port `5432`) with `?sslmode=require` (append `&pgbouncer=true` only if switching to Transaction Pooler port `6543`).
- `JWT_ACCESS_SECRET` (min 32 chars, distinct from refresh secret)
- `JWT_REFRESH_SECRET` (min 32 chars, distinct from access secret)
- `TWO_FACTOR_ENCRYPTION_KEY` (exact 64 hex chars / 32 bytes; back up offline)
- `CLIENT_ORIGIN` (HTTPS non-local frontend URL)
- `CLIENT_ORIGINS` (optional comma-separated additional HTTPS origins)
- `COOKIE_SECURE=true`
- `TRUST_PROXY=1` (when behind Render / Railway / Nginx / Cloudflare)
- `TZ=Asia/Kolkata`

### Production Notes
1. **Local `server/.env` TLS parameter:** Ensure `POSTGRES_DATABASE_URL` in your local `server/.env` (and every deployment environment) ends with `?sslmode=require` (`env.js` strictly enforces this in `NODE_ENV=production`).
2. **Staff re-authentication:** Because `refresh_tokens` was intentionally left empty, all staff users must sign in again after cutover.
3. **Database password encoding:** URL-encode any special characters in the Supabase database password (`@`, `#`, `:`, `/`).

---

## 10. Rollback Plan (Non-Destructive)

Neither the local MySQL database nor Supabase PostgreSQL was dropped or reset. To roll back application configuration to MySQL temporarily **without overwriting either database**:

1. Restore `server/src/config/db.js`, `server/src/config/env.js`, `server/src/middleware/errorHandler.js`, `server/src/services/auth.service.js`, `server/src/services/menu.service.js`, and `server/src/controllers/health.controller.js` from git (`git checkout` / revert the migration commit).
2. Point the runtime back to `DATABASE_URL` (local MySQL `restaurant_management_system`, which remains intact at 4,243 rows).
3. Run `npx prisma generate --schema=prisma/schema.prisma` to regenerate the MySQL client.
4. Keep Supabase PostgreSQL untouched while diagnosing, and note any writes made to Supabase after cutover would need to be manually reconciled before switching back.

---

## 11. Remaining Manual Steps / Follow-Ups

1. Append `?sslmode=require` to `POSTGRES_DATABASE_URL` in `server/.env` (and verify/configure it in your hosting dashboard for production).
2. Push to GitHub / run `.github/workflows/ci.yml` so the full mutating integration suite (`auth`, `menu`, `tables`, `orders`, `kitchen-waiter`, `billing`, `receptionist`, `owner`, `phase1-schema`, `security`) executes against an ephemeral `postgres:17` database.
3. Verify staff login manually (all 4 active `@spicecourtyard.in` accounts will receive fresh refresh tokens in PostgreSQL).
4. Optional cleanup (only after your explicit sign-off):
   - Add `server/generated/` to `.gitignore` if you prefer generating Prisma Client during build instead of tracking platform-specific binaries.
   - Remove the historical MySQL archive (`server/prisma/`, `@prisma/client`, `scripts/migrate-mysql-to-postgres.js`, `DATABASE_URL`) once production has run cleanly on Supabase PostgreSQL.
   - Optionally add covering indexes for the 6 audit-user foreign keys flagged as `INFO` by Supabase Performance Advisor.
   - Decide whether to retain or archive inactive test users `#145–#148` (keep `#149` because Session `#435` references it).
   - Remove stray empty/untracked file `t-Path .prisma.config.ts` if unneeded.
