---
name: restaurant-api-integration
description: >-
  Use when calling backend endpoints, handling JWT/CSRF/session auth,
  idempotency keys, file downloads, Socket.IO events, or API error states
  in `client/src/`.
---

# Spice Courtyard API & Real-Time Integration

Use this skill whenever adding, debugging, or refactoring REST calls, PDF/QR
downloads, or Socket.IO subscriptions in `client/src/`.

## Hard Safety & Contract Rules

1. **Never modify backend API contracts, auth logic, or response shapes** from
   frontend tasks.
2. **Use the exact environment variables**: `VITE_API_BASE_URL` and
   `VITE_SOCKET_URL` in `client/src/utils/config.js` (always build URLs with
   `apiUrl('/api/...')`, never hardcode `localhost` or production domains).
3. **Never store JWTs in `localStorage` or `sessionStorage`**: Staff access
   tokens stay strictly in memory (`client/src/utils/api.js`) with HTTP-only
   refresh cookies + `X-CSRF-Token` double-submit protection. Guest tokens stay
   scoped per QR in `sessionStorage` and are sent via `X-Session-Token`.

## Request Patterns

1. **Staff Authenticated Calls**: Always use `apiFetch()` and
   `apiDownloadBlob()` from `client/src/utils/api.js` (handles `Authorization`,
   `X-CSRF-Token`, single-flight `navigator.locks` silent refresh on
   `401 TOKEN_EXPIRED`, and CSRF retry on `403 CSRF_INVALID`).
2. **Guest Authenticated Calls**: Migrate raw `fetch(apiUrl(...))` calls in
   `GuestOrderingPage.jsx` and `GuestTableEntryPage.jsx` into a dedicated
   `guestApiFetch()` helper that attaches `X-Session-Token`, parses the standard
   backend error shape (`{ success: false, error: { code, message, details } }`),
   and handles `401` session closure uniformly.
3. **Idempotent Mutations**: Preserve `Idempotency-Key` headers and body keys
   on guest order placement (`POST /api/orders/guest`) and cash payment
   recording (`POST /api/bills/:billId/pay`). Never regenerate the key during a
   retry of the same logical submission; regenerate only after success or cart/amount edits.
4. **Error Normalization**: Always surface `err.message` cleanly in UI alerts;
   map network failures and `503 TRANSACTION_TIMEOUT` / `429` rate-limit errors
   to calm, retryable user messages.

## Endpoint & Socket Reference

Read [api-contracts.md](./references/api-contracts.md) for the complete verified
REST route inventory, headers, and Socket.IO event names.
