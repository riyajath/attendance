---
scope: Screens, URL routes, navigation shell, UI states, keyboard shortcuts, and client state flows
applies_when: When designing or implementing React UI screens, navigation, state management, or offline indicators
owner_of: Screen inventory (PRD §9.1), URL routes, navigation shell, keyboard shortcuts, UI states, and client state transitions
---

# UI and State

Accessibility, stack (`React 19.3`, `Vite 8.4`, `vite-plugin-pwa 2.0`, `Dexie 4.4`), and performance targets live in [constitution.md](constitution.md). Feature-level behavior and acceptance criteria live under `AGENTS/product/features/`.

## Screens & Routes (PRD §9.1)

| Route | Screen | Purpose | Connectivity |
|---|---|---|---|
| `/login` | **Sign in** | Username/password authentication (client-side PBKDF2 hashing per `CR-013`) | Requires internet when signed out |
| `/` *(alias `/attendance`)* | **Attendance** | Date picker, office selector, employee list, `Mark All Present`, status picker, `Clear`, entry history | Offline for cached 30 days; older dates online only |
| `/employees` | **Employees** | Employee & vacant post list (grouped by office), add/edit/deactivate/reactivate, Excel upload | Viewing from cache; mutations/upload online only |
| `/holidays` | **Holidays** | Declare and cancel holidays for one, several, or all offices | Viewing from cache; declare/cancel online only |
| `/reports` | **Reports** | Period selector, designation filter, `Include Inactive` toggle, counts table | Offline only when period is fully cached |
| `/export` | **Export** | Export action and offline `PARTIAL` warning dialog | Full export online; `PARTIAL` export offline |

## Navigation Shell & State Management
- **Phone (`360 px+`):** Fixed bottom navigation bar with 5 destinations (`Attendance`, `Employees`, `Holidays`, `Reports`, `Export`), plus compact top bar showing `USER` menu / Sign out and pending-count pill.
- **PC (`1280 px+`):** Single top horizontal header navigation bar with the same 5 destinations, `USER` menu, and pending-count pill.
- **State management:** React 19 built-in state/context + Dexie reactive queries (`dexie-react-hooks` / `useLiveQuery`) so IndexedDB is the single client source of truth — no extra state-management framework.

## Required States & Indicators
- **Empty states:** `"No employees in this office"`, `"No records"`.
- **Connectivity errors:** `"Connection needed"` for online-only actions or uncached dates/periods when offline.
- **Loading state:** Loading indicator during data download and client-side password hashing.
- **Sync/queue UI:**
  - Pending count displayed whenever `> 0`.
  - Warning banner whenever any queued change is `> 24 hours` old.
  - Rejected changes list showing each rejected item and its server reason until dismissed.
  - Sign-out warning when unsent changes exist.
  - Notice when a different `USER` signs in on a device holding another `USER`'s unsent changes.
- **Upload feedback:** Row-level error list when an Excel upload fails validation.
- **Confirmations:** `Mark All Present` (date, office, affected count); holiday declare/cancel (warning when `USER` entries already exist).
- **No disallowed controls:** No delete action on employees/entries; no status-type management, account creation, or password reset UI; no backup reminder UI.

## Visual, Layout, Accessibility & Keyboard Marking
- **Design source:** No design file; plain, high-contrast layout.
- **Theme & viewports:** Light theme only; phone from `360 px` wide, PC from `1280 px` wide.
- **Carry-forward display:** Auto-carried-forward `EL`, `ML`, `UEL`, and `NA` entries are **pre-filled with a distinct color highlight and no extra text label** (the status code itself remains visible as text at ≥ 4.5:1 contrast per `NFR-005`).
- **PC keyboard shortcuts (`NFR-001` < 2 min, `NFR-005`):**
  - `ArrowDown` / `ArrowUp` (or `J` / `K`): Move focus between employee rows.
  - `Enter` / `Space`: Open/toggle status picker for focused row.
  - Typed status code (e.g., `P`, `CL`, `EL`, `ML`): Assign matching selectable status directly and advance focus to the next row.
  - `Backspace` / `Delete`: Trigger `Clear` action (restores system default; never deletes history).
  - `H`: Open entry history drawer for focused row.
  - `Escape`: Close picker/drawer/modal without changing state.

## Client State Flows
1. **Unauthenticated + online** → `/login` (PBKDF2 challenge/hash) → `/api/bootstrap` → **`/` (Attendance)**.
2. **Unauthenticated + offline** → Show `"Connection needed"`.
3. **Authenticated + valid session + offline** → Open signed in; read cached Dexie data; individual/bulk edits write locally to `attendance` + `pendingQueue` and increment pending count.
4. **Authenticated + expired session + offline** → Keep viewing and marking; edits queue; block sync until `USER` re-authenticates online.
5. **Online return (app open, valid session)** → Flush `pendingQueue` (under owning `USER` only) → Apply rejections to `rejectedQueue` & pull delta → Update Dexie & pending count.
6. **`USER` switches on same device with queued changes** → Warn that unsent changes belong to another `USER`; never send them under the new `USER`'s session.
