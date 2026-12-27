---
scope: Hono 5.0 HTTP endpoints, payloads, error codes, auth/PBKDF2 protocol, sync/retry, and Cron Trigger
applies_when: When designing or implementing Hono/Worker endpoints, client-server sync, auth middleware, or Cron Triggers
owner_of: Operation catalog (PRD §7.1), HTTP/JSON/error contracts, auth transport, clock-offset/retry specs, and Cloudflare dependency
---

# API Contracts

Stack (`Hono 5.0` on Cloudflare Workers, `Cron Trigger`, client-side `PBKDF2-SHA256` & `SheetJS CE 0.20.x`) and NFR guardrails live in [constitution.md](constitution.md). Table schemas live in [data-model.md](data-model.md). Detailed behavioral rules live in the linked feature files — do not duplicate them here.

## Auth, Session & Password Protocol (`CR-013`, `NFR-002`)
- **Session cookie:** `HttpOnly; Secure; SameSite=Lax; Path=/` holding an opaque 32-byte random token; DB stores only `SHA-256(token)`.
- **CSRF protection:** `SameSite=Lax` + JSON `Content-Type: application/json` + strict `Origin` header check on all mutating routes.
- **Sliding renewal:** Authenticated online requests extend `expires_at` to `now + 30 days` when remaining lifetime `< 29 days`.
- **Client-side PBKDF2-SHA256 handshake:**
  1. `POST /api/auth/challenge` with `{ username }` → `{ salt, iterations: 600000 }` (unknown/disabled accounts return a deterministic HMAC-derived decoy salt via a Worker secret so account existence is not leaked).
  2. Device computes `digest = PBKDF2-SHA256(password, salt, 600000, 32 bytes)` (base64url) using Web Crypto.
  3. `POST /api/auth/login` with `{ username, digest }` → constant-time compare against `SHA-256(server_salt || digest)` (< 1 ms Worker CPU).
- **Access enforcement:** Every non-auth `/api/*` route requires a valid session. Any `USER` request attempting to mutate status types (`/api/status-types`) returns `403 FORBIDDEN_DEV_ONLY` (`FR-009` dropped). Password reset/disable clears `sessions`.

## HTTP Endpoints (`/api/*`, JSON over HTTPS)

| Method & Path | Input | Output | Caller | Serves |
|---|---|---|---|---|
| `POST /api/auth/challenge` | `{ username }` | `{ salt, iterations }` | Public | [sign-in-and-sessions.md](../product/features/sign-in-and-sessions.md) |
| `POST /api/auth/login` | `{ username, digest }` | `{ user, settings, serverNow }` + `Set-Cookie` | Public | [sign-in-and-sessions.md](../product/features/sign-in-and-sessions.md) |
| `POST /api/auth/logout` | Cookie | `{ ok: true }` (clears session & cookie) | `USER` | [sign-in-and-sessions.md](../product/features/sign-in-and-sessions.md) |
| `GET /api/auth/me` | Cookie | `{ user, settings, serverNow }` | `USER` | [sign-in-and-sessions.md](../product/features/sign-in-and-sessions.md) |
| `GET /api/bootstrap?days=30` | Query `days` | `{ offices, statusTypes, employees, listedPeriods, holidays, attendance, settings, serverNow }` | `USER` | [offline-use-and-sync.md](../product/features/offline-use-and-sync.md) |
| `GET /api/attendance?from&to` | `YYYY-MM-DD` range (≤ 60 days/call) | `{ attendance, holidays }` | `USER` | [offline-use-and-sync.md](../product/features/offline-use-and-sync.md), [correct-entries-with-history.md](../product/features/correct-entries-with-history.md) |
| `GET /api/attendance/:code/:date/history` | Path params | `{ history }` | `USER` | [correct-entries-with-history.md](../product/features/correct-entries-with-history.md) |
| `POST /api/sync` | `{ mutations` (≤ 100/call)`, since? }` | `{ serverNow, results[], delta }` | `USER` | `FR-002`–`FR-005` |
| `POST /api/employees` | `{ employeeCode, name?, designation, officeId, status, startDate? }` | `{ employee, listedPeriod }` | `USER` | [manage-employees.md](../product/features/manage-employees.md) |
| `PATCH /api/employees/:code` | Mutable fields / `deactivatedDate` / `reactivateDate` / `isRetired` | `{ employee, listedPeriods }` | `USER` | [manage-employees.md](../product/features/manage-employees.md) |
| `POST /api/employees/upload` | `{ rows` (pre-parsed via SheetJS, ≤ 500)`, uploadDate }` | `{ added, updated }` or `422 { errors[] }` | `USER` | [upload-employees-excel.md](../product/features/upload-employees-excel.md) |
| `POST /api/holidays` | `{ holidayDate, officeIds[], confirmOverride? }` | `{ holidays, affected }` or `409 EXISTING_ENTRIES` | `USER` | [weekly-offs-and-holidays.md](../product/features/weekly-offs-and-holidays.md) |
| `POST /api/holidays/cancel` | `{ holidayDate, officeIds[] }` | `{ holidays, restored }` | `USER` | [weekly-offs-and-holidays.md](../product/features/weekly-offs-and-holidays.md) |
| `GET /api/export-data?cursor=` | Optional cursor (60-day pages) | Raw records + `nextCursor?` for client-side SheetJS build | `USER` | [export-attendance-excel.md](../product/features/export-attendance-excel.md) |
| `GET /api/reports?from&to&designation=&includeInactive=` | Filter params | `{ rows[], totals }` (D1 `GROUP BY`; client computes offline if cached) | `USER` | [reports.md](../product/features/reports.md) |
| Cron Trigger `*/15 * * * *` | Current UTC time | Runs `carry_forward` (`00:00` local) & `cutoff` (`11:00` local) idempotently | System | [automatic-na-cutoff.md](../product/features/automatic-na-cutoff.md), [mark-attendance.md](../product/features/mark-attendance.md#auto-carry-forward-el-ml-uel-na) |
| `FR-013` npm scripts | CLI args | Result / error | `DEV` only | [developer-commands.md](../product/features/developer-commands.md) |

## Sync Payload, Clock Offset & Retry
- **Mutation item:** `{ clientMutationId, employeeCode, workDate, action: 'set'|'bulk_mark'|'clear', statusCode?, reason?, clientEditAt, clockOffsetMs }`.
- **Result item:** `{ clientMutationId, status: 'accepted'|'dropped'|'rejected', code?, message?, entry? }`.
- **Batching:** Client chunks pending edits into ≤ 100 mutations per `POST /api/sync`; server writes via `D1.batch()`.
- **Clock offset:** On `/api/auth/me`, `/api/bootstrap`, and `/api/sync`, record `t0` (send), `serverNow`, `t1` (receive) and save `clockOffsetMs = serverNow - (t0 + t1) / 2` in Dexie `meta.clockOffsetMs`. Server compares `effectiveEditAt = clientEditAt + clockOffsetMs`.
- **Retry & backoff:** Trigger on app mount, `online` event, `visibilitychange` (visible), immediately after local edit when online, and manual retry. Exponential backoff on failure: `5s → 15s → 60s → 5min → 15min` cap (±20% jitter); resets on success or `online`.

## Error Format & Status Codes
- Standard body: `{ error: { code, message, details? } }`.
- HTTP codes: `400` (`VALIDATION_ERROR`, `INVALID_DATE_RANGE`, `WEEKLY_OFF_LOCKED`), `401` (`UNAUTHENTICATED`, `SESSION_EXPIRED`, `INVALID_CREDENTIALS`), `403` (`FORBIDDEN_DEV_ONLY`, `ACCOUNT_DISABLED`), `404` (`NOT_FOUND`), `409` (`DUPLICATE_CODE`, `EXISTING_ENTRIES`), `422` (`UPLOAD_VALIDATION_FAILED`, `EMPLOYEE_NOT_LISTED`), `423` (`ACCOUNT_LOCKED`), `429` (`RATE_LIMITED`), `500` (`INTERNAL_ERROR`).
- Per-item sync rejection codes: `ACCOUNT_DISABLED`, `EMPLOYEE_NOT_LISTED`, `INVALID_DATE`, `UNKNOWN_STATUS`.

## Cron Schedule (Cloudflare Workers Free Plan)
- Single Cron Trigger `*/15 * * * *` (uses 1 of 5 free-plan triggers). Converts UTC to `settings.timezone`, exits in < 1 ms if `job_runs` already records `'ok'` for today's `carry_forward` (≥ `00:00` local) or `cutoff` (≥ `cutoff_time` local). Automatically retries failed runs every 15 minutes the same day and adapts if `DEV` changes `timezone` or `cutoff_time`.

## Third-Party Services (PRD §7.2)

| Service | Purpose | Owner | Fallback when unavailable |
|---|---|---|---|
| Cloudflare (free plan) | App hosting, Hono Worker server, D1 database, Cron Trigger | `DEV` | Marking continues offline and queues. First sign-in, employee changes, and holiday changes wait. Export and reports use device data only where allowed. |
