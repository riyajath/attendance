# Release 1 (Phase 1) Tasks

Build in the order defined in PRD §10.2: **(a)** skeleton, sign-in, offline marking, and sync → **(b)** employees and upload → **(c)** holidays and cutoff → **(d)** history, reports, and export.

> Note: PRD §10.1 specifies creating a separate `progress.json` during implementation to track pass/fail for every FR and NFR ID. Do not create it until implementation starts.

## Before Building (Design Clarifications — All Resolved)
- [x] Finalize language, runtime, frameworks, libraries, password handling, and npm commands (`CR-013`) — see [AGENTS/arch/constitution.md](AGENTS/arch/constitution.md)
- [x] Confirm regulated-organization / India data-residency requirement (`OQ-009`: not regulated; Cloudflare free plan approved) — see [AGENTS/arch/constitution.md](AGENTS/arch/constitution.md) and [AGENTS/decisions/001-cloudflare-free-plan.md](AGENTS/decisions/001-cloudflare-free-plan.md)
- [x] Clarify auto carry-forward rules for `EL`, `ML`, `UEL`, `NA` (working days only, `00:00` local time, skipped by `Mark All Present`, non-carry statuses stop propagation, pre-filled until changed, distinct color highlight with no extra label) — see [AGENTS/product/features/mark-attendance.md](AGENTS/product/features/mark-attendance.md) and [AGENTS/arch/ui-state.md](AGENTS/arch/ui-state.md)
- [x] Rename `FR-013` account npm scripts to `user:add`, `user:reset`, `user:disable` — see [AGENTS/arch/constitution.md](AGENTS/arch/constitution.md)
- [x] Specify HTTP routes, JSON payloads, error codes, PBKDF2 salt handshake, HttpOnly cookie session, clock-offset, sync retry/backoff, and `*/15` Cron Trigger — see [AGENTS/arch/api-contracts.md](AGENTS/arch/api-contracts.md)
- [x] Specify SQL/D1 schema, `employee_listed_periods`, materialized `system_carry_forward` rows, `entry_history` holiday restore, forward-only `settings`, and Dexie 4.4 schema — see [AGENTS/arch/data-model.md](AGENTS/arch/data-model.md)
- [x] Specify client URL routes, responsive nav shell, state management, and PC keyboard shortcuts — see [AGENTS/arch/ui-state.md](AGENTS/arch/ui-state.md)
- [x] Specify Excel export filenames (`attendance-history-YYYY-MM-DD.xlsx` / `-PARTIAL.xlsx`) — see [AGENTS/product/features/export-attendance-excel.md](AGENTS/product/features/export-attendance-excel.md)

## External Inputs Needed Before Go-Live
- [ ] Supply office master list, initial employee Excel file, 3 `USER` usernames, go-live date, and Cloudflare account (`OQ-010`) — see [AGENTS/arch/data-model.md](AGENTS/arch/data-model.md)
- [ ] Agree `DEV` contact/escalation channel for forgotten password resets (`RSK-004`) — see [AGENTS/product/features/sign-in-and-sessions.md](AGENTS/product/features/sign-in-and-sessions.md)

## Stage (a): Skeleton, Sign-In, Offline Marking, and Sync
- [x] Scaffold TypeScript 7.1 + React 19.3 + Vite 8.4 + `vite-plugin-pwa` 2.0 + Hono 5.0 + Wrangler 4 + D1 + Dexie 4.4 + SheetJS CE 0.20.x (vendor tarball) + Vitest 4.1 (`pool` 0.23) + Playwright 1.66, `/seed/` structure, and npm commands — [AGENTS/arch/constitution.md](AGENTS/arch/constitution.md)
- [x] Implement developer account creation, disable, password reset, status config, and settings commands (`FR-013`) — [AGENTS/product/features/developer-commands.md](AGENTS/product/features/developer-commands.md)
- [x] Implement sign-in with PBKDF2 challenge/login (≥ 600,000 rounds client-side + server salted hash), HttpOnly cookie 30-day session renewal, lockout, and offline expiry handling (`FR-001`) — [AGENTS/product/features/sign-in-and-sessions.md](AGENTS/product/features/sign-in-and-sessions.md), [AGENTS/arch/api-contracts.md](AGENTS/arch/api-contracts.md)
- [x] Implement daily attendance marking, status codes, `Clear` action, `00:00` auto carry-forward for `EL`/`ML`/`UEL`/`NA`, and immediate local save (`FR-002`) — [AGENTS/product/features/mark-attendance.md](AGENTS/product/features/mark-attendance.md), [AGENTS/arch/ui-state.md](AGENTS/arch/ui-state.md)
- [x] Implement `Mark All Present` with confirmation, carry-forward skipping, and sync safeguards (`FR-003`) — [AGENTS/product/features/mark-all-present.md](AGENTS/product/features/mark-all-present.md)
- [x] Implement 30-day offline cache, pending queue, >24h stale banner, clock-offset conflict resolution, retry/backoff, and rejected-change display (`FR-004`) — [AGENTS/product/features/offline-use-and-sync.md](AGENTS/product/features/offline-use-and-sync.md), [AGENTS/decisions/003-offline-sync-and-conflict-policy.md](AGENTS/decisions/003-offline-sync-and-conflict-policy.md)
- [ ] Load-test bulk marking, sync, and sign-in with 500 employees within free-plan limits (`RSK-002`, `NFR-006`) — [AGENTS/arch/constitution.md](AGENTS/arch/constitution.md)

## Stage (b): Employees and Excel Upload
- [x] Implement developer commands to load initial office list and employee file (`FR-013`) — [AGENTS/product/features/developer-commands.md](AGENTS/product/features/developer-commands.md), [AGENTS/arch/data-model.md](AGENTS/arch/data-model.md)
- [x] Implement employee and vacant-post CRUD, start/deactivation/reactivation dates, and online-only gating (`FR-006`) — [AGENTS/product/features/manage-employees.md](AGENTS/product/features/manage-employees.md)
- [x] Implement atomic client-side Excel employee upload with upsert and row-level validation errors (`FR-007`) — [AGENTS/product/features/upload-employees-excel.md](AGENTS/product/features/upload-employees-excel.md)

## Stage (c): Holidays and Automatic NA Cutoff
- [x] Implement automatic Sat/Sun holidays and online-only holiday declare/cancel with `entry_history` restore logic (`FR-010`) — [AGENTS/product/features/weekly-offs-and-holidays.md](AGENTS/product/features/weekly-offs-and-holidays.md)
- [x] Implement `*/15 * * * *` Cron Trigger running `00:00` carry-forward pre-fill and `11:00` cutoff `NA` with `job_runs` idempotency and same-day retry (`FR-012`) — [AGENTS/product/features/automatic-na-cutoff.md](AGENTS/product/features/automatic-na-cutoff.md)

## Stage (d): History, Reports, and Excel Export
- [x] Implement entry correction with optional reason, no delete, and entry history view (`FR-005`) — [AGENTS/product/features/correct-entries-with-history.md](AGENTS/product/features/correct-entries-with-history.md)
- [x] Implement Reports screen with period, designation, and Include Inactive filters (server `GROUP BY` online, Dexie offline) (`FR-011`) — [AGENTS/product/features/reports.md](AGENTS/product/features/reports.md)
- [x] Implement 3-sheet client-side Excel export including offline `PARTIAL` mode (`FR-008`) — [AGENTS/product/features/export-attendance-excel.md](AGENTS/product/features/export-attendance-excel.md), [AGENTS/decisions/004-continuous-three-sheet-export.md](AGENTS/decisions/004-continuous-three-sheet-export.md)

## Verification & Definition of Done (PRD §10.2–10.3)
- [ ] Automated tests for every acceptance criterion (`FR-001`–`FR-008`, `FR-010`–`FR-013`, plus `FR-009` refusal checks and auto carry-forward)
- [ ] Timed walkthrough: 100 employees with 10 exceptions in < 2 min; 500-employee office opens from device in <= 3 s; 1-year 500-employee export in <= 60 s (`NFR-001`)
- [ ] Security and privacy checks: HTTPS only, auth enforcement, client PBKDF2-SHA256 + server salted hash, HttpOnly cookie + Origin check, lockout, no trackers, no PII/leave types in logs, no real staff data in repo (`NFR-002`, `NFR-003`)
- [ ] Reliability checks: 500 offline entries survive restart/update; 7-day point-in-time DB restore rehearsal (`NFR-004`)
- [ ] Accessibility checks: >= 4.5:1 contrast, >= 44×44 px touch targets, PC keyboard marking, text status labels (`NFR-005`)
- [ ] Free-plan usage check with simulated 500-employee / 3-`USER` day (`NFR-006`)
- [ ] Two-device offline sync walkthrough completed
- [ ] Confirm every workflow (`WF-001`–`WF-006`, `WF-008`–`WF-011`) works end to end including failure paths
- [ ] Confirm live deployment loaded with office list, employee list, 3 `USER` accounts, and `FR-013` commands (no guide/setup docs)
- [ ] Confirm nothing outside scope (`NG-001`–`NG-022`) was built and `data-model.md`, `api-contracts.md`, and `constitution.md` match implementation
- [ ] Independent review of Phase 1 completed
