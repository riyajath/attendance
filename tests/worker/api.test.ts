import { env } from 'cloudflare:test';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  deriveClientDigest,
  hashServerDigest,
  randomHex,
} from '../../shared/crypto';
import { addDays, getLocalDateAndTime, isWeekend } from '../../shared/date';
import { app } from '../../worker/src/index';
import { runScheduledJobs } from '../../worker/src/jobs';
import type { Env } from '../../worker/src/env';

type TestEnv = Env & { TEST_INITIAL_SQL: string };
const testEnv = env as unknown as TestEnv;

async function execSqlScript(db: D1Database, sql: string) {
  // Remove -- line comments and split statements safely
  const cleaned = sql
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');
  const stmts = cleaned
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const s of stmts) {
    await db.prepare(s).run();
  }
}

async function seedUser(username: string, password: string, enabled = 1) {
  const passwordSalt = randomHex(16);
  const serverSalt = randomHex(16);
  const digest = await deriveClientDigest(password, passwordSalt, 600_000);
  const hash = await hashServerDigest(serverSalt, digest);
  const now = new Date().toISOString();
  const res = await testEnv.DB.prepare(
    `INSERT INTO users (username, password_salt, server_salt, password_hash, enabled, failed_attempts, locked_until, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 0, NULL, ?, ?)`,
  )
    .bind(username, passwordSalt, serverSalt, hash, enabled, now, now)
    .run();
  return { id: Number(res.meta.last_row_id), passwordSalt, digest };
}

function lastWeekdayOnOrBefore(dateStr: string): string {
  let d = dateStr;
  while (isWeekend(d)) d = addDays(d, -1);
  return d;
}

async function loginCookie(username: string, password: string): Promise<string> {
  const chRes = await req('/api/auth/challenge', {
    method: 'POST',
    body: JSON.stringify({ username }),
  });
  expect(chRes.status).toBe(200);
  const { salt, iterations } = (await chRes.json()) as { salt: string; iterations: number };
  const digest = await deriveClientDigest(password, salt, iterations);

  const loginRes = await req('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, digest }),
  });
  expect(loginRes.status).toBe(200);
  const setCookie = loginRes.headers.get('set-cookie') ?? '';
  return setCookie.split(';')[0];
}

function req(path: string, init: RequestInit = {}, cookie?: string): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (cookie) headers.set('Cookie', cookie);
  return Promise.resolve(app.fetch(new Request(`https://example.test${path}`, { ...init, headers }), testEnv));
}

describe('Employee Attendance Worker API (FR-001–FR-013)', () => {
  beforeAll(async () => {
    await execSqlScript(testEnv.DB, testEnv.TEST_INITIAL_SQL);
  });

  beforeEach(async () => {
    await testEnv.DB.batch([
      testEnv.DB.prepare('DELETE FROM entry_history'),
      testEnv.DB.prepare('DELETE FROM attendance_entries'),
      testEnv.DB.prepare('DELETE FROM holidays'),
      testEnv.DB.prepare('DELETE FROM employee_listed_periods'),
      testEnv.DB.prepare('DELETE FROM employees'),
      testEnv.DB.prepare('DELETE FROM offices'),
      testEnv.DB.prepare('DELETE FROM sessions'),
      testEnv.DB.prepare('DELETE FROM users'),
      testEnv.DB.prepare('DELETE FROM job_runs'),
      testEnv.DB.prepare("UPDATE settings SET value = '2026-01-01' WHERE key = 'go_live_date'"),
      testEnv.DB.prepare("UPDATE settings SET value = '11:00' WHERE key = 'cutoff_time'"),
      testEnv.DB.prepare("UPDATE settings SET value = 'Asia/Kolkata' WHERE key = 'timezone'"),
    ]);

    const now = new Date().toISOString();
    await testEnv.DB.batch([
      testEnv.DB.prepare('INSERT INTO offices (id, name, created_at) VALUES (1, ?, ?)').bind('Head Office', now),
      testEnv.DB.prepare('INSERT INTO offices (id, name, created_at) VALUES (2, ?, ?)').bind('North Branch', now),
    ]);
  });

  it('FR-001: enforces auth, decoy salt, 5-attempt lockout, and FR-009 dev-only refusal', async () => {
    // Unauthenticated data call refused
    const unauth = await req('/api/bootstrap?days=30');
    expect(unauth.status).toBe(401);

    // Unknown user gets deterministic decoy salt
    const decoy1 = (await (await req('/api/auth/challenge', { method: 'POST', body: JSON.stringify({ username: 'ghost' }) })).json()) as { salt: string };
    const decoy2 = (await (await req('/api/auth/challenge', { method: 'POST', body: JSON.stringify({ username: 'ghost' }) })).json()) as { salt: string };
    expect(decoy1.salt).toBe(decoy2.salt);
    expect(decoy1.salt).toMatch(/^[0-9a-f]{32}$/);

    // Seed USER and test 5 failed attempts lockout
    const { digest: goodDigest } = await seedUser('alice', 'CorrectHorse1!');
    for (let i = 0; i < 4; i++) {
      const bad = await req('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: 'alice', digest: 'bad-digest' }),
      });
      expect(bad.status).toBe(401);
    }
    const fifth = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username: 'alice', digest: 'bad-digest' }),
    });
    expect(fifth.status).toBe(423);

    // Even right password refused during lockout
    const lockedGood = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username: 'alice', digest: goodDigest }),
    });
    expect(lockedGood.status).toBe(423);

    // Unlock and login; confirm /api/status-types mutation refused (FR-009 dropped)
    await testEnv.DB.prepare('UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE username = ?')
      .bind('alice')
      .run();
    const cookie = await loginCookie('alice', 'CorrectHorse1!');
    const refused = await req(
      '/api/status-types',
      { method: 'POST', body: JSON.stringify({ code: 'X', name: 'X' }) },
      cookie,
    );
    expect(refused.status).toBe(403);
    const errBody = (await refused.json()) as { error: { code: string } };
    expect(errBody.error.code).toBe('FORBIDDEN_DEV_ONLY');
  });

  it('FR-002/FR-003/FR-004/FR-005: handles individual edits, Mark All Present, carry-forward, conflicts, Clear, and history', async () => {
    await seedUser('usera', 'PasswordA1!');
    await seedUser('userb', 'PasswordB1!');
    const cookieA = await loginCookie('usera', 'PasswordA1!');
    const cookieB = await loginCookie('userb', 'PasswordB1!');

    const today = lastWeekdayOnOrBefore(getLocalDateAndTime(new Date(), 'Asia/Kolkata').date);
    // Set go_live_date well before today
    await testEnv.DB.prepare("UPDATE settings SET value = '2026-01-01' WHERE key = 'go_live_date'").run();

    // Add 3 employees + 1 vacant post
    await req('/api/employees', { method: 'POST', body: JSON.stringify({ employeeCode: 'E1', name: 'One', designation: 'Clerk', officeId: 1, status: 'Active', startDate: '2026-01-01' }) }, cookieA);
    await req('/api/employees', { method: 'POST', body: JSON.stringify({ employeeCode: 'E2', name: 'Two', designation: 'Clerk', officeId: 1, status: 'Active', startDate: '2026-01-01' }) }, cookieA);
    await req('/api/employees', { method: 'POST', body: JSON.stringify({ employeeCode: 'E3', name: 'Three', designation: 'Officer', officeId: 1, status: 'Active', startDate: '2026-01-01' }) }, cookieA);
    await req('/api/employees', { method: 'POST', body: JSON.stringify({ employeeCode: 'VAC-1', designation: 'Clerk', officeId: 1, status: 'Vacant' }) }, cookieA);

    // Pre-insert a system_carry_forward EL row for E2 today
    await testEnv.DB.prepare(
      `INSERT INTO attendance_entries (employee_code, work_date, status_code, source, set_by, server_updated_at)
       VALUES ('E2', ?, 'EL', 'system_carry_forward', NULL, ?)`,
    ).bind(today, new Date().toISOString()).run();

    // USER A marks E1 = CL at t1
    const t1 = new Date(Date.now() - 60_000).toISOString();
    const syncA = await req(
      '/api/sync',
      {
        method: 'POST',
        body: JSON.stringify({
          mutations: [
            { clientMutationId: 'm1', employeeCode: 'E1', workDate: today, action: 'set', statusCode: 'CL', clientEditAt: t1, clockOffsetMs: 0 },
            // Rejected: vacant post not listed
            { clientMutationId: 'm-vac', employeeCode: 'VAC-1', workDate: today, action: 'set', statusCode: 'P', clientEditAt: t1, clockOffsetMs: 0 },
          ],
        }),
      },
      cookieA,
    );
    const resA = (await syncA.json()) as { results: Array<{ clientMutationId: string; status: string; code?: string }> };
    expect(resA.results.find((r) => r.clientMutationId === 'm1')?.status).toBe('accepted');
    expect(resA.results.find((r) => r.clientMutationId === 'm-vac')?.status).toBe('rejected');
    expect(resA.results.find((r) => r.clientMutationId === 'm-vac')?.code).toBe('EMPLOYEE_NOT_LISTED');

    // USER B sends Mark All Present for E1, E2, E3 (E1=CL user, E2=EL carry-forward must be skipped!)
    const t2 = new Date(Date.now() - 30_000).toISOString();
    const syncBulk = await req(
      '/api/sync',
      {
        method: 'POST',
        body: JSON.stringify({
          mutations: [
            { clientMutationId: 'b1', employeeCode: 'E1', workDate: today, action: 'bulk_mark', clientEditAt: t2, clockOffsetMs: 0 },
            { clientMutationId: 'b2', employeeCode: 'E2', workDate: today, action: 'bulk_mark', clientEditAt: t2, clockOffsetMs: 0 },
            { clientMutationId: 'b3', employeeCode: 'E3', workDate: today, action: 'bulk_mark', clientEditAt: t2, clockOffsetMs: 0 },
          ],
        }),
      },
      cookieB,
    );
    const resBulk = (await syncBulk.json()) as { results: Array<{ clientMutationId: string; status: string }> };
    expect(resBulk.results.find((r) => r.clientMutationId === 'b1')?.status).toBe('dropped');
    expect(resBulk.results.find((r) => r.clientMutationId === 'b2')?.status).toBe('dropped');
    expect(resBulk.results.find((r) => r.clientMutationId === 'b3')?.status).toBe('accepted');

    // Conflict: older edit from USER B loses to USER A's newer edit; newer edit wins with reason
    const tOlder = new Date(Date.now() - 120_000).toISOString();
    const tNewer = new Date(Date.now() - 5_000).toISOString();
    await req(
      '/api/sync',
      {
        method: 'POST',
        body: JSON.stringify({
          mutations: [
            { clientMutationId: 'old', employeeCode: 'E1', workDate: today, action: 'set', statusCode: 'O', clientEditAt: tOlder, clockOffsetMs: 0 },
            { clientMutationId: 'new', employeeCode: 'E1', workDate: today, action: 'set', statusCode: 'ML', reason: 'Doctor visit', clientEditAt: tNewer, clockOffsetMs: 0 },
          ],
        }),
      },
      cookieB,
    );

    const histRes = await req(`/api/attendance/E1/${today}/history`, {}, cookieA);
    const histBody = (await histRes.json()) as { history: Array<{ new_status: string; old_status: string | null; reason: string | null }> };
    expect(histBody.history.some((h) => h.new_status === 'ML' && h.reason === 'Doctor visit')).toBe(true);
    expect(histBody.history.some((h) => h.new_status === 'CL' && h.old_status === 'O')).toBe(true);

    // Clear E1 returns to Not Marked (or NA if after cutoff) and logs cleared value
    await req(
      '/api/sync',
      {
        method: 'POST',
        body: JSON.stringify({
          mutations: [
            { clientMutationId: 'clr', employeeCode: 'E1', workDate: today, action: 'clear', clientEditAt: new Date().toISOString(), clockOffsetMs: 0 },
          ],
        }),
      },
      cookieA,
    );
    const histAfterClear = (await (await req(`/api/attendance/E1/${today}/history`, {}, cookieA)).json()) as {
      history: Array<{ action: string; old_status: string | null }>;
    };
    expect(histAfterClear.history[0].action).toBe('clear');
    expect(histAfterClear.history[0].old_status).toBe('ML');
  });

  it('FR-006/FR-007: validates atomic Excel upload and duplicate employee code rejection', async () => {
    await seedUser('uploader', 'UploadPass1!');
    const cookie = await loginCookie('uploader', 'UploadPass1!');

    // Bad upload (unknown office + duplicate code) imports NOTHING
    const badRes = await req(
      '/api/employees/upload',
      {
        method: 'POST',
        body: JSON.stringify({
          uploadDate: '2026-01-10',
          rows: [
            { rowNumber: 2, sno: '1', employeeCode: 'U1', name: 'Good', designation: 'Clerk', office: 'Head Office', status: 'Active' },
            { rowNumber: 3, sno: '2', employeeCode: 'U2', name: 'Bad', designation: 'Clerk', office: 'Mars Office', status: 'Active' },
          ],
        }),
      },
      cookie,
    );
    expect(badRes.status).toBe(422);
    const empCountAfterBad = await testEnv.DB.prepare('SELECT COUNT(*) AS cnt FROM employees').first<{ cnt: number }>();
    expect(Number(empCountAfterBad?.cnt)).toBe(0);

    // Valid upload of 500 employees succeeds cleanly (NFR-006 / FR-007)
    const rows500 = Array.from({ length: 500 }, (_, i) => ({
      rowNumber: i + 2,
      sno: String(i + 1),
      employeeCode: `EMP-${String(i + 1).padStart(3, '0')}`,
      name: `Staff ${i + 1}`,
      designation: i % 2 === 0 ? 'Clerk' : 'Officer',
      office: i % 2 === 0 ? 'Head Office' : 'North Branch',
      status: 'Active',
    }));
    const goodRes = await req(
      '/api/employees/upload',
      { method: 'POST', body: JSON.stringify({ uploadDate: '2026-01-10', rows: rows500 }) },
      cookie,
    );
    expect(goodRes.status).toBe(200);
    const goodBody = (await goodRes.json()) as { added: number; updated: number };
    expect(goodBody.added).toBe(500);
    expect(goodBody.updated).toBe(0);

    // Duplicate manual add rejected with 409
    const dupRes = await req(
      '/api/employees',
      {
        method: 'POST',
        body: JSON.stringify({ employeeCode: 'EMP-001', name: 'Dup', designation: 'Clerk', officeId: 1, status: 'Active' }),
      },
      cookie,
    );
    expect(dupRes.status).toBe(409);
  });

  it('FR-010/FR-012: declares/cancels holidays with restore, runs idempotent carry-forward & cutoff cron', async () => {
    const { id: mgrId } = await seedUser('mgr', 'HolidayPass1!');
    const cookie = await loginCookie('mgr', 'HolidayPass1!');

    await req('/api/employees', { method: 'POST', body: JSON.stringify({ employeeCode: 'H1', name: 'Hari', designation: 'Clerk', officeId: 1, status: 'Active', startDate: '2026-01-01' }) }, cookie);
    await req('/api/employees', { method: 'POST', body: JSON.stringify({ employeeCode: 'H2', name: 'Hema', designation: 'Clerk', officeId: 1, status: 'Active', startDate: '2026-01-01' }) }, cookie);
    await req('/api/employees', { method: 'POST', body: JSON.stringify({ employeeCode: 'H3', name: 'Hira', designation: 'Clerk', officeId: 2, status: 'Active', startDate: '2026-01-01' }) }, cookie);

    // Friday 2026-01-02: H1 = EL (carry-forward), H2 = unmarked, H3 = unmarked
    await testEnv.DB.prepare(
      `INSERT INTO attendance_entries (employee_code, work_date, status_code, source, set_by, server_updated_at)
       VALUES ('H1', '2026-01-02', 'EL', 'user', ?, ?)`,
    ).bind(mgrId, '2026-01-02T05:00:00.000Z').run();

    // Monday 2026-01-05 at 00:05 IST (2026-01-04 18:35 UTC): carry-forward runs; cutoff does NOT run yet
    const monMorning = await runScheduledJobs(testEnv.DB, '2026-01-04T18:35:00.000Z');
    expect(monMorning.localDate).toBe('2026-01-05');
    expect(monMorning.carryForwardRan).toBe(true);
    expect(monMorning.carryForwardCount).toBe(1);
    expect(monMorning.cutoffRan).toBe(false);

    // Monday 2026-01-05 at 11:05 IST (2026-01-05 05:35 UTC): cutoff marks H2 & H3 as P, skips H1 (already EL carry-forward!)
    const monCutoff = await runScheduledJobs(testEnv.DB, '2026-01-05T05:35:00.000Z');
    expect(monCutoff.carryForwardRan).toBe(false); // idempotent!
    expect(monCutoff.cutoffRan).toBe(true);
    expect(monCutoff.cutoffCount).toBe(2);

    const h1Mon = await testEnv.DB.prepare("SELECT status_code, source FROM attendance_entries WHERE employee_code='H1' AND work_date='2026-01-05'").first<{ status_code: string; source: string }>();
    const h2Mon = await testEnv.DB.prepare("SELECT status_code, source FROM attendance_entries WHERE employee_code='H2' AND work_date='2026-01-05'").first<{ status_code: string; source: string }>();
    expect(h1Mon).toEqual({ status_code: 'EL', source: 'system_carry_forward' });
    expect(h2Mon).toEqual({ status_code: 'P', source: 'system_cutoff' });

    // Re-running cutoff same day is a no-op
    const monRepeat = await runScheduledJobs(testEnv.DB, '2026-01-05T06:00:00.000Z');
    expect(monRepeat.cutoffRan).toBe(false);

    // Weekend 2026-01-03 (Sat): cutoff does NOT mark P; default holiday can be revoked to working day & restored
    const satRun = await runScheduledJobs(testEnv.DB, '2026-01-03T06:00:00.000Z');
    expect(satRun.cutoffCount).toBe(0);

    // Locked while Saturday is a holiday
    const lockedSync = await req(
      '/api/sync',
      {
        method: 'POST',
        body: JSON.stringify({
          mutations: [
            {
              clientMutationId: 'mut-sat-locked',
              employeeCode: 'H2',
              workDate: '2026-01-03',
              action: 'set',
              statusCode: 'P',
              clientEditAt: '2026-01-03T06:05:00.000Z',
              clockOffsetMs: 0,
            },
          ],
        }),
      },
      cookie,
    );
    const lockedBody = (await lockedSync.json()) as { results: Array<{ status: string; code?: string }> };
    expect(lockedBody.results[0].status).toBe('rejected');
    expect(lockedBody.results[0].code).toBe('WEEKLY_OFF_LOCKED');

    // Revoke Saturday holiday for Office 1 -> now unlocked for editing
    const cancelSat = await req('/api/holidays/cancel', { method: 'POST', body: JSON.stringify({ holidayDate: '2026-01-03', officeIds: [1] }) }, cookie);
    expect(cancelSat.status).toBe(200);
    const unlockedSync = await req(
      '/api/sync',
      {
        method: 'POST',
        body: JSON.stringify({
          mutations: [
            {
              clientMutationId: 'mut-sat-unlocked',
              employeeCode: 'H2',
              workDate: '2026-01-03',
              action: 'set',
              statusCode: 'P',
              clientEditAt: '2026-01-03T06:10:00.000Z',
              clockOffsetMs: 0,
            },
          ],
        }),
      },
      cookie,
    );
    const unlockedBody = (await unlockedSync.json()) as { results: Array<{ status: string }> };
    expect(unlockedBody.results[0].status).toBe('accepted');

    // Declare holiday on Monday 2026-01-05 for Office 1 ONLY (H2 was P cutoff -> HOLIDAY; H3 in Office 2 untouched)
    const decl = await req('/api/holidays', { method: 'POST', body: JSON.stringify({ holidayDate: '2026-01-05', officeIds: [1] }) }, cookie);
    expect(decl.status).toBe(200);
    const h2Hol = await testEnv.DB.prepare("SELECT status_code, source FROM attendance_entries WHERE employee_code='H2' AND work_date='2026-01-05'").first<{ status_code: string; source: string }>();
    const h3Still = await testEnv.DB.prepare("SELECT status_code, source FROM attendance_entries WHERE employee_code='H3' AND work_date='2026-01-05'").first<{ status_code: string; source: string }>();
    expect(h2Hol).toEqual({ status_code: 'HOLIDAY', source: 'system_holiday' });
    expect(h3Still).toEqual({ status_code: 'P', source: 'system_cutoff' });

    // Cancel Monday holiday restores H2 back to P (system_cutoff)!
    const canc = await req('/api/holidays/cancel', { method: 'POST', body: JSON.stringify({ holidayDate: '2026-01-05', officeIds: [1] }) }, cookie);
    expect(canc.status).toBe(200);
    const h2Restored = await testEnv.DB.prepare("SELECT status_code, source FROM attendance_entries WHERE employee_code='H2' AND work_date='2026-01-05'").first<{ status_code: string; source: string }>();
    expect(h2Restored).toEqual({ status_code: 'P', source: 'system_cutoff' });
  });

  it('FR-011/FR-008: aggregates reports with designation/inactive filters and serves paginated export data', async () => {
    const { id: repId } = await seedUser('rep', 'ReportPass1!');
    const cookie = await loginCookie('rep', 'ReportPass1!');

    await req('/api/employees', { method: 'POST', body: JSON.stringify({ employeeCode: 'R1', name: 'Rina', designation: 'Clerk', officeId: 1, status: 'Active', startDate: '2026-01-01' }) }, cookie);
    await req('/api/employees', { method: 'POST', body: JSON.stringify({ employeeCode: 'R2', name: 'Ravi', designation: 'Officer', officeId: 1, status: 'Inactive', startDate: '2026-01-01' }) }, cookie);

    await testEnv.DB.prepare(
      `INSERT INTO attendance_entries (employee_code, work_date, status_code, source, set_by, server_updated_at)
       VALUES ('R1', '2026-01-01', 'P', 'user', ?, ?), ('R1', '2026-01-02', 'CL', 'user', ?, ?)`,
    ).bind(repId, '2026-01-01T05:00:00Z', repId, '2026-01-02T05:00:00Z').run();

    // End before start rejected
    const badRange = await req('/api/reports?from=2026-01-10&to=2026-01-05', {}, cookie);
    expect(badRange.status).toBe(400);

    // Default excludes Inactive
    const repRes = await req('/api/reports?from=2026-01-01&to=2026-01-04', {}, cookie);
    expect(repRes.status).toBe(200);
    const repBody = (await repRes.json()) as {
      rows: Array<{ employee_code: string; counts: Record<string, number>; working_days_marked: number }>;
      hasRecords: boolean;
    };
    expect(repBody.hasRecords).toBe(true);
    expect(repBody.rows).toHaveLength(1);
    expect(repBody.rows[0].counts.P).toBe(1);
    expect(repBody.rows[0].counts.CL).toBe(1);
    expect(repBody.rows[0].counts.HOLIDAY).toBe(2); // Sat 3rd + Sun 4th
    expect(repBody.rows[0].working_days_marked).toBe(2);

    // Export data endpoint returns expected fields
    const expRes = await req('/api/export-data', {}, cookie);
    expect(expRes.status).toBe(200);
    const expBody = (await expRes.json()) as { totalEntryCount: number; offices: unknown[]; attendance: unknown[] };
    expect(expBody.totalEntryCount).toBe(2);
    expect(expBody.offices).toHaveLength(2);
  });
});
