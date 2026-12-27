---
scope: Automatic Saturday/Sunday weekly offs and declared/cancelled holidays (FR-010, WF-008)
applies_when: When implementing or testing weekly offs, holiday declaration, or holiday cancellation
owner_of: FR-010 and WF-008 behavior, restore rules, and acceptance criteria
---

# Weekly Offs and Holidays (`FR-010`)

- **Workflow:** `WF-008` (Declare or cancel a holiday)
- **Depends on:** [mark-attendance.md](mark-attendance.md) (`FR-002`)
- **Not included:** Importing public holiday calendars.
- **Verify by:** Automated test and browser walkthrough.

## Behavior
Saturdays and Sundays are holidays automatically. `USER`s can declare and cancel additional holidays for one, several, or all offices, with confirmation.

## Rules and Limits
- A holiday date displays `HOLIDAY` for every eligible employee who has no explicit `USER` entry. Auto carry-forward (`EL`, `ML`, `UEL`, `NA`) applies to working days only and resumes on the next working day ([mark-attendance.md](mark-attendance.md#auto-carry-forward-el-ml-uel-na)).
- Declared holidays apply to any date from the go-live date onward, **including future dates**.
- Declaring a holiday when `USER` entries already exist shows a warning; existing `USER` entries are kept and remaining eligible employees show `HOLIDAY`.
- **Cancelling** a declared holiday restores what each system `HOLIDAY` entry held before the declaration. For today after the cutoff, `Not Marked` becomes `NA` ([automatic-na-cutoff.md](automatic-na-cutoff.md)). `USER` entries are unchanged.
- Saturdays and Sundays cannot be cancelled.
- **Offline:** Declaring or cancelling a holiday requires an internet connection; otherwise shows a message that a connection is needed.

## Acceptance Criteria
- Given a Saturday, when an office is opened, then eligible employees without a `USER` entry show `HOLIDAY`.
- Given a holiday declared for one office, when another office is opened, then it is unaffected.
- Given 5 `USER` entries on a date, when it is declared a holiday, then a warning shows, the 5 are kept, and the rest show `HOLIDAY`.
- Given a past date with `NA` entries that was declared a holiday, when cancelled, then those entries show `NA` again.
- Given no internet, when declare or cancel is attempted, then the app says a connection is needed.
