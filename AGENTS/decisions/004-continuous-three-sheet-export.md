---
scope: ADR for replacing filtered exports with one continuous 3-sheet Excel history workbook
applies_when: When considering changes to Excel export sheets, filters, or file structure
owner_of: Rationale for 3-sheet continuous export superseding DEC-023 (DEC-037–DEC-039, DEC-046)
---

# ADR-004: Continuous 3-Sheet Excel Export

- **Status:** Accepted (supersedes `DEC-023`)
- **PRD References:** `DEC-023`, `DEC-037`, `DEC-038`, `DEC-039`, `DEC-046`, `NG-017`, `RSK-003`

## Decision
Deliver a single 3-sheet Excel workbook (`Attendance History`, `Summary Totals` with `COUNTIF`, `Status Reference`) covering the entire employee list from the go-live date to today, generated on the device.

## Context & Trade-offs
- **Superseded decision:** `DEC-023` originally proposed export by day, week, month, or custom period.
- **Trade-off:** Simplifies Phase 1 to one complete export workbook and defers filtered exports (`NG-017`), while increasing annual export size (`RSK-003`) — mitigated by client-side generation and yearly free-limit checks.
- **Amendment (owner request):** Added Sheet 3 — `Day Summary` (status-wise employee counts for the export end date using `COUNTIF`/`COUNTBLANK`, including `0` counts and a `TOTAL` row) before `Status Reference` (now Sheet 4). Later expanded with client-side export options (date range, office, designation, inactive, hide `0` counts, sheet checkboxes) and a quick `Today's Summary` standalone download button. See [export-attendance-excel.md](../product/features/export-attendance-excel.md).
