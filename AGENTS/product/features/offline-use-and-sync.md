---
scope: Offline data caching, pending queue, automatic sync, conflict resolution, and rejections (FR-004, WF-003)
applies_when: When implementing or testing offline behavior, queued edits, sync, conflicts, or rejections
owner_of: FR-004 and WF-003 behavior, conflict precedence, rejection rules, and acceptance criteria
---

# Offline Use and Sync (`FR-004`)

- **Workflow:** `WF-003` (Sync offline changes)
- **Depends on:** [sign-in-and-sessions.md](sign-in-and-sessions.md) (`FR-001`)
- **Not included:** Offline access to dates not cached on the device, manual file merging (`NG-008`), manual Excel backup reminders (`NG-015`).
- **Verify by:** Automated test and manual two-device check.

## Behavior
Marking and correcting attendance work without internet and sync automatically when the app is open and a connection returns. On sync, waiting changes are sent with each edit's timestamp, and other `USER`s' changes, employee updates, and declared holidays are downloaded.

## Rules and Limits
- **Cached on device:** Full employee list, declared holidays, and the **last 30 days** of attendance. Older dates load on demand when online.
- **Pending indicators:** A pending count shows whenever it is above zero. A warning banner shows when any queued change is **older than 24 hours**.
- **Conflict resolution:**
  - Between two individual edits of the same entry, the **later edit time wins**, corrected for device clock differences.
  - An individual `USER` edit beats a system `NA`, `HOLIDAY`, or auto-carried-forward entry ([mark-attendance.md](mark-attendance.md#auto-carry-forward-el-ml-uel-na)).
  - `Mark All Present` beats only `Not Marked` and same-day cutoff system `NA` — never a `USER` entry, `HOLIDAY`, or auto-carried-forward `EL`, `ML`, `UEL`, or `NA` ([mark-attendance.md](mark-attendance.md#auto-carry-forward-el-ml-uel-na)).
  - Losing values remain in entry history ([correct-entries-with-history.md](correct-entries-with-history.md)).
- **Rejections:**
  - The server rejects changes from a disabled account or for an employee not listed on that date.
  - Each rejected change leaves the pending count and shows with its reason until dismissed.
  - A status hidden by `DEV` after it was selected offline is still accepted.
- **Queue isolation & durability:**
  - A `USER`'s queued changes are sent only under that `USER`'s own sign-in. Another `USER` signing in on the same device is told that unsent changes exist.
  - Queued changes survive app closing, device restart, and app updates.
  - Failed sync attempts leave changes queued and retry automatically.
  - An expired session asks for sign-in once online and preserves the queue.

## Acceptance Criteria
- Given no internet, when 100 employees are marked and the app is closed and reopened, then all 100 entries still show.
- Given pending changes, when the app is open with a connection, then all are sent within 60 seconds and the count is zero.
- Given two devices changed one entry, when both have synced, then both show the later edit and history holds the earlier one.
- Given an entry made offline before the cutoff and synced after it, when synced, then the `USER`'s status replaces `NA`.
- Given a change the server rejects, when it syncs, then it leaves the pending count and shows with its reason.
- Given a sync attempt fails, when it ends, then the change stays queued and is retried.
- Given a change queued for more than 24 hours, when the app is opened, then the warning banner shows.
- Given an expired session with queued changes, when the `USER` signs in again, then the changes are sent.
