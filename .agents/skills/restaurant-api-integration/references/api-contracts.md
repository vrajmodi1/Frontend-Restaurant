# Verified Backend API Contracts (Read-Only Reference)

Derived from `server/src/routes/*.routes.js`, `server/src/app.js`, and
`server/src/config/socket.js`. **Do not modify these contracts.**

## Standard Conventions

- **Base URL**: Configured via `VITE_API_BASE_URL` (empty `""` in production
  when proxied by Vercel rewrites `/api/:path*`; `http(s)://<host>:5000` in dev).
- **Socket URL**: Configured via `VITE_SOCKET_URL`.
- **Error Payload**:
  `{ success: false, error: { code: string, message: string, details?: any } }`
- **Staff Auth**: In-memory Bearer JWT (`Authorization: Bearer <token>`),
  HTTP-only `refresh_token` cookie, and `X-CSRF-Token` header on mutating requests.
- **Guest Auth**: Opaque token in `X-Session-Token` header (stored in
  `sessionStorage` scoped by QR token prefix).
- **Idempotency**: `Idempotency-Key` header (+ body `idempotencyKey`) on
  `POST /api/orders/guest` and `POST /api/bills/:billId/pay`.

## REST Endpoints by Module

- **Health**: `GET /api/health`
- **Auth (`/api/auth`)**:
  - `GET /csrf`, `POST /login`, `POST /2fa/verify-login`, `POST /refresh`,
    `POST /logout`, `GET /me`
  - `POST /2fa/setup`, `POST /2fa/enable`, `POST /2fa/disable` (`OWNER`, `RECEPTIONIST`)
- **Menu (`/api/menu`)**:
  - Public: `GET /public/restaurant`, `GET /public/categories`,
    `GET /public/featured`, `GET /public/items`
  - Staff: `GET/POST /categories`, `GET/PATCH /categories/:id`,
    `PATCH /categories/:id/status`
  - Staff: `GET/POST /items`, `GET/PATCH /items/:id`,
    `PATCH /items/:id/availability`, `PATCH /items/:id/status`
- **Tables (`/api/tables`)**:
  - `GET /waiters/eligible`, `GET /qr/download-all`, `GET/POST /`, `GET/PATCH /:id`,
    `PATCH /:id/status`, `GET /:id/qr`, `GET /:id/qr/download`,
    `POST /:id/qr/regenerate`
- **Sessions (`/api/sessions`)**:
  - Guest: `GET /qr/:qrToken`, `POST /open`, `GET /current`,
    `POST /current/call-waiter`, `POST /current/request-bill`
  - Staff: `POST /:id/assign-waiter`, `POST /:id/transfer`, `POST /:id/close`
- **Orders (`/api/orders`)**:
  - Guest: `GET /guest/menu`, `GET /guest/menu/items`, `POST /guest`,
    `GET /guest`, `GET /guest/:id`, `POST /guest/:id/cancel`
  - Staff Approval: `GET /pending`, `POST /:id/approve`, `POST /:id/reject`,
    `POST /:id/cancel`
  - Kitchen (`CHEF`): `GET /kitchen`, `POST /:id/start-preparing`, `POST /:id/mark-ready`
  - Waiter (`WAITER`): `GET /waiter`, `POST /:id/mark-served`
- **Billing (`/api/bills`)**:
  - Guest: `GET /guest`, `POST /guest/service-charge`, `GET /guest/receipt`
  - Staff: `GET /`, `GET /:id`, `GET /:id/receipt`,
    `POST /session/:sessionId/generate`, `POST /:billId/pay`
- **Feedback (`/api/feedback`)**: `POST /guest`, `GET /`
- **Attendance (`/api/attendance`)**:
  - `GET /today`, `GET /summary`, `GET /`, `POST /`, `POST /check-in`,
    `POST /check-out`, `PATCH /:id/correct`
- **Receptionist (`/api/receptionist`)**: `GET /dashboard`
- **Owner (`/api/owner`)**:
  - `GET /dashboard`, `GET /analytics`, `GET /reports/:type`,
    `GET/PATCH /settings`, `GET /audit-logs`

## Socket.IO Events

- **Auth errors**: `AUTH_REQUIRED`, `UNAUTHORIZED`, `SESSION_REVOKED`, `SESSION_INVALID`
- **Events**: `table:status`, `session:created`, `session:closed`,
  `session:transferred`, `waiter:assigned`, `waiter:assignment_pending`,
  `waiter:call`, `order:created`, `order:approved`, `order:status_changed`,
  `order:ready`, `order:cancelled`, `menu:availability`, `bill:requested`,
  `bill:generated`, `payment:received`, `bill:paid`, `feedback:submitted`,
  `attendance:updated`
