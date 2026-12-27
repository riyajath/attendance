---
scope: Product goals, roles, Release 1 scope, non-goals, limits, and scope rules
applies_when: Before scoping work, checking if a capability is in scope, or verifying role permissions
owner_of: Product summary, success measures, roles, NG-001–NG-022, operational limits, and scope rules
---

# Product Overview

> Terminology note: The role named `Manager` in the source PRD is renamed to **`USER`** across these docs per owner update.

## Goals & Finished Product
- **Product:** An installable web app where 3 `USER`s record daily attendance for all employees, with or without internet.
- **Problem:** Attendance kept on paper or in manual spreadsheets contains errors.
- **Finished product (Release 1):** Live web app deployed on a free plan, loaded with the office list, initial employee list, and 3 `USER` accounts, plus developer commands ([developer-commands.md](features/developer-commands.md)). No user guide or setup documents.
- **Success measure:** A `USER` marks 100 employees, including 10 exceptions, in under 2 minutes.

## Users & Roles

| Role | Goal | Can | Cannot |
|---|---|---|---|
| `USER` (3 people; all share one role, no assigned teams) | Keep accurate daily attendance | Mark and correct any employee; manage and upload employees; declare and cancel holidays; view reports; export to Excel | Change status types; create accounts; reset passwords; delete employees or entries |
| `DEV` (Owner, root access) | Build and maintain the system | Code and database access; developer commands (`FR-013`) | Not limited |

100–500 employees are recorded in the app but do not log in or use it.

## Phase 1 Scope
All active Must requirements (`FR-001`–`FR-008`, `FR-010`–`FR-013`) and workflows (`WF-001`–`WF-006`, `WF-008`–`WF-011`). `FR-009` (`WF-007`, manage status types in the app) is dropped — see [005-dev-only-admin-operations.md](../decisions/005-dev-only-admin-operations.md).

## Explicit Non-Goals

| ID | Not included | Reason |
|---|---|---|
| NG-001 | Leave requests and approvals | Only attendance marking is needed |
| NG-002 | Salary or payroll calculation | Only attendance marking is needed |
| NG-003 | Check-in and check-out times, overtime | Only attendance marking is needed |
| NG-004 | GPS, face or fingerprint checks | Only attendance marking is needed |
| NG-005 | Leave balances and accrual | Confirmed (`ASM-001`) |
| NG-006 | Employee logins or self-service | `USER`s mark attendance |
| NG-007 | Import of past attendance records | Only the employee list is uploaded |
| NG-008 | Never-online mode with manual file merging | Sync was chosen |
| NG-009 | App store or native apps | Installable web app is enough |
| NG-010 | Support for iPhone, iPad or Mac | Only Android phones and Windows PCs are used |
| NG-011 | `USER` guide and setup documents | Only the live app is required |
| NG-012 | Status type management by `USER`s | Developer only (`DEC-049`) |
| NG-013 | `USER` account creation or self-signup in the app | Developer only (`DEC-050`) |
| NG-014 | Forgotten password reset in the app | Developer only (`DEC-054`) |
| NG-015 | Reminders to take manual Excel backups | Not required (`DEC-056`) |
| NG-016 | Half day | Deferred (`DEC-024`) — see [backlog.md](backlog.md) |
| NG-017 | Export by day, week, month, date range, office or person | Deferred (`DEC-038`, `DEC-039`) — see [backlog.md](backlog.md) |
| NG-018 | Attendance for future dates | Not allowed (`DEC-032`) |
| NG-019 | Creating or renaming offices in the app, and transfer history | Later version (`DEC-027`) — see [backlog.md](backlog.md) |
| NG-020 | Attendance percentages | Counts only (`DEC-047`) |
| NG-021 | Deleting employees or attendance entries | History must be kept (`DEC-020`, `DEC-031`) |
| NG-022 | Email, SMS or push notifications | Not requested |

## Operational Limits

| Dimension | Limit |
|---|---|
| Platforms, browsers, devices | Android phones (Chrome) and Windows PCs (Chrome or Edge), installable, usable offline |
| Languages and regions | English. One time zone, default `Asia/Kolkata` (UTC+05:30), changeable by `DEV` |
| User roles | `USER` (3 people). `DEV` maintains the system outside the `USER` app |
| Integrations | None. Excel file upload and download only |
| Expected users and data volume | 3 `USER`s; 100–500 employees; up to ~183,000 attendance entries/year (including weekends) |
| Fixed constraints | Every service on a free plan. Excel export required. No fixed deadline. No existing system to migrate |

## Scope Rules
1. Build only listed deliverables and items with an FR (Must or Should) or NFR ID. Nothing else, even if it seems obvious.
2. If wording is unclear, ask. If no answer is available, take the narrower reading and log an open question.
3. Once baselined, changes to PRD §1–10 require an approved entry in §12 that bumps the version.
4. Changes to status codes, roles, or offline sync guarantees need `DEV` Owner approval.
