---
scope: Adding, editing, deactivating, and reactivating employees and vacant posts (FR-006, WF-005)
applies_when: When implementing or testing employee records, eligibility dates, or vacant posts
owner_of: FR-006 and WF-005 manual employee/post management rules and acceptance criteria
---

# Manage Employees (`FR-006`)

- **Workflow:** `WF-005` (Manage employees)
- **Depends on:** [sign-in-and-sessions.md](sign-in-and-sessions.md) (`FR-001`), [developer-commands.md](developer-commands.md) (`FR-013`)
- **Not included:** Deleting records (`NG-021`), creating/renaming offices, transfer history (`NG-019`).
- **Verify by:** Automated test and browser walkthrough.

## Behavior
A `USER` adds, edits, deactivates, and reactivates employees and vacant posts, grouped by office. Changes require an internet connection.

## Rules and Limits
- **Fields:** `S.No`, `Employee Code`, `Name`, `Designation`, `Office`, `Status` (`Active`, `Inactive`, or `Vacant`), start date, and deactivation date.
- **Employee Code:** Unique, permanent, and cannot be edited. Duplicates are rejected. `Name` can be edited.
- **Start date:** First day the employee is listed — the go-live date for the initial load, otherwise the day added unless the `USER` sets another.
- **Deactivation date:** First day the employee is no longer listed. Earlier attendance entries remain intact.
- **Reactivation:** Lists the employee again from the reactivation date; the inactive gap remains excluded.
- **Office changes:** Moving an employee to another office does not alter past dates.
- **Vacant posts:** Stored with their own unique code (such as `VAC-001`), `Designation`, and `Office`. To fill a vacant post, add the new person and retire the vacant record. A retired post is never listed or counted.
- **Offices:** Chosen from the predefined list maintained by `DEV`.
- **Ordering:** `S.No` follows the uploaded order; newly added records receive the next number.
- **Offline:** Any change attempted without internet shows a message that a connection is needed.

## Acceptance Criteria
- Given internet, when an employee with a new code is added, then they appear under their office.
- Given an employee added on 10-Jan with no other start date, when 9-Jan is opened, then they are not listed.
- Given an existing code, when it is added again, then it is rejected with a message.
- Given a deactivation date of 10-Dec, when 10-Dec or later is opened, then the employee is not listed, and earlier entries remain.
- Given no internet, when a change is attempted, then the app says a connection is needed.
