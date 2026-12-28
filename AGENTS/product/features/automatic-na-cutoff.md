---
scope: Automatic working-day cutoff marking unmarked employees as System NA (FR-012, WF-010)
applies_when: When implementing or testing the daily cutoff logic or scheduled job behavior
owner_of: FR-012 and WF-010 rules, cutoff defaults, retry semantics, and acceptance criteria
---

# Automatic NA at Cutoff (`FR-012`)

- **Workflow:** `WF-010` (Mark absentees automatically)
- **Depends on:** [weekly-offs-and-holidays.md](weekly-offs-and-holidays.md) (`FR-010`)
- **Not included:** Reminders before the cutoff (`NG-022`).
- **Verify by:** Automated test with a controlled clock.

## Behavior
*(Updated per owner request: cutoff tags unmarked employees as **`P`** instead of `NA`; manual `NA` and its auto carry-forward remain unchanged.)*
At the daily cutoff time on each working day, the system sets **`P`** (recorded as **System**) for every eligible employee who has no attendance entry (and no carried-forward status per [mark-attendance.md](mark-attendance.md#auto-carry-forward-el-ml-uel-na)) for **today**.

## Rules and Limits
- **Cutoff time:** Default `11:00` local time (time zone default `Asia/Kolkata`), changeable by `DEV` ([developer-commands.md](developer-commands.md)).
- **Working days only:** Judged per office. Skips Saturdays, Sundays, and declared holidays for that office.
- **Start date:** Starts on the go-live date.
- **No back-fill:** Past unmarked dates are never back-filled with `NA`.
- **Overrides:** Any individual `USER` entry or `Mark All Present` replaces System `NA` ([mark-attendance.md](mark-attendance.md), [mark-all-present.md](mark-all-present.md), [offline-use-and-sync.md](offline-use-and-sync.md)).
- **Failures:** A failed run is retried the same day and sets `NA` entries at most once. A day missed entirely stays `Not Marked`.
- **Carry-forward interaction:** On working days, `EL`, `ML`, `UEL`, and `NA` pre-fill at **`00:00` (12:00 AM) local time** from the last working day ([mark-attendance.md](mark-attendance.md#auto-carry-forward-el-ml-uel-na)). The `11:00` cutoff applies `NA` only to eligible employees who are still `Not Marked`.

## Acceptance Criteria
- Given a working day with 3 unmarked employees (and no carry-forward status), when the time is 11:05, then all 3 show `NA` by System.
- Given an employee already marked, when the cutoff runs, then their entry is unchanged.
- Given a Saturday, Sunday, or declared holiday, when the cutoff time passes, then no `NA` is set.
- Given the first run fails, when a retry succeeds the same day, then the same `NA` entries are set once.
- Given a past date with unmarked employees, when the cutoff runs, then they stay `Not Marked`.
