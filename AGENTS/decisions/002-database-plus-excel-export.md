---
scope: ADR for storing attendance in a database with Excel export instead of direct Excel storage
applies_when: When considering data persistence or spreadsheet-based storage alternatives
owner_of: Rationale for database + Excel export architecture (DEC-003)
---

# ADR-002: Database Storage with Excel Export

- **Status:** Accepted
- **PRD References:** `DEC-003`, `OQ-002`, `NG-007`

## Decision
Store all permanent attendance, employee, holiday, account, and history records in a database (Cloudflare D1), with Excel used only for importing employees and exporting attendance history.

## Context & Trade-offs
- **Problem:** Paper and manual spreadsheets cause errors; hosting platforms like Vercel cannot persistently mutate files on disk.
- **Trade-off:** Adds a database schema and sync layer instead of editing a single spreadsheet directly, in exchange for concurrent multi-`USER` edits, audit history, and reliable export.
