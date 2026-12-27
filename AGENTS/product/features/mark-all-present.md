---
scope: Bulk Mark All Present action for one office and date (FR-003, WF-002)
applies_when: When implementing or testing bulk attendance marking or its sync interactions
owner_of: FR-003 behavior, confirmation rules, overwrite rules, and acceptance criteria
---

# Mark All Present (`FR-003`)

- **Workflow:** `WF-002` (Mark daily attendance)
- **Depends on:** [mark-attendance.md](mark-attendance.md) (`FR-002`)
- **Not included:** More than one office in a single action.
- **Verify by:** Automated test and timed walkthrough (`NFR-001`).

## Behavior
One action sets `P` for eligible employees of the chosen office and date.

## Rules and Limits
- Fills only employees who are `Not Marked` or were set to `NA` by the system ([automatic-na-cutoff.md](automatic-na-cutoff.md)).
- Never replaces a `USER`'s entry, a `HOLIDAY` entry, or an auto-carried-forward `EL`, `ML`, `UEL`, or `NA` entry ([mark-attendance.md](mark-attendance.md#auto-carry-forward-el-ml-uel-na)).
- Prompts for confirmation showing the **date**, **office**, and **number of employees affected**.
- The same overwrite restrictions apply when syncing: a `Mark All Present` value is dropped for any employee whose server entry is `HOLIDAY`, set by a `USER`, or auto-carried-forward (`EL`, `ML`, `UEL`, `NA`) ([offline-use-and-sync.md](offline-use-and-sync.md)).
- If selected on a holiday, nothing changes and the app states it is a holiday.
- If no employees remain to fill, the app states there is nothing to mark.

## Acceptance Criteria
- Given 100 eligible employees and 10 already marked by a `USER`, when confirmed, then 90 become `P` and 10 are unchanged.
- Given employees pre-filled with auto-carried-forward `EL`, `ML`, `UEL`, or `NA`, when confirmed, then those employees are skipped and remain unchanged.
- Given today after the cutoff with system `NA` entries, when confirmed, then those become `P` and `NA` is kept in history.
- Given a holiday, when selected, then nothing changes and the app says it is a holiday.
- Given no internet, when confirmed, then all changes are saved on the device and counted as pending.
- Given an offline device that has not seen another `USER`'s `CL`, when its Mark All Present syncs, then `CL` remains.
- Given nobody left to fill, when selected, then the app says there is nothing to mark.
