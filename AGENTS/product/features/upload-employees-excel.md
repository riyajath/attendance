---
scope: Bulk Excel upload to add and update employees atomically (FR-007, WF-005)
applies_when: When implementing or testing Excel employee import validation and upsert behavior
owner_of: FR-007 Excel upload column spec, upsert rules, error handling, and acceptance criteria
---

# Upload Employee List from Excel (`FR-007`)

- **Workflow:** `WF-005` (Manage employees)
- **Depends on:** [manage-employees.md](manage-employees.md) (`FR-006`)
- **Not included:** Import of past attendance records (`NG-007`).
- **Verify by:** Automated test.

## Behavior
A `USER` uploads an Excel file to add new employees and update existing ones in bulk.

## Rules and Limits
- **Required columns:** `S.No`, `Employee Code`, `Name`, `Designation`, `Office`.
- **Optional column:** `Status`.
- **Matching:** Rows match on `Employee Code`. Employees omitted from the file remain unchanged.
- **Deactivation:** A row newly marked `Inactive` takes the upload date as its deactivation date; an existing deactivation date is never overwritten.
- **Blank values:** A blank `Status` keeps the existing status (`Active` for new rows). `Name` is optional for `Vacant` rows.
- **Validation:** Missing required columns, duplicate `Employee Code`, or unknown `Office` are errors.
- **All-or-nothing:** If any row has an error, nothing is imported and every bad row and reason is listed.
- **Offline:** Requires an internet connection; otherwise shows a message that a connection is needed.

## Acceptance Criteria
- Given a valid 500-row file, when uploaded, then 500 employees appear within 60 seconds.
- Given a second file with 5 new rows, 3 changed rows, and 10 omitted, when uploaded, then 5 are added, 3 updated, and 10 unchanged.
- Given a file with a missing column, duplicate code, or unknown office, when uploaded, then nothing changes and each bad row and reason is listed.
- Given no internet, when an upload is attempted, then the app says a connection is needed.
