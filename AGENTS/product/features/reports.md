---
scope: In-app attendance summary reports with period, designation, and inactive filters (FR-011, WF-009)
applies_when: When implementing or testing the Reports screen or report filter/aggregation logic
owner_of: FR-011 and WF-009 behavior, filter defaults, and acceptance criteria
---

# Reports (`FR-011`)

- **Workflow:** `WF-009` (View reports)
- **Depends on:** [mark-attendance.md](mark-attendance.md) (`FR-002`), [manage-employees.md](manage-employees.md) (`FR-006`)
- **Not included:** Charts, percentages (`NG-020`), report download (use [export-attendance-excel.md](export-attendance-excel.md)).
- **Verify by:** Automated test and browser walkthrough.

## Behavior
- **Employee Summary (default):** Displays per-employee integer counts for each status code and total marked working days ([mark-attendance.md](mark-attendance.md#working-days-marked-derived-metric)).
- **Day Summary:** Displays status-wise integer employee counts for a chosen date (defaults to today; allowed range: go-live date to today) across selectable status codes (including `0` counts, excluding `HOLIDAY`), with a `Total` row at the bottom. If the selected date is a weekend or declared holiday, a message box states `"Today is Holiday!"` (with affected office names when only some offices have a declared holiday). Reuses the existing single-day report query (`from = date, to = date`) and respects the designation and `Include Inactive` filters.

## Rules and Limits
- **Periods:** Default is **Current Month**; options include **All Time** (starting at the go-live date) and **Custom Date Range**.
- **Validation:** An end date before the start date is rejected with an error.
- **Filters:** By designation. Shows **Active** employees only unless **Include Inactive** is enabled.
- **Values:** Whole numbers only; no percentages.
- **Empty state:** If no records exist for the chosen period, the app says there are none.
- **Offline:** If the chosen period requires dates not held on the device ([offline-use-and-sync.md](offline-use-and-sync.md)), the app says a connection is needed.

## Acceptance Criteria
- Given known test data, when Reports opens, then current-month counts match a hand count.
- Given a designation filter, when applied, then only that designation shows.
- Given an end date before the start date, when submitted, then an error shows.
- Given no internet and a period not fully on the device, when chosen, then the app says a connection is needed.
- Given no records for the period, when chosen, then the app says there are none.
