---
scope: USER sign-in, session lifetime, lockout, and offline session expiry (FR-001, WF-001)
applies_when: When implementing or testing authentication, sessions, or sign-out behavior
owner_of: FR-001 and WF-001 user behavior, session/lockout rules, and acceptance criteria
---

# Sign In and Sessions (`FR-001`)

- **Workflow:** `WF-001` (Sign in)
- **Depends on:** [developer-commands.md](developer-commands.md) (`FR-013`)
- **Not included:** Self-signup, password reset in the app (`NG-013`, `NG-014`).
- **Verify by:** Automated test and browser walkthrough.

## Behavior
- A `USER` signs in with their own username and password and can sign out.
- On sign-in, the app downloads the employee list, declared holidays, and the last 30 days of attendance, then opens the attendance screen.
- All `USER`s have the same access.

## Rules and Limits
- Sessions last **30 days** and renew while online.
- Passwords have at least **8 characters**.
- **5 wrong attempts** lock the username for **15 minutes** (even if the right password is entered during the lockout).
- Without internet, a signed-out `USER` is told a connection is needed.
- If a session expires while offline, the `USER` can keep viewing and marking; changes wait for sign-in before syncing.
- A forgotten password is reset by `DEV` ([developer-commands.md](developer-commands.md)). `[NEEDS CLARIFICATION: Who is the agreed DEV contact/escalation channel for forgotten password resets (RSK-004)?]`

## Acceptance Criteria
- Given a valid account and internet, when the `USER` signs in, then the attendance screen opens and the employee list, declared holidays, and last 30 days of attendance are downloaded.
- Given a wrong password, when it is submitted, then an error shows and no data is downloaded.
- Given 5 wrong attempts, when another is made within 15 minutes, then it is refused even with the right password.
- Given a valid session and no internet, when the app is opened, then it opens signed in.
- Given an expired session and no internet, when attendance is marked, then it is queued and sent after sign-in.
- Given unsent changes, when the `USER` signs out, then the app warns, keeps the changes, and sends them after that `USER` signs in again.
