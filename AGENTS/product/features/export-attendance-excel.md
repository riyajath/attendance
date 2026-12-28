---
scope: Full-history 4-sheet Excel workbook export and offline PARTIAL export (FR-008, WF-006)
applies_when: When implementing or testing attendance export layout, formulas, or offline export warnings
owner_of: FR-008 workbook structure, offline PARTIAL rules, and acceptance criteria
---

# Export Attendance History to Excel (`FR-008`)

- **Workflow:** `WF-006` (Export attendance history)
- **Depends on:** [mark-attendance.md](mark-attendance.md) (`FR-002`), [manage-employees.md](manage-employees.md) (`FR-006`)
- **Not included:** Filtered exports by day, week, month, date range, office, or person (`NG-017`).
- **Verify by:** Automated test and manual check in Excel.

## Behavior
A `USER` selects **Export** to download a single 4-sheet workbook containing the entire employee list and attendance history from the go-live date to today. If there are no records, the app states so and creates no file.

## Workbook Structure
- **File names:** Full export `attendance-history-YYYY-MM-DD.xlsx`; offline `PARTIAL` export `attendance-history-YYYY-MM-DD-PARTIAL.xlsx` (local export date).
- **Sheet 1 — `Attendance History`:**
  - Columns: `S.No`, `Name`, `Designation`, `Office`, followed by one column per calendar date formatted `DD-MMM-YYYY` from the go-live date to today. *(Employee Code hidden per owner request.)*
  - Cells contain the status code or `HOLIDAY`. `Not Marked` is blank. Dates when the employee was not listed show `"-"`.
  - Vacant posts appear in a separate block below employees, with no date values.
- **Sheet 2 — `Summary Totals`:**
  - Same four leading columns (`S.No`, `Name`, `Designation`, `Office`).
  - One formula column (`COUNTIF`) per status code and `HOLIDAY`.
  - `Working Days Marked` column — defined in [mark-attendance.md](mark-attendance.md#working-days-marked-derived-metric).
  - Final row with column totals and total number of employees, excluding vacant posts.
- **Sheet 3 — `Day Summary`:**
  - Title row with the export end date (`DD-MMM-YYYY`, marked `PARTIAL` when offline).
  - Shows `"Today is Holiday!"` (with affected office names if only some offices) on row 2 when the export end date is a weekend or declared holiday.
  - Columns: `Code`, `Status`, `Employee Count`.
  - One formula row (`COUNTIF` referencing the export end date column on `Attendance History`) per status code excluding `HOLIDAY` (including `0` counts), plus `Not Marked` (`COUNTBLANK`), excluding vacant posts and unlisted employees (`"-"`).
  - Final `TOTAL` row with a `SUM` formula over all displayed rows.
- **Sheet 4 — `Status Reference`:**
  - Every status code with its full name ([mark-attendance.md](mark-attendance.md#status-codes-canonical-list)), plus `V`, `HOLIDAY`, and blank (`Not Marked`).

## Offline Behavior
- Warns the `USER` before download that data may be missing.
- Includes only dates currently held on the device ([offline-use-and-sync.md](offline-use-and-sync.md)).
- Marks the export as `PARTIAL` both in the file name (`-PARTIAL.xlsx`) and in a banner row on Sheet 1.

## Acceptance Criteria
- Given test data of 3 employees over 7 days, when exported, then the column order, codes, and totals match a hand count.
- Given an employee deactivated on 10-Dec, when exported, then cells from 10-Dec onward show `"-"` and earlier values remain.
- Given no records, when Export is selected, then the app says so and creates no file.
- Given no internet, when Export is selected, then a missing-data warning shows before download and the file is marked `PARTIAL`.
