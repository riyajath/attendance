# Employee Attendance — Product Requirements Document

**Version:** 1.1  |  **Status:** Draft (CR-001 to CR-013 await approval)  |  **Size:** Medium  |  **Owner:** DEV (code-level root access)  |  **Last updated:** 2026-12-27

---

## 1. Overview

- **Product:** An installable web app where 3 managers record daily attendance for all employees, with or without internet.
- **Users:** 3 managers. 100–500 employees are recorded but do not use the app.
- **Problem:** Attendance kept on paper or in manual spreadsheets contains errors.
- **Finished product:** The live web app, deployed on a free plan and loaded with the office list, the employee list and 3 manager accounts, plus the developer commands in FR-013. No guide or setup documents.
- **Success measures:** A manager marks 100 employees, including 10 exceptions, in under 2 minutes.

---

## 2. Scope

### 2.1 Non-Goals

| ID | Not included | Reason |
|---|---|---|
| NG-001 | Leave requests and approvals | Only attendance marking is needed |
| NG-002 | Salary or payroll calculation | Only attendance marking is needed |
| NG-003 | Check-in and check-out times, overtime | Only attendance marking is needed |
| NG-004 | GPS, face or fingerprint checks | Only attendance marking is needed |
| NG-005 | Leave balances and accrual | Confirmed (ASM-001) |
| NG-006 | Employee logins or self-service | Managers mark attendance |
| NG-007 | Import of past attendance records | Only the employee list is uploaded |
| NG-008 | Never-online mode with manual file merging | Sync was chosen |
| NG-009 | App store or native apps | An installable web app is enough |
| NG-010 | Support for iPhone, iPad or Mac | Only Android phones and Windows PCs are used |
| NG-011 | Manager guide and setup documents | Only the live app is required |
| NG-012 | Status type management by managers | Developer only (DEC-049) |
| NG-013 | Manager account creation or self-signup in the app | Developer only (DEC-050) |
| NG-014 | Forgotten password reset in the app | Developer only (DEC-054) |
| NG-015 | Reminders to take manual Excel backups | Not required (DEC-056) |
| NG-016 | Half day | Deferred (DEC-024) |
| NG-017 | Export by day, week, month, date range, office or person | Deferred (DEC-038, DEC-039) |
| NG-018 | Attendance for future dates | Not allowed (DEC-032) |
| NG-019 | Creating or renaming offices in the app, and transfer history | Later version (DEC-027) |
| NG-020 | Attendance percentages | Counts only (DEC-047) |
| NG-021 | Deleting employees or attendance entries | History must be kept (DEC-020, DEC-031) |
| NG-022 | Email, SMS or push notifications | Not requested |

### 2.2 Limits

| Dimension | Limit |
|---|---|
| Platforms, browsers, devices | Android phones (Chrome) and Windows PCs (Chrome or Edge), installable, usable offline |
| Languages and regions | English. One time zone, default Asia/Kolkata (UTC+05:30), changeable by DEV |
| User roles | Manager (3 people). DEV maintains the system outside the manager app |
| Integrations | None. Excel file upload and download only |
| Expected users and data volume | 3 managers; 100–500 employees; up to about 183,000 attendance entries a year, including weekend entries |
| Fixed constraints (budget, deadline, existing systems) | Every service on a free plan. Excel export required. No fixed deadline. No existing system to migrate |

### 2.3 Scope Rules
1. Build only listed deliverables and items with an FR (Must or Should) or NFR ID. Nothing else, even if it seems obvious.
2. If wording is unclear, ask. If no answer is available, take the narrower reading and log an open question.
3. Once Baselined (version 1.0), Sections 1-10 change only through an approved entry in Section 12, which bumps the version. Ticking a Definition of Done checkbox is not a change. To add an optional module later, copy it from the blank template and log it the same way.
4. Changes to status codes, roles or offline sync guarantees need DEV Owner approval.

---

## 3. Users and Workflows

### 3.1 Roles

| Role | Goal | Can | Cannot |
|---|---|---|---|
| Manager (3 people) | Keep accurate daily attendance | Mark and correct any employee; manage and upload employees; declare and cancel holidays; view reports; export to Excel | Change status types; create accounts; reset passwords; delete employees or entries |
| DEV (Owner) | Build and maintain the system | Code and database access; developer commands (FR-013) | Not limited |

### 3.2 Workflows

#### WF-001 — Sign in
- **Role and trigger:** Manager opens the app while signed out.
- **Steps:**
  1. Enter username and password.
  2. The app downloads the employee list, declared holidays and the last 30 days of attendance.
- **End result:** The manager is signed in for 30 days (renewed while online) and can mark attendance offline.
- **If it goes wrong:** A wrong password shows an error. Without internet, a signed-out manager is told a connection is needed. A forgotten password is reset by DEV. If a session expires while offline, the manager can keep viewing and marking, and changes wait for sign-in.
- **Uses:** FR-001, FR-004

#### WF-002 — Mark daily attendance
- **Role and trigger:** Manager records attendance for today or a past date since go-live.
- **Steps:**
  1. Choose a date and an office.
  2. Select **Mark All Present** and confirm.
  3. Change the exceptions. Each change saves as it is made.
- **End result:** Each eligible employee has one status for the date, with who set it and when.
- **If it goes wrong:** Entries set by a manager are never overwritten by Mark All Present. Without internet, changes are saved on the device and sent later. If the manager stops halfway, saved changes remain.
- **Uses:** FR-002, FR-003, FR-004, FR-010

#### WF-003 — Sync offline changes
- **Role and trigger:** System, when the app is open and a connection returns.
- **Steps:**
  1. Send waiting changes with the time each edit was made.
  2. Download other managers' changes, employee changes and holidays.
- **End result:** All connected devices show the same records.
- **If it goes wrong:** Changes stay queued and retry, with a pending count. A banner appears if any change has waited more than 24 hours. Clashes follow FR-004. An expired session asks for sign-in and keeps the queue. A change the server rejects is shown with its reason.
- **Uses:** FR-004, FR-005

#### WF-004 — Correct a past entry
- **Role and trigger:** A manager finds a mistake.
- **Steps:**
  1. Open the date and employee.
  2. Choose the new status and, optionally, give a reason.
- **End result:** The new status is active and earlier values remain in the entry's history.
- **If it goes wrong:** Without internet, dates within the last 30 days are queued. Older dates need a connection.
- **Uses:** FR-005

#### WF-005 — Manage employees
- **Role and trigger:** Manager adds, edits, uploads, deactivates or reactivates employees.
- **Steps:**
  1. Upload an Excel file, or edit one record.
  2. The app checks the data and saves it.
- **End result:** The list is current and grouped by office. Departed employees are inactive with history kept.
- **If it goes wrong:** A file with any error imports nothing and lists the bad rows. A duplicate Employee Code is rejected. Without internet, the app says a connection is needed.
- **Uses:** FR-006, FR-007

#### WF-006 — Export attendance history
- **Role and trigger:** Manager needs the records outside the app.
- **Steps:**
  1. Select **Export**.
  2. Download the 3-sheet workbook.
- **End result:** One file with the whole employee list and attendance history.
- **If it goes wrong:** An offline export warns that data may be missing, includes only dates on the device and is marked PARTIAL. With no records, the app says so and creates no file.
- **Uses:** FR-008

#### WF-007 — Manage status types (dropped)
- Removed from the manager app (DEC-049). DEV handles it under WF-011.
- **Uses:** FR-009 (Dropped)

#### WF-008 — Declare or cancel a holiday
- **Role and trigger:** Manager adds or removes a holiday.
- **Steps:**
  1. Choose the date and one, several or all offices.
  2. Declare or cancel, then confirm.
- **End result:** The date shows HOLIDAY for those offices, or returns to a working day.
- **If it goes wrong:** Existing manager entries are kept, with a warning. Without internet, the app says a connection is needed.
- **Uses:** FR-010

#### WF-009 — View reports
- **Role and trigger:** Manager wants attendance totals.
- **Steps:**
  1. Open Reports.
  2. Choose the period, designation and whether to include inactive employees.
- **End result:** A count of each status per employee.
- **If it goes wrong:** With no records, the app says so. A period needing data not on the device asks for a connection. An end date before the start date is rejected.
- **Uses:** FR-011

#### WF-010 — Mark absentees automatically
- **Role and trigger:** System, at the cutoff time on each working day.
- **Steps:**
  1. Find eligible employees with no entry for today.
  2. Set them to NA, recorded as System.
- **End result:** No eligible employee is left unmarked today.
- **If it goes wrong:** A failed run is retried the same day. A day that is missed entirely stays Not Marked.
- **Uses:** FR-012

#### WF-011 — Maintain accounts and settings
- **Role and trigger:** DEV sets up or maintains the system.
- **Steps:**
  1. Run the developer command or change the setting.
  2. Check the result.
- **End result:** Accounts, offices, statuses and settings are current.
- **If it goes wrong:** Invalid input changes nothing and shows why.
- **Uses:** FR-013

---

## 4. Functional Requirements

### 4.1 Index

| ID | Feature | Priority | Phase |
|---|---|---|---|
| FR-001 | Sign in and sessions | Must | 1 |
| FR-002 | Mark attendance | Must | 1 |
| FR-003 | Mark All Present | Must | 1 |
| FR-004 | Offline use and sync | Must | 1 |
| FR-005 | Correct entries with history | Must | 1 |
| FR-006 | Manage employees | Must | 1 |
| FR-007 | Upload employee list from Excel | Must | 1 |
| FR-008 | Export attendance history to Excel | Must | 1 |
| FR-009 | Manage status types in the app | Dropped | — |
| FR-010 | Weekly offs and holidays | Must | 1 |
| FR-011 | Reports | Must | 1 |
| FR-012 | Automatic NA at cutoff | Must | 1 |
| FR-013 | Developer setup and maintenance commands | Must | 1 |

### 4.2 Details

#### FR-001 — Sign in and sessions
- **Behavior:** A manager signs in with their own username and password and can sign out.
- **Rules and limits:** A session lasts 30 days and renews while online. Passwords have at least 8 characters. 5 wrong attempts lock the username for 15 minutes. All managers have the same access. If a session expires without internet, the manager can keep viewing and marking until they can sign in again.
- **Acceptance criteria:**
  - Given a valid account and internet, when the manager signs in, then the attendance screen opens and the data in WF-001 is downloaded.
  - Given a wrong password, when it is submitted, then an error shows and no data is downloaded.
  - Given 5 wrong attempts, when another is made within 15 minutes, then it is refused even with the right password.
  - Given a valid session and no internet, when the app is opened, then it opens signed in.
  - Given an expired session and no internet, when attendance is marked, then it is queued and sent after sign-in.
  - Given unsent changes, when the manager signs out, then the app warns, keeps the changes and sends them after that manager signs in again.
- **Verify by:** automated test and browser walkthrough
- **Depends on:** FR-013
- **Not included:** self-signup, password reset in the app

#### FR-002 — Mark attendance
- **Behavior:** A manager sets one status for one employee on one date.
- **Rules and limits:**
  - Dates: from the go-live date to today. One status per employee per date.
  - Eligible employees: those listed on that date (FR-006). Vacant posts, current or retired, are never listed.
  - **Clear** undoes a mistaken status: the date returns to HOLIDAY, NA (today after the cutoff) or Not Marked, and history keeps the old value.
  - Each change saves as it is made, with manager name and time.
  - Selectable statuses:

| Status | Code |
|---|---|
| Present | P |
| Casual Leave | CL |
| Earned Leave | EL |
| Medical Leave | ML |
| Restricted Holiday | RH |
| Un-earned Leave | UEL |
| Compensate Holiday | CH |
| Maternity Leave | MAL |
| Permission | PER |
| Special Permission | SP |
| Deputation | D |
| Other Duty | O |
| Camp | C |
| Training | TR |
| Not Attended | NA |

  - **V (Vacant)** marks an unfilled post. It cannot be selected for a person.
  - **HOLIDAY** is set by the system (FR-010). A manager can change it, for example when someone works that day.
  - **Not Marked** means no entry. It is shown as blank in Excel and differs from NA.
- **Acceptance criteria:**
  - Given an unmarked employee today, when CL is selected, then CL and the manager's name show within 1 second and remain after reopening the app.
  - Given a future date or one before go-live, when the manager picks a date, then it cannot be selected.
  - Given a HOLIDAY entry, when a manager changes it to P, then P shows and HOLIDAY is kept in history.
  - Given a status set by mistake, when the manager selects Clear, then the date returns to its system value and history lists the cleared status.
  - Given the server cannot be reached, when a status is selected, then it is saved on the device and the pending count rises.
- **Verify by:** automated test and browser walkthrough
- **Depends on:** FR-001, FR-006
- **Not included:** half day, future dates

#### FR-003 — Mark All Present
- **Behavior:** One action sets P for eligible employees of the chosen office and date.
- **Rules and limits:** It fills employees who are Not Marked or were set to NA by the system. It never replaces a manager's entry or a HOLIDAY entry. It asks for confirmation, showing date, office and number affected. The same limits apply at sync: its value is dropped for any employee whose server entry is HOLIDAY or was set by a manager.
- **Acceptance criteria:**
  - Given 100 eligible employees, 10 already marked by a manager, when confirmed, then 90 become P and 10 are unchanged.
  - Given today after the cutoff with system NA entries, when confirmed, then those become P and NA is kept in history.
  - Given a holiday, when selected, then nothing changes and the app says it is a holiday.
  - Given no internet, when confirmed, then all changes are saved on the device and counted as pending.
  - Given an offline device that has not seen another manager's CL, when its Mark All Present syncs, then CL remains.
  - Given nobody left to fill, when selected, then the app says there is nothing to mark.
- **Verify by:** automated test and timed walkthrough (NFR-001)
- **Depends on:** FR-002
- **Not included:** more than one office in one action

#### FR-004 — Offline use and sync
- **Behavior:** Marking and correcting work without internet and sync automatically.
- **Rules and limits:**
  - The device holds the employee list, declared holidays and the last 30 days of attendance. Older dates load on demand when online.
  - The pending count shows whenever it is above zero. A warning banner shows when any change is older than 24 hours.
  - Between two individual edits of the same entry, the later edit time wins, corrected for device clock differences.
  - An individual manager edit beats a system NA or HOLIDAY entry. Mark All Present beats only Not Marked and system NA.
  - The server rejects changes from a disabled account or for an employee not listed on that date. Each rejected change shows with its reason until dismissed. A status hidden after it was chosen offline is accepted.
  - A manager's queued changes are sent only under their own sign-in. Another manager on the same device is told that unsent changes exist.
  - Losing values stay in history. Queued changes survive app closing, device restart and app updates.
- **Acceptance criteria:**
  - Given no internet, when 100 employees are marked and the app is closed and reopened, then all 100 entries still show.
  - Given pending changes, when the app is open with a connection, then all are sent within 60 seconds and the count is zero.
  - Given two devices changed one entry, when both have synced, then both show the later edit and history holds the earlier one.
  - Given an entry made offline before the cutoff and synced after it, when synced, then the manager's status replaces NA.
  - Given a change the server rejects, when it syncs, then it leaves the pending count and shows with its reason.
  - Given a sync attempt fails, when it ends, then the change stays queued and is retried.
  - Given a change queued for more than 24 hours, when the app is opened, then the warning banner shows.
  - Given an expired session with queued changes, when the manager signs in again, then the changes are sent.
- **Verify by:** automated test and manual two-device check
- **Depends on:** FR-001
- **Not included:** offline access to dates not on the device, manual file merging

#### FR-005 — Correct entries with history
- **Behavior:** Any manager can change any past entry and view its history.
- **Rules and limits:** No lock period. No deletion; Clear (FR-002) is recorded like any change. Reason is optional. History records old status, new status, who, when and reason.
- **Acceptance criteria:**
  - Given manager A marked P, when manager B changes it to ML with a reason, then ML shows and history lists P, ML, B, time and reason.
  - Given no reason, when the change is saved, then it succeeds.
  - Given no internet and a date not on the device, when it is opened, then the app says a connection is needed and nothing changes.
  - Given any entry, when its actions are shown, then there is no delete action.
- **Verify by:** automated test and browser walkthrough
- **Depends on:** FR-002
- **Not included:** approval of corrections

#### FR-006 — Manage employees
- **Behavior:** A manager adds, edits, deactivates and reactivates employees and vacant posts.
- **Rules and limits:**
  - Employee Code is unique, permanent and cannot be edited. Name can be edited.
  - Fields: S.No, Employee Code, Name, Designation, Office, Status (Active, Inactive or Vacant), start date, deactivation date.
  - The start date is the first day a person is listed: the go-live date for the first load, otherwise the day added unless the manager sets another.
  - The deactivation date is the first day they are no longer listed. Reactivation lists them again from that day, and the gap stays excluded.
  - Changing office does not alter past dates.
  - A vacant post has its own code (such as VAC-001), designation and office. To fill it, add the new person and retire the vacant record. A retired post is never listed or counted.
  - Offices come from the predefined list. Changes need internet. S.No follows the uploaded order, and new records get the next number.
- **Acceptance criteria:**
  - Given internet, when an employee with a new code is added, then they appear under their office.
  - Given an employee added on 10-Jan with no other start date, when 9-Jan is opened, then they are not listed.
  - Given an existing code, when it is added again, then it is rejected with a message.
  - Given a deactivation date of 10-Dec, when 10-Dec or later is opened, then the employee is not listed, and earlier entries remain.
  - Given no internet, when a change is attempted, then the app says a connection is needed.
- **Verify by:** automated test and browser walkthrough
- **Depends on:** FR-001, FR-013
- **Not included:** deleting records, office management, transfer history

#### FR-007 — Upload employee list from Excel
- **Behavior:** A manager uploads an Excel file to add and update employees.
- **Rules and limits:** Required columns: S.No, Employee Code, Name, Designation, Office. Optional: Status. Rows match on Employee Code. Employees missing from the file are unchanged. A new deactivation takes the upload date; an existing deactivation date is never overwritten. A blank Status keeps the current one (Active for new rows). Name is optional for Vacant rows. An unknown office is an error. All rows import or none do.
- **Acceptance criteria:**
  - Given a valid 500-row file, when uploaded, then 500 employees appear within 60 seconds.
  - Given a second file with 5 new rows, 3 changed rows and 10 omitted, when uploaded, then 5 are added, 3 updated and 10 unchanged.
  - Given a file with a missing column, duplicate code or unknown office, when uploaded, then nothing changes and each bad row and reason is listed.
  - Given no internet, when an upload is attempted, then the app says a connection is needed.
- **Verify by:** automated test
- **Depends on:** FR-006
- **Not included:** past attendance import

#### FR-008 — Export attendance history to Excel
- **Behavior:** A manager downloads one workbook with all employees and all dates.
- **Rules and limits:**
  - **Sheet 1, Attendance History:** S.No, Employee Code, Name, Designation, Office, then one column per calendar date (DD-MMM-YYYY) from the go-live date to today.
  - Cells hold the status code or HOLIDAY. Not Marked is blank. Dates when the employee was not listed show "-".
  - Vacant posts are listed in a separate block below employees, with no date values.
  - **Sheet 2, Summary Totals:** the same five columns, then one formula column per status code and HOLIDAY, then Working Days Marked (all codes except HOLIDAY, so work on a holiday counts). A final row gives column totals and the number of employees, excluding vacant posts.
  - **Sheet 3, Status Reference:** every code with its full name, plus V, HOLIDAY and blank.
  - **Offline:** only dates held on the device are included, and PARTIAL appears in the file name and on Sheet 1.
- **Acceptance criteria:**
  - Given test data of 3 employees over 7 days, when exported, then the column order, codes and totals match a hand count.
  - Given an employee deactivated on 10-Dec, when exported, then cells from 10-Dec show "-" and earlier values remain.
  - Given no records, when Export is selected, then the app says so and creates no file.
  - Given no internet, when Export is selected, then a missing-data warning shows before download and the file is marked PARTIAL.
- **Verify by:** automated test and manual check in Excel
- **Depends on:** FR-002, FR-006
- **Not included:** filtered or date-range exports

#### FR-009 — Manage status types in the app
- **Behavior:** Dropped (DEC-049). Developer changes are covered by FR-013.
- **Rules and limits:** —
- **Acceptance criteria:**
  - Given a signed-in manager, when they use any screen, then no status type can be added, renamed or hidden.
  - Given a direct request to change status types from a manager session, when sent, then it is refused.
- **Verify by:** browser walkthrough and automated test
- **Depends on:** none
- **Not included:** any status management screen

#### FR-010 — Weekly offs and holidays
- **Behavior:** Saturdays and Sundays are holidays automatically. Managers declare and cancel other holidays.
- **Rules and limits:**
  - A holiday date shows HOLIDAY for every eligible employee without a manager entry.
  - Declared holidays apply to one, several or all offices, for any date from go-live, including future ones. Changes need internet.
  - Cancelling restores what each system HOLIDAY entry held before the declaration; today after the cutoff, Not Marked becomes NA. Manager entries are unchanged.
  - Saturdays and Sundays cannot be cancelled.
- **Acceptance criteria:**
  - Given a Saturday, when an office is opened, then eligible employees without a manager entry show HOLIDAY.
  - Given a holiday declared for one office, when another office is opened, then it is unaffected.
  - Given 5 manager entries on a date, when it is declared a holiday, then a warning shows, the 5 are kept and the rest show HOLIDAY.
  - Given a past date with NA entries that was declared a holiday, when cancelled, then those entries show NA again.
  - Given no internet, when declare or cancel is attempted, then the app says a connection is needed.
- **Verify by:** automated test and browser walkthrough
- **Depends on:** FR-002
- **Not included:** importing public holiday calendars

#### FR-011 — Reports
- **Behavior:** A manager sees per-employee counts of each status and total marked working days.
- **Rules and limits:** Default period is the current month, with All Time and Custom Date Range. Filter by designation. Active employees only unless **Include Inactive** is on. Whole numbers, no percentages. Total marked working days excludes HOLIDAY and Not Marked; a manager status set on a holiday counts. All Time starts at the go-live date.
- **Acceptance criteria:**
  - Given known test data, when Reports opens, then current-month counts match a hand count.
  - Given a designation filter, when applied, then only that designation shows.
  - Given an end date before the start date, when submitted, then an error shows.
  - Given no internet and a period not fully on the device, when chosen, then the app says a connection is needed.
  - Given no records for the period, when chosen, then the app says there are none.
- **Verify by:** automated test and browser walkthrough
- **Depends on:** FR-002, FR-006
- **Not included:** charts, percentages, report download (use FR-008)

#### FR-012 — Automatic NA at cutoff
- **Behavior:** The system sets NA for today's eligible employees who have no entry at the cutoff.
- **Rules and limits:** Cutoff 11:00 local time, changeable by DEV. Working days only, judged per office. Starts on the go-live date. No back-fill of past dates. Recorded as System. Any manager entry replaces it.
- **Acceptance criteria:**
  - Given a working day with 3 unmarked employees, when the time is 11:05, then all 3 show NA by System.
  - Given an employee already marked, when the cutoff runs, then their entry is unchanged.
  - Given a Saturday, Sunday or declared holiday, when the cutoff time passes, then no NA is set.
  - Given the first run fails, when a retry succeeds the same day, then the same NA entries are set once.
  - Given a past date with unmarked employees, when the cutoff runs, then they stay Not Marked.
- **Verify by:** automated test with a controlled clock
- **Depends on:** FR-010
- **Not included:** reminders before the cutoff

#### FR-013 — Developer setup and maintenance commands
- **Behavior:** DEV can create, disable and reset manager accounts; load the office list and first employee file; add or hide status types; and set time zone, cutoff time and go-live date.
- **Rules and limits:** Not reachable from the manager app. A used status can be hidden but not deleted. A password reset or account disable ends that manager's sessions at their next connection.
- **Acceptance criteria:**
  - Given a new username, when the create command runs, then that manager can sign in.
  - Given a duplicate username, when the command runs, then nothing changes and an error shows.
  - Given a password reset, when the manager signs in, then only the new password works.
  - Given a hidden status, when a manager marks attendance, then it cannot be chosen, and old entries still show it.
  - Given the cutoff is changed to 10:00, when the next working day reaches 10:05, then NA has been applied.
- **Verify by:** manual check
- **Depends on:** none
- **Not included:** any admin screen

---

## 5. Quality Requirements

| ID | Area | Measurable target | How to verify |
|---|---|---|---|
| NFR-001 | Performance | 100 employees with 10 exceptions marked in under 2 minutes. An office list of 500 opens from the device within 3 seconds on an Android phone. A 1-year export for 500 employees finishes within 60 seconds | Timed walkthrough with test data |
| NFR-002 | Security | HTTPS only. Every data request without a valid session is refused. Passwords are stored only as salted hashes made with a recognised password-hashing method. Lockout as in FR-001 | Automated tests and configuration review |
| NFR-003 | Privacy and compliance | Staff data is available only to the 3 managers and DEV. No third-party analytics or trackers. No names or leave types in logs. No real staff data in the code repository | Review of requests, logs and repository |
| NFR-004 | Reliability and backup | No saved entry lost in a test of 500 offline entries across app restart and update. Database restorable to a point within the last 7 days | Offline test and one restore rehearsal |
| NFR-005 | Accessibility | Text contrast at least 4.5:1. Touch targets at least 44 × 44 px. Marking works by keyboard on PC. Status is shown as text, not colour alone | Contrast check and walkthrough |
| NFR-006 | Cost and capacity | Zero monthly fees. A simulated day with 500 employees and 3 managers stays within free-plan limits | Usage dashboard after load test |

---

## 6. Data

| Entity | Key fields | Relationships | Created and edited by | Deletion and retention | Sensitive? |
|---|---|---|---|---|---|
| Employee or post | S.No, Employee Code, Name, Designation, Office, Status, listed periods (start and deactivation dates) | Belongs to one office; has many entries | Managers; DEV (first load) | Never deleted; kept indefinitely | Yes, personal |
| Office | Name | Has many employees and holidays | DEV | Kept | No |
| Attendance entry | Employee Code, date, status code, set by, edit time, optional reason | One per employee per date | Managers; system | Never deleted | Yes, includes medical and maternity leave |
| Entry history | Employee Code, date, old status, new status, who, when, reason | Belongs to an entry | System | Append-only; never deleted | Yes |
| Status type | Code, full name, hidden flag | Used by entries | DEV | Hidden, never deleted once used | No |
| Holiday | Date, offices | Affects entries | Managers | Cancellation is recorded | No |
| Manager account | Username, password hash, enabled flag, sessions | Author of entries | DEV | Disabled, never deleted | Yes |
| Settings | Time zone, cutoff time, go-live date | Used by the cutoff job | DEV | Current values kept | No |
| Pending change (on device) | Entry change, author, edit time | Becomes an entry after sync | App | Removed from the queue once the server confirms | Yes |

**Data rules:** Employee Code is unique and links all history. One active status per employee per date. No hard deletes of employees or attendance. A status reverted by Clear or a holiday cancel is recorded in history.

---

## 7. Interfaces and Integrations

### 7.1 Operations

| Operation | Input | Output | Who can call | Serves |
|---|---|---|---|---|
| Sign in or out | Username, password | Session | Manager | FR-001 |
| Load working data | Session, date range | Employees, holidays, entries, history | Manager | FR-004, FR-005 |
| Send changes | Entry changes with edit times | Accepted and current values | Manager | FR-002, FR-003, FR-004, FR-005 |
| Change employees | Record or Excel rows | Saved list or row errors | Manager | FR-006, FR-007 |
| Declare or cancel holiday | Date, offices | Updated holiday and entries | Manager | FR-010 |
| Export | Session | Workbook | Manager | FR-008 |
| Get report | Period, designation, inactive toggle | Counts per employee | Manager | FR-011 |
| Apply cutoff | Current date and time | NA entries | System only | FR-012 |
| Maintain system | Command and values | Result or error | DEV only | FR-013 |

### 7.2 Third-Party Services

| Service | Used for | Account owner | If unavailable | Serves |
|---|---|---|---|---|
| Cloudflare (free plan) | App hosting, server, database, scheduled job | DEV | Marking continues offline and queues. First sign-in, employee changes and holidays wait. Export and reports use device data only where allowed | FR-001 to FR-013 |

---

## 8. Technical Direction

### 8.1 Stack

| Layer | Choice and version | Why |
|---|---|---|
| Language and runtime | TypeScript 7.1 for app and server; Cloudflare Workers runtime; Node.js 22.19 or newer for build tools | One language throughout |
| Frameworks | React 19.3, built with Vite 8.4 | Widely used and well documented |
| Client or interface | Installable web app (PWA) using vite-plugin-pwa 2.0 | Offline use without an app store |
| Backend | Hono 5.0 on Cloudflare Workers, with a Cron Trigger for the cutoff | Small and built for this host |
| Data storage | Cloudflare D1; Dexie 4.4 over the browser's IndexedDB on the device | Free; supports offline cache and queue |
| Key libraries and services | SheetJS Community Edition 0.20.x, installed from the vendor's own site, run on the device. Tests: Vitest 4.1 with Cloudflare's test pool 0.23, Playwright 1.66 | The npm copy of SheetJS is outdated with known flaws. The test pool does not yet support Vitest 5 |
| Password handling | Slow hashing (PBKDF2-SHA256, at least 600,000 rounds) runs on the device; the server stores only a salted hash of the result | The free plan allows 10 ms of server processing per request |
| Hosting or distribution | Cloudflare Workers free plan serving app and server, deployed with Wrangler 4 | DEC-013 |

### 8.2 System Overview

| Component | Responsibility | Talks to |
|---|---|---|
| Web app | Screens, Excel read and write | Device store, server |
| Device store | Cache and pending changes | Web app |
| Server | Sign-in, rules, sync, reports | Web app, database |
| Database | Permanent records and history | Server, cutoff job, developer commands |
| Cutoff job | NA and holiday handling | Database |
| Developer commands | Accounts, offices, statuses, settings | Database |

**Typical flow:** A manager marks on the device, the change is stored locally, sent to the server, saved with history, then downloaded by other devices.

### 8.3 Conventions
- **Setup, run, test, and build commands:** `npm install`, `npm run dev`, `npm test`, `npm run build`, `npm run deploy`. FR-013: `npm run seed`, `npm run manager:add`, `npm run manager:reset`, `npm run manager:disable`, `npm run status:add`, `npm run status:hide`, `npm run settings:set`.
- **Folder structure:** The first office list and employee file go in `/seed/`. Otherwise builder's choice.
- **Naming and code style:** Builder's choice, applied consistently.
- **Testing:** Every acceptance criterion has an automated test or a recorded manual check.
- **Errors and logging:** Users see a plain-language message. Logs hold no names or leave types.
- **Configuration and secrets:** Secrets stay in the host's secret store. Seed files with real staff data are never committed.
- **Git workflow:** Commit per requirement, naming its ID.

### 8.4 Agent Boundaries

| Tier | Rules |
|---|---|
| Always | Run tests before committing. Test offline behaviour after sync changes. Use made-up staff data in tests |
| Ask first | Any behaviour this PRD does not define, any new paid or third-party service, any data model change, weakening password protection or changing host to fit free limits |
| Never | Build a non-goal, edit requirements or acceptance criteria to make them pass, commit secrets or staff data, delete attendance history |

---

## 9. Optional Modules

### 9.1 UI and Screens
- **Screens and the purpose of each:** Sign in. Attendance (date, office, list, Mark All Present, status picker, entry history). Employees (list, edit, upload). Holidays (declare, cancel). Reports. Export (action and offline warning).
- **Empty, loading, and error states:** "No employees in this office", "No records", "Connection needed", loading indicator during download, pending count, stale-queue banner, row-level upload errors.
- **Design source and style:** No design file. Plain, high-contrast layout.
- **Screen sizes and themes:** Phone from 360 px wide; PC from 1280 px. Light theme only.

### 9.2 Authentication
- **Sign-in methods:** Username and password.
- **Account lifecycle:** DEV creates, resets and disables accounts (FR-013). No self-signup.
- **Session behavior:** 30 days, renewed while online. Expiry asks for sign-in once online and keeps queued changes; offline marking continues.

### 9.5 Notifications and Background Jobs

| Job | Schedule or event | What it does | On failure |
|---|---|---|---|
| Cutoff (FR-012) | Daily at cutoff time, working days | Sets NA for today's unmarked | Retries the same day |
| Weekly off and holiday (FR-010) | Start of each holiday, or on declaration | Shows HOLIDAY for eligible employees | Retries; the date still shows HOLIDAY in the app |

---

## 10. Delivery

### 10.1 Build Rules
- Build one phase at a time, starting each from this file.
- Before starting a phase, state what will be built and how it will be checked.
- Track results in a separate `progress.json` that lists every FR and NFR ID, all starting as failed. The builder changes only pass or fail, and marks pass only after an end-to-end check.
- A separate agent or session reviews the work: after each phase, or once at the end for Small projects.

### 10.2 Phases

| Phase | Goal | Exit check | Verify by |
|---|---|---|---|
| 1 | All Must requirements, built in this order: (a) skeleton, sign-in, offline marking and sync; (b) employees and upload; (c) holidays and cutoff; (d) history, reports and export | All acceptance criteria and NFR targets pass | Automated tests, two-device offline walkthrough, load test with 500 employees |

### 10.3 Definition of Done
- [ ] Every Must and Should requirement passes all its acceptance criteria
- [ ] Every workflow works end to end, including its failure paths
- [ ] Every quality target is verified
- [ ] Every item under "Finished product" is delivered
- [ ] Nothing outside scope was built
- [ ] Sections 6-8 match what was built

---

## 11. Open Items

| ID | Type | Item | Blocks | Answer or mitigation |
|---|---|---|---|---|
| OQ-001 | Question | Vercel's free Hobby plan is for non-commercial personal use only | Hosting (8) | Resolved by DEC-013 |
| OQ-002 | Question | Where is data stored? | Data (6), stack (8) | Resolved by DEC-003 |
| OQ-003 | Question | Does "offline" mean sync later, or never use the internet? | Scope (2), data (6), stack (8) | Resolved by DEC-010 |
| OQ-007 | Question | Exact time zone string, start date, and whether `11:00 AM` cutoff runs same-day or T+1 | FR-002, FR-004, 8 | Resolved by `DEC-041` & `DEC-053`: **today's** unmarked entries at **11:00 AM** local time (configurable) |
| OQ-008 | Question | Exact office master list and initial employee upload file | FR-006, FR-007 | Resolved by `DEC-055`: DEV supplies file in designated folder and seeds D1 via one-time local script (or in-app upload) |
| RSK-001 | Risk | Entries saved offline exist only on that device until synced, and browsers can clear stored data | Reliability (5) | Pending count + >24h stale-queue warning banner (`DEC-048`), auto-sync, install PWA. No reminder feature needed (`DEC-056`) |
| ASM-001 | Assumption | Leave types are recorded but balances are not tracked | Features (4) | Confirmed (`DEC-051`) |
| ASM-002 | Assumption | English only, one time zone, PC means Windows, no fixed deadline | Limits (2.2) | Confirmed (`DEC-051`) |
| ASM-003 | Assumption | Employee list changes and holiday declarations need internet; leave types are Dev-side; marking/correcting work offline | Workflows (3), FR-006, FR-007, FR-010 | Updated & confirmed (`DEC-049`, `DEC-051`) |
| ASM-004 | Assumption | A forgotten password is reset by another manager, with no email service | FR-001 | Amended by `DEC-054`: **Dev-side reset only** |
| ASM-005 | Assumption | A holiday can apply to all offices or one; existing entries are kept when a holiday is declared late | FR-010 | Confirmed (`DEC-042`, `DEC-051`) |
| ASM-006 | Assumption | "Not attended" means absent and differs from "Not marked" | FR-002 | Confirmed by Q28; Not Marked becomes `NA` at cutoff |
| OQ-004 | Question | Excel layout: register grid, long list, or both | FR-008 | Resolved by DEC-046 |
| OQ-005 | Question | Add Present and Half day? | FR-002 | Resolved by DEC-024 |
| OQ-006 | Question | Is Vacant an empty post or a daily status? | FR-006 | Resolved by DEC-025 |
| OQ-009 | Question | Is this a government or regulated organisation? Such bodies may be required to use approved cloud providers that store data in India | Go-live with real staff data | Confirm with your IT department before building. If Cloudflare is not allowed, revisit DEC-013 |
| OQ-010 | Question | DEV must supply the office list, employee file, 3 usernames, go-live date and Cloudflare account | Go-live | Supply before build step (b) |
| RSK-002 | Risk | The free plan limits database queries and processing time per request, which affects bulk marking, upload, sync and password checks | NFR-006 | Batch bulk actions; test with 500 employees and sign-in in build step (a). Slow password hashing runs on the device (CR-013) |
| RSK-003 | Risk | Full-history export and All Time reports read more data every year, against a daily free limit | FR-008, FR-011, NFR-006 | Check usage yearly; reuse data already on the device |
| RSK-004 | Risk | Only DEV can reset passwords | FR-001 | Other managers keep working; agree a DEV contact |
| ASM-007 | Assumption | 8-character minimum password; 5 wrong attempts lock for 15 minutes; reset or disable ends sessions | FR-001, FR-013 | Owner to correct if wrong |
| ASM-008 | Assumption | Employees can be reactivated; a vacant post is filled by adding the person and retiring the post | FR-006 | Owner to correct if wrong |
| ASM-009 | Assumption | In uploads, an unknown office is an error and an Inactive row takes the upload date | FR-007 | Owner to correct if wrong |
| ASM-010 | Assumption | Holidays can be declared for past or future dates | FR-010 | Owner to correct if wrong |
| ASM-011 | Assumption | A failed cutoff run retries the same day; a fully missed day stays Not Marked | FR-012 | Owner to correct if wrong |
| ASM-012 | Assumption | Mark All Present asks for confirmation; managers can view an entry's history | FR-003, FR-005 | Owner to correct if wrong |
| ASM-013 | Assumption | Speed, accessibility, screen size and theme targets; records kept indefinitely | 5, 6, 9.1 | Owner to correct if wrong |

---

## 12. Decisions and Changes

Section references in DEC-001 to DEC-056 use version 1.0 numbering.

| ID | Date | Decision or change | Reason | Affects | Status |
|---|---|---|---|---|---|
| DEC-001 | 2026-12-27 | Managers mark attendance for their teams | Owner's choice | 1, 3, 9.2 | Amended by DEC-015 |
| DEC-002 | 2026-12-27 | Design for 100–500 employees with daily attendance | Owner's choice | 2.2, 6 | Agreed |
| DEC-003 | 2026-12-27 | Use a database instead of an Excel file, with export to Excel | Owner allowed it; Vercel cannot permanently write files | 4, 6, 8 | Agreed |
| DEC-004 | 2026-12-27 | All services on free plans | Owner's choice | 2.2, 8 | Agreed |
| DEC-005 | 2026-12-27 | App must be usable offline | Owner's choice | 2, 3, 8 | Agreed |
| DEC-006 | 2026-12-27 | Only deliverable is the live web app | Owner's choice | 1, 10 | Agreed |
| DEC-007 | 2026-12-27 | Success: whole team marked in under 2 minutes | Owner's choice | 1, 5 | Amended by DEC-017 |
| DEC-008 | 2026-12-27 | Start with the employee list uploaded from Excel, no past records | Owner's choice | 4, 6 | Agreed |
| DEC-009 | 2026-12-27 | Include mark all present, then change exceptions | Proposed; owner did not object | 4 | Agreed |
| DEC-010 | 2026-12-27 | Work offline and sync when the connection returns | Owner's choice | 2, 6, 8 | Agreed |
| DEC-011 | 2026-12-27 | Devices are Android phones and PCs | Owner's choice | 2.2, 9.1 | Agreed |
| DEC-012 | 2026-12-27 | Scope is attendance marking only, with multiple leave types (casual, earned, medical and more) | Owner's choice | 2, 4 | Agreed |
| DEC-013 | 2026-12-27 | Host app and database on Cloudflare's free plan | Proposed; owner did not object | 8 | Agreed |
| DEC-014 | 2026-12-27 | The 3 managers are the only users and share one full-access role; no separate admin | Owner's choice | 2.2, 3, 9.2 | Agreed |
| DEC-015 | 2026-12-27 | Any manager can mark any employee; no assigned teams | Owner's choice | 1, 3, 4 | Agreed |
| DEC-016 | 2026-12-27 | Any manager can correct past entries at any time, with history kept | Follows from DEC-014 | 3, 4, 6 | Agreed |
| DEC-017 | 2026-12-27 | Success: 100 employees, including 10 exceptions, marked in under 2 minutes | Proposed; owner did not object | 1, 5 | Agreed |
| DEC-018 | 2026-12-27 | Each manager has their own email and password | Owner's choice | 3, 9.2 | Amended by DEC-050 |
| DEC-019 | 2026-12-27 | Group employees by office location | Owner's choice | 3, 4, 6 | Agreed |
| DEC-020 | 2026-12-27 | Departed employees are marked inactive and history is kept | Owner's choice | 3, 4, 6 | Agreed; clarified by DEC-045 |
| DEC-021 | 2026-12-27 | Statuses: Casual leave, Earned leave, Medical leave, Restricted holiday, Un-earned leave, Compensate holiday, Maternity leave, Permission, Special permission, Deputation, Other duty, Camp, Vacant, Training, Not attended | Owner's list | 4, 6 | Agreed |
| DEC-022 | 2026-12-27 | Saturday and Sunday are holidays by default; managers can declare other holidays | Owner's choice | 3, 4 | Agreed; clarified by DEC-042 |
| DEC-023 | 2026-12-27 | Excel export by day, week, month or custom period | Owner's choice | 4 | Amended by DEC-039 |
| DEC-024 | 2026-12-27 | Add Present (`P`) to the original 15 confirmed statuses; Half Day is deferred | Owner's choice (Q19) | FR-002, 6 | Agreed |
| DEC-025 | 2026-12-27 | Vacant (`V`) is an unfilled post, not an employee; exclude vacant posts from attendance marking | Owner's choice (Q20) | FR-002, FR-006, 6 | Agreed; clarified by DEC-044 |
| DEC-026 | 2026-12-27 | Employee Code is the unique permanent identifier; Name is the display name | Owner's choice (Q21) | FR-006, 6 | Agreed |
| DEC-027 | 2026-12-27 | Offices are predefined for the initial version; dynamic offices and transfer history are future scope | Owner's choice (Q22) | FR-006, 6 | Agreed |
| DEC-028 | 2026-12-27 | Daily marking uses Mark All Present followed by exception editing; changes save automatically | Owner's choice (Q23) | WF-002, FR-002, FR-003 | Agreed |
| DEC-029 | 2026-12-27 | All managers may mark/correct any employee; latest change is active and prior changes remain in conflict/audit history | Owner's choice (Q24) | WF-003, FR-004, FR-005, 6 | Agreed; clarified by DEC-048 |
| DEC-030 | 2026-12-27 | No attendance locking; any past date can be corrected at any time with audit history | Owner's choice (Q25) | WF-004, FR-005 | Agreed |
| DEC-031 | 2026-12-27 | Attendance entries cannot be deleted; corrections only | Owner's choice (Q26) | FR-005, 6 | Agreed |
| DEC-032 | 2026-12-27 | Attendance can be marked only for today and past dates; future dates are disallowed | Owner's choice (Q27) | WF-002, FR-002 | Agreed |
| DEC-033 | 2026-12-27 | Missing attendance is automatically set to `NA` at the end of each working day; until then it is Not Marked | Owner's choice (Q28) | WF-002, FR-002, 6 | Agreed; clarified by DEC-040, DEC-041 |
| DEC-034 | 2026-12-27 | One attendance status per employee per date | Owner's choice (Q29) | FR-002, 6 | Agreed |
| DEC-035 | 2026-12-27 | Correction reason is optional | Owner's choice (Q30) | WF-004, FR-005, 6 | Agreed |
| DEC-036 | 2026-12-27 | Reports provide employee-wise attendance totals and can be filtered by designation | Owner's choice (Q31–Q32) | FR-008, 4 | Agreed; clarified by DEC-047 |
| DEC-037 | 2026-12-27 | Excel export includes attendance codes, full status names and summary totals | Owner's choice (Q33) | WF-006, FR-008 | Agreed; clarified by DEC-046 |
| DEC-038 | 2026-12-27 | Initial export is the entire employee list in one continuous history file; additional export options are deferred | Owner's choice (Q34) | WF-006, FR-008, 6 | Agreed; clarified by DEC-046 |
| DEC-039 | 2026-12-27 | Replace the prior period/office-filtered export as the initial export workflow with the continuous employee attendance history layout; retain DEC-023 as the superseded historical decision | Owner approval (A) | WF-006, FR-008, 6, 11 | Agreed; DEC-023 amended |
| DEC-040 | 2026-12-27 | At end of each working day, automatically convert eligible employees still Not Marked to `NA` | Owner approval (B) | WF-002, FR-002, 5, 6 | Agreed; clarified by DEC-041 |
| DEC-041 | 2026-12-27 | Set automatic `NA` cutoff to **11:00 AM** local time (configurable; may change later), starting on go-live date | Owner answer (Q1) | WF-002, FR-002, 6.6, 11 | Agreed; clarified by DEC-053 |
| DEC-042 | 2026-12-27 | Skip auto-`NA` on Sat, Sun, and declared holidays; set **`HOLIDAY`** on every eligible entry; Sat and Sun are always `HOLIDAY` by default | Owner answer (Q2) | WF-002, WF-008, FR-002, FR-010, 6.4 | Agreed |
| DEC-043 | 2026-12-27 | Excel upload requires `S.No`, `Employee Code`, `Name`, `Designation`, `Office` + optional `Status`; re-uploads upsert by `Employee Code` without auto-deactivating omitted rows | Owner answer (Q3) | WF-005, FR-007 | Agreed |
| DEC-044 | 2026-12-27 | Store vacant posts with unique post code (`VAC-xxx`), `Designation`, `Office`, `Vacant` flag; exclude from marking/Mark All Present; display separately in export and exclude from headcount totals | Owner answer (Q4) | FR-006, FR-008, 6.1, 6.5 | Agreed |
| DEC-045 | 2026-12-27 | Record `deactivated_date` to stop auto-`NA` onward; keep inactive rows in export with blank/`-` after deactivation; default Reports to Active only with "Include Inactive" toggle; consistent `S.No` sequence | Owner answer (Q5) | WF-005, FR-006, FR-008, 6.1 | Agreed |
| DEC-046 | 2026-12-27 | Use a 3-sheet Excel workbook: `Attendance History` (`DD-MMM-YYYY` headers, blanks for Not Marked), `Summary Totals` (`COUNTIF`), `Status Reference` | Owner answer (Q6) | WF-006, FR-008, 6.5 | Agreed |
| DEC-047 | 2026-12-27 | In-app Reports default to Current Month with All Time and Custom Date Range toggles; integer counts + marked working days (excluding `HOLIDAY` and Not Marked); no percentages | Owner answer (Q7) | 4.2 Reports | Agreed |
| DEC-048 | 2026-12-27 | Cache full employee list + **last 30 days** attendance offline (older dates online on demand); resolve conflicts by actual edit timestamp (server clock-offset adjusted); offline manager entry beats auto-`NA`; warning banner if unsynced queue > 24 hours | Owner answer (Q8) | WF-001, WF-003, WF-004, FR-004, 5 | Agreed |
| DEC-049 | 2026-12-27 | Move leave-type/status management out of Manager UI to **Dev-side only** (code/DB config) | Owner answer (Q9) | 2.1 (`NG-012`), 3.1, WF-007, FR-009, `ASM-003` | Agreed |
| DEC-050 | 2026-12-27 | Switch manager login to **username + password**, **30-day session** (auto-refreshed online); adding new managers is **Dev-side only** | Owner answer (Q10) | 2.1 (`NG-013`), 3.1, WF-001, FR-001, 9.2 | Agreed; DEC-018 amended |
| DEC-051 | 2026-12-27 | Confirm `ASM-001` and `ASM-002`; make holiday declarations **online-only** | Owner answer (Q11) | WF-008, FR-010, `ASM-001`–`ASM-003` | Agreed |
| DEC-052 | 2026-12-27 | Assign PRD Owner as **DEV** (code-level root access); assign all active manager features (`FR-001`–`FR-008`, `FR-010`) to Phase 1 | Owner answer (Q12) | Header, 3.1, 4.1, 10 | Agreed |
| DEC-053 | 2026-12-27 | Clarify `11:00 AM` auto-`NA` cutoff applies to **today's** unmarked working-day entries | Owner final input (1) | WF-002, FR-002, 6.6, 8, `OQ-007` | Agreed |
| DEC-054 | 2026-12-27 | Move forgotten password resets to **Dev-side only** (no peer-manager reset in UI) | Owner final input (2) | 2.1 (`NG-014`), 3.1, WF-001, FR-001, `ASM-004` | Agreed |
| DEC-055 | 2026-12-27 | DEV will place initial office/employee files in a designated local folder; seed Cloudflare D1 via one-time local script (or in-app upload) | Owner final input (3) | 6.6, 8, `OQ-008` | Agreed |
| DEC-056 | 2026-12-27 | No manual Excel backup reminders needed | Owner final input (4) | 2.1 (`NG-015`), `RSK-001` | Agreed |
| CR-001 | 2026-12-27 | Mark All Present also fills system-set NA, never a manager's entry or HOLIDAY, including at sync | After the 11:00 cutoff it would otherwise mark nobody | WF-002, FR-003, FR-012 | Proposed |
| CR-002 | 2026-12-27 | Managers can cancel a declared holiday | A mistaken holiday had no undo and entries cannot be deleted | WF-008, FR-010 | Proposed |
| CR-003 | 2026-12-27 | A manager can change a HOLIDAY entry, and an individual manager edit beats a system HOLIDAY | People may work on holidays or be marked offline | FR-002, FR-004, FR-010 | Proposed |
| CR-004 | 2026-12-27 | Add FR-011 (reports), FR-012 (cutoff), FR-013 (developer commands), WF-009 to WF-011 and module 9.5; mark FR-009 Dropped | Scope rule 1 excludes behaviour without an ID | 3, 4, 9 | Proposed |
| CR-005 | 2026-12-27 | Deactivation date is the first unlisted day; export shows "-" from then; vacant posts go in a block below employees | v1.0 conflicted or offered two options | FR-002, FR-006, FR-008 | Proposed |
| CR-006 | 2026-12-27 | 15 selectable statuses; V is a post marker only | v1.0 counted V as a status and also excluded it | FR-002, 6 | Proposed |
| CR-007 | 2026-12-27 | Restore the template structure: acceptance criteria, NFR IDs, data, interface and delivery tables, agent boundaries | Required by the template | 1-10 | Proposed |
| CR-008 | 2026-12-27 | Adopt the defaults in ASM-007 to ASM-013 | Needed to build without guessing | 3-9 | Proposed |
| CR-009 | 2026-12-27 | Attendance, reports and export start at the go-live date | One wrong-year entry would bloat every export; past records are not imported | FR-002, FR-008, FR-010, FR-011 | Proposed |
| CR-010 | 2026-12-27 | Add a Clear action that restores the system value and keeps history | A status on the wrong date could never be undone | FR-002, FR-005 | Proposed |
| CR-011 | 2026-12-27 | Add an employee start date and keep inactive gaps excluded | New joiners would be marked for days before they joined | FR-006, 6 | Proposed |
| CR-012 | 2026-12-27 | Define rejected changes, marking after offline session expiry, holiday cancel restore, PARTIAL offline export, upload blanks and summary columns | Gaps found in independent review | FR-001, FR-004, FR-007, FR-008, FR-010 | Proposed |
| CR-013 | 2026-12-27 | Fix the language, frameworks, libraries, password handling and commands | Owner expects a finalized stack | 8.1, 8.3 | Proposed |
