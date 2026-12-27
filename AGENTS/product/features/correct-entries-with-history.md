---
scope: Correcting past attendance entries and viewing append-only entry history (FR-005, WF-004)
applies_when: When implementing or testing entry edits, correction reasons, or audit history display
owner_of: FR-005 and WF-004 behavior, history contents, and acceptance criteria
---

# Correct Entries with History (`FR-005`)

- **Workflow:** `WF-004` (Correct a past entry)
- **Depends on:** [mark-attendance.md](mark-attendance.md) (`FR-002`)
- **Not included:** Approval of corrections, deletion of entries (`NG-021`).
- **Verify by:** Automated test and browser walkthrough.

## Behavior
Any `USER` can open any past date from go-live onward, change an employee's attendance status with an optional reason, and view the entry's full change history.

## Rules and Limits
- **No lock period:** Past entries can be corrected at any time.
- **No deletion:** There is no delete action. `Clear` ([mark-attendance.md](mark-attendance.md)) is recorded like any other change.
- **Reason:** Optional.
- **History contents:** Records old status, new status, who made the change, when, and optional reason.
- **Offline behavior:** Dates within the cached 30 days queue offline ([offline-use-and-sync.md](offline-use-and-sync.md)); older dates require an internet connection and leave nothing changed if offline.

## Acceptance Criteria
- Given `USER` A marked `P`, when `USER` B changes it to `ML` with a reason, then `ML` shows and history lists `P`, `ML`, B, time, and reason.
- Given no reason, when the change is saved, then it succeeds.
- Given no internet and a date not on the device, when it is opened, then the app says a connection is needed and nothing changes.
- Given any entry, when its actions are shown, then there is no delete action.
