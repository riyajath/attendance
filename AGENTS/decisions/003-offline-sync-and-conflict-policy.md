---
scope: ADR for offline-first sync and conflict-resolution precedence over manual file merging
applies_when: When modifying sync, conflict resolution, Mark All Present, or cutoff overwrite logic
owner_of: Rationale for offline sync architecture and conflict policy (DEC-005, DEC-010, DEC-048, CR-001, CR-003)
---

# ADR-003: Offline-First Sync and Conflict Policy

- **Status:** Accepted
- **PRD References:** `DEC-005`, `DEC-010`, `DEC-029`, `DEC-048`, `CR-001`, `CR-003`, `OQ-003`, `NG-008`, `NG-015`, `RSK-001`

## Decision
Cache the full employee list, declared holidays, and last 30 days of attendance on the device; queue offline edits locally and auto-sync when online using server clock-offset-adjusted edit timestamps.

## Context & Trade-offs
- **Rejected alternative:** Never-online mode with manual file merging (`NG-008`).
- **Conflict trade-off:** Latest individual `USER` edit wins (losing values kept in history) rather than manual conflict prompts or locking (`DEC-029`, `DEC-030`). Individual edits beat system `NA`, `HOLIDAY` (`CR-003`), and auto-carried-forward statuses; `Mark All Present` beats only `Not Marked` and same-day cutoff system `NA` (`CR-001`), skipping `USER` entries, `HOLIDAY`, and auto-carried-forward `EL`, `ML`, `UEL`, `NA` ([mark-attendance.md](../product/features/mark-attendance.md#auto-carry-forward-el-ml-uel-na)).
- **Storage risk:** Unsynced data lives only on the device until synced and browsers may clear storage (`RSK-001`). Mitigated by pending count, >24h stale-queue banner, auto-sync, and PWA installation — no backup reminder UI (`NG-015`).
