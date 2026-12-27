---
scope: ADR for moving status management, account creation, and password resets out of USER UI
applies_when: When evaluating admin UI requests or role-permission boundaries
owner_of: Rationale for DEV-only admin operations and dropped FR-009 (DEC-049, DEC-050, DEC-054)
---

# ADR-005: Developer-Only Admin Operations

- **Status:** Accepted (supersedes `DEC-018` email login and drops `FR-009` / `WF-007`)
- **PRD References:** `DEC-014`, `DEC-018`, `DEC-049`, `DEC-050`, `DEC-054`, `FR-009`, `NG-012`–`NG-014`, `RSK-004`

## Decision
Keep status-type management, `USER` account creation, and forgotten password resets exclusively in developer commands (`FR-013`), outside the `USER` app. All 3 `USER`s share one equal role using username + password login.

## Context & Trade-offs
- **Security & simplicity:** Avoids building an admin panel or peer-`USER` account takeover surface, and removes email-service dependency.
- **Trade-off:** Password resets depend on `DEV` availability (`RSK-004`); remaining `USER`s can continue working unaffected.
