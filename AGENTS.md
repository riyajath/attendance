# Employee Attendance — Agent Router

Source PRD: [Employee Attendance PRD.md](Employee%20Attendance%20PRD.md) (v1.1, updated with `CR-013`; kept untouched). Plus owner spec updates: role renamed to `USER` (formerly Manager), and auto carry-forward for `EL`, `ML`, `UEL`, `NA`.

## Start Here
- Active Phase 1 checklist: [tasks.md](tasks.md)
- Non-negotiable guardrails, stack (`CR-013`), NFRs, and boundaries: [AGENTS/arch/constitution.md](AGENTS/arch/constitution.md)
- Product goals, roles, scope, and non-goals: [AGENTS/product/overview.md](AGENTS/product/overview.md)

## Feature Specs (Phase 1 — behavior & acceptance criteria)
- Sign in & sessions (`FR-001`): [AGENTS/product/features/sign-in-and-sessions.md](AGENTS/product/features/sign-in-and-sessions.md)
- Mark attendance, status codes & carry-forward (`FR-002`): [AGENTS/product/features/mark-attendance.md](AGENTS/product/features/mark-attendance.md)
- Mark All Present (`FR-003`): [AGENTS/product/features/mark-all-present.md](AGENTS/product/features/mark-all-present.md)
- Offline use & sync (`FR-004`): [AGENTS/product/features/offline-use-and-sync.md](AGENTS/product/features/offline-use-and-sync.md)
- Correct entries with history (`FR-005`): [AGENTS/product/features/correct-entries-with-history.md](AGENTS/product/features/correct-entries-with-history.md)
- Manage employees (`FR-006`): [AGENTS/product/features/manage-employees.md](AGENTS/product/features/manage-employees.md)
- Upload employee list from Excel (`FR-007`): [AGENTS/product/features/upload-employees-excel.md](AGENTS/product/features/upload-employees-excel.md)
- Export attendance history to Excel (`FR-008`): [AGENTS/product/features/export-attendance-excel.md](AGENTS/product/features/export-attendance-excel.md)
- Weekly offs & holidays (`FR-010`): [AGENTS/product/features/weekly-offs-and-holidays.md](AGENTS/product/features/weekly-offs-and-holidays.md)
- Reports (`FR-011`): [AGENTS/product/features/reports.md](AGENTS/product/features/reports.md)
- Automatic NA at cutoff (`FR-012`): [AGENTS/product/features/automatic-na-cutoff.md](AGENTS/product/features/automatic-na-cutoff.md)
- Developer commands (`FR-013`): [AGENTS/product/features/developer-commands.md](AGENTS/product/features/developer-commands.md)

Deferred items (post-Phase-1): [AGENTS/product/backlog.md](AGENTS/product/backlog.md)

## Architecture & Decisions
- Entities, retention, invariants: [AGENTS/arch/data-model.md](AGENTS/arch/data-model.md)
- Operations, auth, error contracts, external host: [AGENTS/arch/api-contracts.md](AGENTS/arch/api-contracts.md)
- Screens, states, viewport, offline UI flow: [AGENTS/arch/ui-state.md](AGENTS/arch/ui-state.md)
- ADRs (explicit PRD trade-offs):
  - [001-cloudflare-free-plan.md](AGENTS/decisions/001-cloudflare-free-plan.md)
  - [002-database-plus-excel-export.md](AGENTS/decisions/002-database-plus-excel-export.md)
  - [003-offline-sync-and-conflict-policy.md](AGENTS/decisions/003-offline-sync-and-conflict-policy.md)
  - [004-continuous-three-sheet-export.md](AGENTS/decisions/004-continuous-three-sheet-export.md)
  - [005-dev-only-admin-operations.md](AGENTS/decisions/005-dev-only-admin-operations.md)

## Change Tracking
- In-progress deltas: `AGENTS/changes/active/`
- Completed changes: `AGENTS/changes/archive/`

## Working Rules
- **Production safety:** The build is in production — ask permission before taking any action, and propose solutions that do not affect prod.
- Each fact has one owner; follow links instead of copying specs.
- Resolve `[NEEDS CLARIFICATION: ...]` markers with DEV before implementing affected behavior.
- Never build items in `NG-001`–`NG-022` or modify specs to make failing tests pass.
- Commit per requirement ID; run tests before committing; keep secrets and real staff data out of git.
