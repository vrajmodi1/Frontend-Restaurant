# Spice Courtyard — Complete Setup, Security & Deployment Guide

> **Database Engine:** **MySQL 8.0.46 ONLY** with Prisma ORM `6.x` (`provider = "mysql"`). PostgreSQL is **not** used anywhere in this repository.

---

## 1. Local Setup

### Prerequisites
- **Node.js** `v20+` (verified on `v24.20.0`) and **npm** `v10+` (verified on `11.19.0`)
- **Git**
- **MySQL Server 8.0** running locally on `localhost:3306`
- **MySQL Workbench 8.0** (recommended for database setup & inspection)

### Step 1: Install Dependencies
```powershell
cd RestaurantManagementSystem/server
npm install

cd ../client
npm install
```

### Step 2: Create MySQL Databases & Least-Privilege User
Open **MySQL Workbench**, connect as your administrative user (`root`), and run:

```sql
CREATE DATABASE IF NOT EXISTS restaurant_management_system
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

CREATE DATABASE IF NOT EXISTS restaurant_management_system_shadow
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

CREATE USER IF NOT EXISTS 'rms_app'@'localhost'
  IDENTIFIED BY 'REPLACE_WITH_YOUR_STRONG_PASSWORD';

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

> **Never** use the MySQL `root` account as the application runtime user in development or production.

### Step 3: Generate Secrets & Configure `server/.env`
Copy `server/.env.example` to `server/.env` (never commit `server/.env`).

Generate cryptographically strong secrets using Node.js:
```powershell
node -e "console.log('JWT_ACCESS_SECRET=' + require('crypto').randomBytes(32).toString('hex'))"
node -e "console.log('JWT_REFRESH_SECRET=' + require('crypto').randomBytes(32).toString('hex'))"
node -e "console.log('TWO_FACTOR_ENCRYPTION_KEY=' + require('crypto').randomBytes(32).toString('hex'))"
```

Configure `DATABASE_URL` and `SHADOW_DATABASE_URL` with your `rms_app` password (URL-encode special characters like `@` → `%40`).

### Step 4: Apply Migrations & Seed Development Data
```powershell
cd server
npm run prisma:validate
npm run prisma:generate
npm run prisma:migrate:deploy
npm run prisma:seed
```
The seed script is **idempotent** — running `npm run prisma:seed` again will not duplicate rows.

### Step 5: Start Backend & Frontend
```powershell
# Terminal 1 — Backend (http://localhost:5000)
cd server
npm run dev

# Terminal 2 — Frontend (http://localhost:5173)
cd client
npm run dev
```

Verify health: `GET http://localhost:5000/api/health`

### Optional: Mobile LAN Testing (Same Wi-Fi)
- Backend binds to `0.0.0.0:5000` and Vite binds to `0.0.0.0:5173`.
- Add your laptop's private Wi-Fi origin (e.g. `http://192.168.x.x:5173`) to `CLIENT_ORIGINS` in `server/.env`.
- Keep MySQL bound to `localhost` (`127.0.0.1`) — do not expose port `3306` to the network.
- Never expose development servers to the public internet.

---

## 2. Development Accounts & 2FA

> **WARNING:** These credentials are **strictly for local development**. Change or deactivate them before going live in production. Passwords are stored exclusively as **Argon2id** hashes.

| Role | Name | Email | Phone | Password (Dev Only) |
| :--- | :--- | :--- | :--- | :--- |
| `OWNER` | Rajeshwar Rao | `owner@spicecourtyard.in` | `9845001001` | `Owner@Spice2026!` |
| `RECEPTIONIST` | Priya Nair | `reception@spicecourtyard.in` | `9845001002` | `Reception@Spice2026!` |
| `CHEF` | Vikramaditya Menon | `chef@spicecourtyard.in` | `9845001003` | `Chef@Spice2026!` |
| `WAITER` | Karthik Gowda | `waiter@spicecourtyard.in` | `9845001004` | `Waiter@Spice2026!` |

### Configuring Two-Factor Authentication (TOTP)
- Supported & recommended for **`OWNER`** and **`RECEPTIONIST`**.
- Log in → open **Security & 2FA** (`/staff/security`) → scan QR code in Google Authenticator / Authy / 1Password → enter 6-digit code → save the **8 single-use recovery codes** offline.
- TOTP secrets are encrypted at rest with **AES-256-GCM** using `TWO_FACTOR_ENCRYPTION_KEY`. Never rotate or lose this key without re-enrolling 2FA users.

### Changing Development Passwords
Generate a new Argon2id hash and update the user row safely:
```powershell
cd server
node -e "import('argon2').then(async ({default: a}) => console.log(await a.hash('YOUR_NEW_STRONG_PASS', { type: a.argon2id, memoryCost: 65536, timeCost: 3, parallelism: 1 })))"
```
Then update `users.password_hash` via MySQL Workbench or a parameterized script, and revoke existing `refresh_tokens` for that user.

---

## 3. Application Workflows

- **Guest (`/t/:qrToken` → `/t/:qrToken/menu`):** Scan table QR → enter name & phone → browse menu (search, veg/non-veg, category, price filters) → cart with notes → first order enters `PENDING_APPROVAL`, subsequent orders after approval enter `WAITING` → live order tracking → `Call Waiter` / `Request Bill` → optional service charge consent → download PDF receipt (after `PAID`) → submit 1–5 star feedback once.
- **Chef (`/staff/kitchen`):** 3-column KDS (`WAITING`, `PREPARING`, `READY`, oldest first) with ticking timers, `Start Preparing`, `Mark Ready`, and live **Sold Out** dish toggles.
- **Waiter (`/staff/waiter`, `/staff/billing`):** View assigned tables only, receive live order/ready/call/bill alerts, approve/reject pending orders, mark `READY` orders `SERVED`, generate bills, collect **CASH** payments with live change preview, close paid tables.
- **Receptionist (`/staff/receptionist`, `/staff/tables`, `/staff/menu`, `/staff/billing`):** Live restaurant overview, table & QR management (individual SVG + ZIP bundle), safe **Move Table** transfers, waiter workload & reassignment, staff **Attendance** (`Check In`, `Check Out`, `Mark Absent`, mandatory-reason `Correct`, history & monthly summary), active order monitoring, billing & read-only feedback chart.
- **Owner (`/staff/owner`):** Exclusive business analytics (`1m`, `3m`, `6m`, `12m` vs previous period, `PAID` bills only), 6 downloadable PDF reports (`revenue`, `monthly-sales`, `dishes`, `busy-hours`, `waiter-performance`, `feedback`), restaurant/tax/service-charge/policy settings (audit-logged; never alters historical bills), and read-only redacted **Audit Logs**.

---

## 4. Production Deployment Guide

### Hosting Options Comparison (India Latency Focus)

| Layer | Recommended Option | Alternatives | Notes |
| :--- | :--- | :--- | :--- |
| **React Frontend** (`client/dist`) | **Vercel** or **Cloudflare Pages** (Free tier, global/Mumbai CDN, automatic HTTPS) | Netlify | Includes `client/vercel.json` & `client/public/_redirects` for SPA routing fallback. |
| **Node.js API + Socket.IO** (`server/`) | **Render** (Singapore region) or **Railway** (Southeast Asia) — supports WebSockets & persistent process | DigitalOcean App Platform / Bengaluru VPS (PM2 + Nginx) | Avoid serverless functions (e.g. Vercel Functions) for Socket.IO because WebSockets require a long-running server. |
| **MySQL 8.0 Database** | **Aiven for MySQL** / **DigitalOcean Managed MySQL (Bengaluru BLR1)** / **AWS RDS MySQL (Mumbai ap-south-1)** | PlanetScale (Vitess/MySQL) | Pick a region in **India (`ap-south-1` / `BLR1`)** or **Singapore** for lowest latency. Require **TLS (`sslaccept=strict`)** & IP allowlisting. |

### Production Environment Variables

**Backend (`server` host dashboard):**
- `NODE_ENV=production` *(enforces fail-fast startup secret validation & hides error details)*
- `HOST=0.0.0.0`
- `PORT=5000` *(or host-assigned `$PORT`)*
- `TZ=Asia/Kolkata`
- `TRUST_PROXY=1` *(required behind Render/Railway/Nginx/Cloudflare HTTPS proxies)*
- `COOKIE_SECURE=true` *(mandatory over HTTPS)*
- `CLIENT_ORIGIN=https://your-frontend.example`
- `CLIENT_ORIGINS=https://your-frontend.example`
- `DATABASE_URL=mysql://rms_app:URL_ENCODED_PASSWORD@db-host:3306/restaurant_management_system?sslaccept=strict`
- `JWT_ACCESS_SECRET` *(64 random hex chars — distinct from refresh secret)*
- `JWT_REFRESH_SECRET` *(64 random hex chars — distinct from access secret)*
- `TWO_FACTOR_ENCRYPTION_KEY` *(exact 64 hex chars = 32 bytes)*
- `JWT_ISSUER=spice-courtyard-api`
- `JWT_AUDIENCE=spice-courtyard-staff`
- `JWT_ACCESS_EXPIRES_IN=15m`
- `JWT_REFRESH_EXPIRES_IN=7d`
- `IDLE_TIMEOUT_MINUTES=30`
- `MAX_FAILED_LOGIN_ATTEMPTS=5`
- `LOCKOUT_DURATION_MINUTES=15`
- `LOGIN_RATE_LIMIT_WINDOW_MS=900000`
- `LOGIN_RATE_LIMIT_MAX=10`

**Frontend (`client` host dashboard — build-time env):**
- `VITE_API_BASE_URL=https://api.your-domain.example` *(see `client/.env.example`)*

> **Production Cross-Origin Cookie Note:** If frontend (`app.domain.com`) and API (`api.domain.com`) share the same root domain, `SameSite=Strict` works cleanly. If hosted on completely different domains (e.g. `*.vercel.app` + `*.onrender.com`), configure custom subdomains under one root domain (`app.yourrestaurant.in` + `api.yourrestaurant.in`) so strict cookies are delivered reliably.

### Production Build & Migration Steps
```powershell
# 1. Build frontend
cd client
npm ci
npm run build

# 2. Deploy backend
cd ../server
npm ci
npx prisma generate
npx prisma migrate deploy   # NEVER run `migrate dev` or `db push` in production
npm start
```
Verify:
- `GET https://api.your-domain.example/api/health` → `{ "status": "ok", "database": { "connected": true } }`

---

## 5. MySQL Backup & Recovery Procedure

### Create a Safe Backup (Never Log Passwords)
Use a temporary MySQL option file (`--defaults-extra-file`) so passwords never appear on the command line or process list:
```powershell
mysqldump --defaults-extra-file=C:\secure\rms_dump.cnf `
  --single-transaction --no-tablespaces --triggers --skip-add-locks `
  --set-gtid-purged=OFF --default-character-set=utf8mb4 `
  --result-file=backup_YYYYMMDD.sql restaurant_management_system
```
> `--skip-add-locks` allows restoring the dump cleanly with a least-privilege application account that lacks the `LOCK TABLES` privilege (consistent InnoDB snapshots come from `--single-transaction`).

### Encrypt & Store Backups Off-Site
- Compress and encrypt backups (e.g., `7z a -p -mhe=on backup.7z backup.sql` or `age` / `gpg`) before uploading to encrypted private object storage (S3/Backblaze/Google Drive restricted folder).
- Retain daily backups for 30 days and monthly backups for 1+ year (for Indian GST audit compliance).

### Restore Into a Separate Test Database (Safe Verification)
**Never** overwrite the live database when testing a restore:
```powershell
mysql --defaults-extra-file=C:\secure\rms_dump.cnf `
  --default-character-set=utf8mb4 `
  restaurant_management_system_restore_test < backup_YYYYMMDD.sql
```
Then verify:
1. All 15 tables exist (`SHOW TABLES;`).
2. `table_sessions.active_table_id` (`VIRTUAL GENERATED`) and `table_sessions_active_table_id_key` exist.
3. Row counts for `users`, `dining_tables`, `menu_items`, `orders`, `bills`, `payments`, `feedback`, and `audit_logs` match the live database.

### Scheduled Backups
- **Linux VPS:** Daily `cron` job running `mysqldump` + encryption + upload + exit-code alerting.
- **Managed MySQL (Aiven / DO / RDS):** Enable automated daily snapshots + point-in-time recovery (PITR), and periodically run a manual restore test to a staging instance.

---

## 6. Maintenance & Troubleshooting

### Running All Automated Tests
```powershell
cd server
npm test   # Runs all 9 suites (Phases 2–10) sequentially
```

### Prisma Migration Drift Warning (MySQL Generated Column)
Because Prisma `6.x` cannot express MySQL `VIRTUAL GENERATED` columns in `schema.prisma`, always review generated migration SQL before applying: **never** drop `table_sessions.active_table_id` or `table_sessions_active_table_id_key`. Prefer `npx prisma migrate deploy` for applying reviewed migrations.

### Known Dependency Advisory Note
`server` `npm audit --omit=dev` reports transitive advisories (`deepmerge-ts`, `effect`) inside the `prisma` CLI / `@prisma/config` package. Resolving them via `npm audit fix --force` would force a breaking major upgrade to Prisma `8.x`; do **not** run `--force` blindly without full compatibility testing. `client/` has `0` runtime vulnerabilities.

### Common Errors
- **`P1001 Can't reach database server`:** Verify MySQL80 service is running (`localhost:3306`) and `DATABASE_URL` credentials match.
- **`EPERM` on `prisma generate` (Windows):** Stop running `node src/server.js` / `nodemon` first so the Prisma query engine DLL isn't locked.
- **`CORS` / `CSRF_ORIGIN_MISMATCH`:** Confirm the exact browser origin (scheme + host + port) is listed in `CLIENT_ORIGIN` or `CLIENT_ORIGINS`.
- **`Refusing to start in production`:** One or more required secrets are missing, weak, duplicated, or still contain placeholders — see Section 4.

---

## 7. Pre-Launch Production Go-Live Checklist

### A. HTTPS Subdomain & DNS Setup (Required for `SameSite=Strict` Cookies)
Host both apps under **one root domain** so HTTP-only refresh cookies work reliably across every browser (including Safari and Android Chrome):
- **Frontend:** `https://app.<your-domain>` → CNAME to Vercel / Cloudflare Pages (`client/vercel.json` & `client/public/_redirects` included).
- **Backend + Socket.IO:** `https://api.<your-domain>` → CNAME / A record to persistent Node.js host (`server/Dockerfile` or `render.yaml.example`).
- Set `CLIENT_ORIGIN=https://app.<your-domain>`, `CLIENT_ORIGINS=https://app.<your-domain>`, `VITE_API_BASE_URL=https://api.<your-domain>`, `COOKIE_SECURE=true`, and `TRUST_PROXY=1`.

### B. Feature Compatibility Review (Socket.IO, PDFKit & Prisma Migrations)
- **Socket.IO:** Works on any **persistent** Node.js process (`server/Dockerfile`, Render Web Service, Railway, or VPS + Nginx with `Upgrade` / `Connection: upgrade` WebSocket headers). Do **not** deploy `server/` on serverless functions (Vercel Functions / AWS Lambda). If scaling to multiple backend instances later, add a Redis Socket.IO adapter.
- **PDFKit PDF Generation (Receipts & Owner Reports):** Generates PDFs strictly in memory (`Buffer.concat`) and streams them over HTTP — **no writable disk or temp directory required**, so it works seamlessly on ephemeral container filesystems.
- **Prisma Migrations (`prisma migrate deploy`):** Run as a **release/pre-deploy command** (from CI/CD or host `preDeployCommand`), never inside the runtime container startup loop. The `server/Dockerfile` installs `openssl` + `ca-certificates` for Prisma engines & MySQL TLS.

### C. Replace Demo Identifiers & Seed Credentials Before Serving Real Guests
1. **Replace Demo GSTIN, FSSAI, Contact Email & Phone** via Owner Settings (`/staff/owner` → Settings).
2. **Remove the `(DEMO)` suffix** from `server/src/utils/receiptPdf.js` (lines adding `(DEMO)` next to `GSTIN:` and `FSSAI:`) **only after** real business registration numbers are entered.
3. **Replace/Deactivate all 4 development `@spicecourtyard.in` seed passwords** using fresh Argon2id hashes, and enrol **2FA** on all production `OWNER` and `RECEPTIONIST` accounts.
4. **Regenerate Table QR Codes** from `/staff/tables` after `CLIENT_ORIGIN` points to `https://app.<your-domain>` so printed cards encode the live HTTPS URL.
5. **Local Laptop Hardening:** Add `bind-address=127.0.0.1` in `C:\ProgramData\MySQL\MySQL Server 8.0\my.ini` and remove/restrict inbound Windows Firewall rules for ports `3306` / `33060` on `Any`/`Public` profiles.
