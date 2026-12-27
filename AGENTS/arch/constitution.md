---
scope: Non-negotiable technical constraints, finalized stack (CR-013), NFR targets, and agent boundaries
applies_when: Before designing, implementing, reviewing, or modifying any code, infra, or dependencies
owner_of: Finalized stack (CR-013), NFR-001–NFR-006 targets, commands, conventions, and Always/Ask-first/Never rules
---

# Architecture Constitution

## Finalized Stack & Hosting (`CR-013`, PRD §8.1)
- **Language & runtime:** TypeScript 7.1 (app & server); Cloudflare Workers runtime; Node.js ≥ 22.19 (build tools).
- **Frontend & PWA:** React 19.3, Vite 8.4, `vite-plugin-pwa` 2.0 (Android Chrome; Windows Chrome/Edge).
- **Backend & hosting:** Hono 5.0 on Cloudflare Workers free plan with a Cron Trigger for cutoff; deployed via Wrangler 4 ([001-cloudflare-free-plan.md](../decisions/001-cloudflare-free-plan.md)).
- **Storage:** Cloudflare D1 (permanent DB); Dexie 4.4 over IndexedDB (on-device cache & pending queue).
- **Excel & tests:** SheetJS CE 0.20.x installed from vendor's own site (client-side; npm copy has known flaws); Vitest 4.1 + Cloudflare test pool 0.23 (no Vitest 5 yet); Playwright 1.66.
- **Password handling:** Slow PBKDF2-SHA256 (≥ 600,000 rounds) runs **on the device**; server stores only a salted hash of the result (free plan allows 10 ms CPU/request).
- **Data residency:** Confirmed not regulated (`OQ-009` resolved); Cloudflare free plan approved (`DEC-013`).

## Quality Targets (NFRs)
- **NFR-001 Performance:** 100 employees with 10 exceptions marked in < 2 min; 500-employee office opens from device in ≤ 3 s on Android; 1-year 500-employee export in ≤ 60 s.
- **NFR-002 Security:** HTTPS only; every data request without a valid session refused; client PBKDF2-SHA256 + server salted hash; lockout per [sign-in-and-sessions.md](../product/features/sign-in-and-sessions.md).
- **NFR-003 Privacy:** Staff data accessible only to the 3 `USER`s and `DEV`; no third-party analytics/trackers; no names or leave types in logs; no real staff data in git.
- **NFR-004 Reliability:** Zero lost entries across 500 offline edits through restart/update; DB restorable to a point within the last 7 days (rehearsed once).
- **NFR-005 Accessibility:** Contrast ≥ 4.5:1; touch targets ≥ 44 × 44 px; PC keyboard marking; status shown as text, not color alone.
- **NFR-006 Cost/Capacity:** Zero monthly fees; simulated 500-employee / 3-`USER` day stays within free-plan limits.

## Commands & Conventions (`CR-013`, PRD §8.3)
- **App:** `npm install`, `npm run dev`, `npm test`, `npm run build`, `npm run deploy`.
- **`FR-013`:** `npm run seed`, `npm run user:add`, `npm run user:reset`, `npm run user:disable`, `npm run status:add`, `npm run status:hide`, `npm run settings:set` *(account scripts renamed from PRD `CR-013` `manager:*` to match `USER` role)*.
- Initial office list and employee file live in `/seed/`; never commit real staff data. Secrets stay in host secret store.
- Plain-language user errors; no names/leave types in logs. Automated test or manual check per AC. Commit per requirement ID.
- Track pass/fail per FR and NFR ID in `progress.json` during build (PRD §10.1), updated only after end-to-end checks.

## Agent Boundaries
- **Always:** Run tests before committing. Test offline behavior after sync changes. Use made-up staff data in tests.
- **Ask first:** Undefined behavior, new paid/third-party service, data model change, weakening password protection, or changing host to fit free limits.
- **Never:** Build a non-goal (`NG-001`–`NG-022`), edit requirements/ACs to make tests pass, commit secrets/staff data, or delete attendance history.
