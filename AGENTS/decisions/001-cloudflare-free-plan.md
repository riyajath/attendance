---
scope: ADR for hosting app, backend, database, and scheduled job on Cloudflare's free plan
applies_when: When choosing hosting, runtime, database, or evaluating free-plan limits and residency
owner_of: Rationale for Cloudflare free-plan hosting choice (DEC-004, DEC-013, OQ-001, CR-013 CPU constraint)
---

# ADR-001: Host on Cloudflare Free Plan

- **Status:** Accepted (`OQ-009` resolved)
- **PRD References:** `DEC-004`, `DEC-013`, `CR-013`, `OQ-001`, `OQ-009`, `RSK-002`, `RSK-003`

## Decision
Host the web app, Hono 5.0 Worker server, D1 database, and Cron Trigger cutoff job on Cloudflare's free plan, deployed with Wrangler 4.

## Context & Trade-offs
- **Constraint:** Zero monthly hosting fees (`DEC-004`, `NFR-006`).
- **Rejected alternative:** Vercel's free Hobby plan is restricted to non-commercial personal use only (`OQ-001`) and cannot permanently write local files (`DEC-003`).
- **Trade-offs:** Free-plan CPU limit (**10 ms per request**) and daily D1 query limits require:
  - Running slow password hashing (**PBKDF2-SHA256, ≥ 600,000 rounds**) on the device; server stores only a salted hash of the result (`CR-013`, `RSK-002`).
  - Running Excel parsing and export generation on the device via SheetJS CE 0.20.x (`RSK-003`).
  - Batching bulk sync and upload actions.
- **Residency check:** Confirmed not regulated / no India-only hosting mandate (`OQ-009` resolved); Cloudflare free plan approved.
