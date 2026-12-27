---
scope: Domain entities, D1 SQLite schema, Dexie schema, retention, sensitivity, invariants, and seed inputs
applies_when: When designing database schema, D1 migrations, Dexie storage, or data-validation logic
owner_of: Canonical entity definitions, D1/Dexie schemas, data invariants, retention/sensitivity rules, and Settings defaults
---

# Data Model

For status code definitions, auto carry-forward (`EL`, `ML`, `UEL`, `NA`), and `Working Days Marked`, see [mark-attendance.md](../product/features/mark-attendance.md#status-codes-canonical-list). For employee eligibility and Excel columns, see [manage-employees.md](../product/features/manage-employees.md) and [upload-employees-excel.md](../product/features/upload-employees-excel.md).

## Entities (PRD §6)

| Entity | Key fields | Relationships | Created / edited by | Deletion & retention | Sensitive? |
|---|---|---|---|---|---|
| `Employee or post` | `S.No`, `Employee Code`, `Name`, `Designation`, `Office`, `Status` (`Active`, `Inactive`, `Vacant`), listed periods | Belongs to one `Office`; has many `Attendance entry` rows | `USER`s; `DEV` (first load) | Never deleted; kept indefinitely | Yes (personal) |
| `Office` | `Name` | Has many `Employee or post` and `Holiday` records | `DEV` | Kept | No |
| `Attendance entry` | `Employee Code`, date, status code, source, set by, edit time, optional reason | One per employee per date | `USER`s; System | Never deleted | Yes (includes medical/maternity leave) |
| `Entry history` | `Employee Code`, date, old/new status & source, who, when, reason, action | Belongs to an `Attendance entry` | System | Append-only; never deleted | Yes |
| `Status type` | Code, full name, selectable, auto carry-forward, hidden flag | Used by `Attendance entry` | `DEV` | Hidden, never deleted once used | No |
| `Holiday` | Date, office, cancelled flag | Affects `Attendance entry` | `USER`s | Cancellation is recorded | No |
| `USER account` *(PRD §6: Manager account)* | Username, PBKDF2 salt, server-salted hash, enabled flag, lockout fields, sessions | Author of entries | `DEV` | Disabled, never deleted | Yes |
| `Settings` | Time zone, cutoff time, go-live date | Used by cron jobs & date bounds | `DEV` | Current values kept | No |
| `Pending change` (on device) | Mutation payload, author, queued/edit times | Becomes an `Attendance entry` after sync | App | Removed from queue once server confirms | Yes |

## Defaults & Seed Inputs
- **Settings defaults:** `timezone = 'Asia/Kolkata'`, `cutoff_time = '11:00'` local time.
- **Settings change semantics:** Changes apply forward only — existing `attendance_entries` and `entry_history` are never rewritten or deleted.
- **Seed folder:** `/seed/` holds the initial office list and employee Excel file (never committed if containing real staff data).
- `[NEEDS CLARIFICATION: External go-live inputs — supply the actual office master list, initial employee file, 3 USER usernames, go-live date, and Cloudflare account (OQ-010).]`

## D1 (SQLite) Schema
- **`offices`:** `id INTEGER PRIMARY KEY AUTOINCREMENT`, `name TEXT NOT NULL UNIQUE`, `created_at TEXT NOT NULL`.
- **`status_types`:** `code TEXT PRIMARY KEY`, `full_name TEXT NOT NULL`, `is_selectable INTEGER NOT NULL DEFAULT 1`, `auto_carry_forward INTEGER NOT NULL DEFAULT 0`, `is_hidden INTEGER NOT NULL DEFAULT 0`, `sort_order INTEGER NOT NULL`.
- **`employees`:** `employee_code TEXT PRIMARY KEY`, `sno INTEGER NOT NULL`, `name TEXT`, `designation TEXT NOT NULL`, `office_id INTEGER NOT NULL REFERENCES offices(id)`, `status TEXT NOT NULL CHECK(status IN ('Active','Inactive','Vacant'))`, `is_retired INTEGER NOT NULL DEFAULT 0`, `updated_at TEXT NOT NULL`. Index: `idx_employees_office_sno (office_id, sno)`.
- **`employee_listed_periods`:** `id INTEGER PRIMARY KEY AUTOINCREMENT`, `employee_code TEXT NOT NULL REFERENCES employees(employee_code)`, `start_date TEXT NOT NULL` (`YYYY-MM-DD`, inclusive), `deactivated_date TEXT` (`YYYY-MM-DD`, exclusive — first unlisted day; `NULL` = active). Index: `idx_listed_emp_start (employee_code, start_date)`. Models multiple inactive gaps.
- **`holidays`:** `id INTEGER PRIMARY KEY AUTOINCREMENT`, `holiday_date TEXT NOT NULL`, `office_id INTEGER NOT NULL REFERENCES offices(id)`, `is_cancelled INTEGER NOT NULL DEFAULT 0`, `declared_by INTEGER REFERENCES users(id)`, `declared_at TEXT NOT NULL`, `cancelled_by INTEGER REFERENCES users(id)`, `cancelled_at TEXT`, `UNIQUE (holiday_date, office_id)`.
- **`attendance_entries`:** `employee_code TEXT NOT NULL REFERENCES employees(employee_code)`, `work_date TEXT NOT NULL` (`YYYY-MM-DD`), `status_code TEXT NOT NULL REFERENCES status_types(code)`, `source TEXT NOT NULL CHECK(source IN ('user','system_cutoff','system_carry_forward','system_holiday'))`, `set_by INTEGER REFERENCES users(id)` (`NULL` for system sources), `client_edit_at TEXT`, `server_updated_at TEXT NOT NULL`, `reason TEXT`, `PRIMARY KEY (employee_code, work_date)`. Index: `idx_attendance_date (work_date, employee_code)`.
- **`entry_history`:** `id INTEGER PRIMARY KEY AUTOINCREMENT`, `employee_code TEXT NOT NULL REFERENCES employees(employee_code)`, `work_date TEXT NOT NULL`, `old_status TEXT`, `old_source TEXT`, `new_status TEXT`, `new_source TEXT`, `changed_by INTEGER REFERENCES users(id)`, `changed_at TEXT NOT NULL`, `reason TEXT`, `action TEXT NOT NULL CHECK(action IN ('set','bulk_mark','clear','cutoff','carry_forward','holiday_declare','holiday_cancel','conflict_override'))`. Index: `idx_history_entry (employee_code, work_date, id)`.
- **`users`:** `id INTEGER PRIMARY KEY AUTOINCREMENT`, `username TEXT NOT NULL UNIQUE`, `password_salt TEXT NOT NULL` (16-byte random hex), `server_salt TEXT NOT NULL` (16-byte random hex), `password_hash TEXT NOT NULL` (`SHA-256(server_salt || client_digest)`), `enabled INTEGER NOT NULL DEFAULT 1`, `failed_attempts INTEGER NOT NULL DEFAULT 0`, `locked_until TEXT`, `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL`.
- **`sessions`:** `token_hash TEXT PRIMARY KEY` (SHA-256 of opaque 32-byte cookie token), `user_id INTEGER NOT NULL REFERENCES users(id)`, `expires_at TEXT NOT NULL`, `created_at TEXT NOT NULL`, `last_seen_at TEXT NOT NULL`. Index: `idx_sessions_user (user_id)`.
- **`settings`:** `key TEXT PRIMARY KEY` (`'timezone'`, `'cutoff_time'`, `'go_live_date'`), `value TEXT NOT NULL`, `updated_at TEXT NOT NULL`.
- **`job_runs`:** `job_name TEXT NOT NULL CHECK(job_name IN ('carry_forward','cutoff'))`, `run_date TEXT NOT NULL` (`YYYY-MM-DD` local), `status TEXT NOT NULL CHECK(status IN ('ok','failed'))`, `ran_at TEXT NOT NULL`, `PRIMARY KEY (job_name, run_date)`.

## Carry-Forward & Holiday Storage Mechanics
- **Carry-forward (`EL`, `ML`, `UEL`, `NA`):** Materialized as `attendance_entries` rows with `source = 'system_carry_forward'`, created idempotently by the `00:00` local-time cron on working days. Clients pre-fill identically on offline day rollover before first sync. Marking a past day to a non-carry status clears/updates subsequent unedited `system_carry_forward` rows and logs `entry_history` (never altering `source = 'user'` rows).
- **Holiday cancellation restore:** Derives the pre-declaration `old_status` / `old_source` directly from the entry's `holiday_declare` row in `entry_history` (no extra snapshot table). For today after cutoff, a restored `NULL` (`Not Marked`) becomes `NA` (`system_cutoff`).

## Dexie 4.4 (IndexedDB) Schema (`db.version(1)`)
- `meta`: `key` (`lastSyncAt`, `clockOffsetMs`, `activeUserId`, `settings`)
- `offices`: `id, name`
- `statusTypes`: `code, is_selectable, is_hidden, sort_order`
- `employees`: `employee_code, office_id, sno, status, designation`
- `listedPeriods`: `++id, employee_code, start_date`
- `holidays`: `[holiday_date+office_id], holiday_date, office_id`
- `attendance`: `[employee_code+work_date], work_date, employee_code, source` (cached last 30 days)
- `pendingQueue`: `client_mutation_id, user_id, employee_code, work_date, queued_at, kind` (scoped to `user_id`)
- `rejectedQueue`: `client_mutation_id, user_id, employee_code, work_date, rejected_at` (kept until dismissed)
- Schema upgrades use versioned `.version(n).stores(...).upgrade(...)` migrations and never wipe `pendingQueue` or `rejectedQueue`.

## Invariants
1. `Employee Code` is unique, permanent, and links all attendance history.
2. At most one active `attendance_entries` row exists per employee per calendar date (from `go_live_date` to today).
3. No hard deletes of employees, attendance entries, entry history, or used status types.
4. Statuses reverted by `Clear` or holiday cancellation are recorded in `entry_history`.
5. Vacant posts (`Vacant` / `VAC-xxx`) are excluded from daily attendance marking and headcount totals; retired vacant posts are never listed or counted.
6. An inactive gap between `deactivated_date` (first unlisted day) and the next `start_date` remains excluded from listing, auto-`NA`, and auto carry-forward.
7. `USER` account reset or disable deletes all rows for that user in `sessions`.
8. Background jobs (`carry_forward` at `00:00`, `cutoff` at `11:00`) record `job_runs` and are idempotent per employee/date.
9. Passwords are stored strictly as `SHA-256(server_salt || client_pbkdf2_digest)` (`CR-013`, [constitution.md](constitution.md)).
