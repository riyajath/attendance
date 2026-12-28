---
scope: Daily individual attendance marking, status codes, Clear action, auto carry-forward, and working-day counting (FR-002, WF-002)
applies_when: When implementing or testing attendance marking, status selection, Clear, status codes, or carry-forward
owner_of: FR-002 behavior, acceptance criteria, canonical status code list, auto carry-forward rule (EL/ML/UEL/NA), and Working Days Marked definition
---

# Mark Attendance (`FR-002`)

- **Workflow:** `WF-002` (Mark daily attendance)
- **Depends on:** [sign-in-and-sessions.md](sign-in-and-sessions.md) (`FR-001`), [manage-employees.md](manage-employees.md) (`FR-006`)
- **Not included:** Half day (`NG-016`), future dates (`NG-018`).
- **Verify by:** Automated test and browser walkthrough.

## Behavior
A `USER` sets one status for one eligible employee on one date. Each change saves as it is made, recording the `USER`'s name and time.

## Rules and Limits
- **Allowed dates:** From the go-live date to today (inclusive). Future dates and dates before go-live cannot be selected.
- **Cardinality:** One active status per employee per date.
- **Eligible employees:** Employees listed on that date ([manage-employees.md](manage-employees.md)). Vacant posts (current or retired) are never listed.
- **Clear action:** Undoes a mistaken status by returning the date to its system value (`HOLIDAY`, `NA` for today after cutoff, or `Not Marked`). History keeps the cleared value ([correct-entries-with-history.md](correct-entries-with-history.md)).
- **Changing a holiday:** A `USER` can change a `HOLIDAY` entry (e.g., when someone works that day); `HOLIDAY` stays in history.
- **Offline:** Changes made without a connection are saved on the device and queued ([offline-use-and-sync.md](offline-use-and-sync.md)).

## Auto Carry-Forward (`EL`, `ML`, `UEL`, `MAL`, `D`, `TR`, `NA`)
When an employee's status on the last working day is **`EL`**, **`ML`**, **`UEL`**, **`MAL`**, **`D`**, **`TR`**, or **`NA`**, that status **automatically pre-fills** on subsequent working days unless explicitly changed by a `USER`:
- **Working days only:** `HOLIDAY` (Saturdays, Sundays, and declared holidays) takes precedence and stays `HOLIDAY`. Carry-forward skips holidays and resumes on the next working day from the last working day's status.
- **Timing:** Applies at **`00:00` (12:00 AM) local time**, when today's attendance resets for the new working day.
- **Pre-filled until changed:** The employee's entry is pre-filled with the carried-forward status until a `USER` explicitly changes it.
- **Stopping carry-forward:** Marking any status other than `EL`, `ML`, `UEL`, `MAL`, `D`, `TR`, or `NA` stops carry-forward for subsequent unedited working days (never overwriting explicit `USER` edits on later dates). Carry-forward also stops on/after an employee's deactivation date.
- **`Mark All Present`:** Skips auto-carried-forward entries ([mark-all-present.md](mark-all-present.md)).
- **`Clear`:** Undoing an explicit `USER` edit returns the day to its system default (`HOLIDAY`, the carried-forward status if the last working day was `EL`/`ML`/`UEL`/`MAL`/`D`/`TR`/`NA`, `P` for today after cutoff, or `Not Marked`), while keeping the cleared value in history.

## Status Codes (Canonical List)

| Status | Code | Auto-carries forward? |
|---|---|---|
| Present | `P` | No |
| Casual Leave | `CL` | No |
| Earned Leave | `EL` | Yes |
| Medical Leave | `ML` | Yes |
| Restricted Holiday | `RH` | No |
| Un-earned Leave | `UEL` | Yes |
| Compensate Holiday | `CH` | No |
| Maternity Leave | `MAL` | Yes |
| Permission | `PER` | No |
| Special Permission | `SP` | No |
| Deputation | `D` | Yes |
| Other Duty | `O` | No |
| Camp | `C` | No |
| Training | `TR` | Yes |
| Not Attended | `NA` | Yes |

Non-selectable statuses and markers:
- **`V` (Vacant):** Marks an unfilled post; cannot be selected for a person.
- **`HOLIDAY`:** Set by the system ([weekly-offs-and-holidays.md](weekly-offs-and-holidays.md)); a `USER` can override it for an individual employee.
- **`Not Marked`:** No entry exists. Shown as blank in Excel export; differs from `NA`.

## Working Days Marked (Derived Metric)
Counts all status codes except `HOLIDAY` and `Not Marked`. A `USER`-entered status on a holiday counts toward Working Days Marked. Used by both [reports.md](reports.md) and [export-attendance-excel.md](export-attendance-excel.md).

## Acceptance Criteria
- Given an unmarked employee today, when `CL` is selected, then `CL` and the `USER`'s name show within 1 second and remain after reopening the app.
- Given an eligible employee marked `EL`, `ML`, `UEL`, or `NA` on the last working day, when the next working day starts at `00:00` local time with no explicit change, then that status pre-fills automatically (skipping Saturdays, Sundays, and declared holidays).
- Given an employee marked `EL` on Friday, when Saturday/Sunday show `HOLIDAY`, then Monday pre-fills `EL` unless explicitly changed.
- Given a carried-forward `EL`, `ML`, `UEL`, or `NA` entry, when a `USER` explicitly selects another status (e.g., `P`), then the new status applies, the carried-forward value remains in history, and subsequent unedited working days do not carry forward the old status.
- Given a future date or one before go-live, when the `USER` picks a date, then it cannot be selected.
- Given a `HOLIDAY` entry, when a `USER` changes it to `P`, then `P` shows and `HOLIDAY` is kept in history.
- Given a status set by mistake, when the `USER` selects Clear, then the date returns to its system value and history lists the cleared status.
- Given the server cannot be reached, when a status is selected, then it is saved on the device and the pending count rises.
