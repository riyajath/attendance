---
scope: Developer-only commands for accounts, initial data, status types, and settings (FR-013, WF-011)
applies_when: When implementing or testing developer maintenance operations outside the USER app
owner_of: FR-013 and WF-011 behavior, safety rules, and acceptance criteria
---

# Developer Setup and Maintenance Commands (`FR-013`)

- **Workflow:** `WF-011` (Maintain accounts and settings)
- **Depends on:** None.
- **Not included:** Any admin screen in the `USER` app (`NG-012`, `NG-013`, `NG-014`).
- **Verify by:** Manual check (plus automated checks confirming `USER` sessions cannot manage status types per dropped `FR-009`).

## Behavior
`DEV` uses developer commands outside the `USER` app to:
- Create, disable, and reset passwords for `USER` accounts.
- Load the predefined office list and the initial employee file.
- Add or hide status types.
- Set the time zone, cutoff time, and go-live date.

Script names are owned by [constitution.md](../../arch/constitution.md#commands--conventions-cr-013-prd-83).

## Rules and Limits
- Not reachable from the `USER` app. Any direct attempt from a `USER` session to add, rename, or hide status types is refused (`FR-009` dropped).
- Invalid input changes nothing and reports why.
- A duplicate username changes nothing and reports an error.
- A status type that has been used can be **hidden** but never deleted. Existing entries continue to display hidden statuses.
- A password reset or account disable ends that `USER`'s active sessions at their next connection.

## Acceptance Criteria
- Given a new username, when the create command runs, then that `USER` can sign in.
- Given a duplicate username, when the command runs, then nothing changes and an error shows.
- Given a password reset, when the `USER` signs in, then only the new password works.
- Given a hidden status, when a `USER` marks attendance, then it cannot be chosen, and old entries still show it.
- Given the cutoff is changed to `10:00`, when the next working day reaches `10:05`, then `NA` has been applied.
