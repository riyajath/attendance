import { getLocalDateAndTime, timeToMinutes } from '../../shared/date';
import {
  computeCarryForwardStatus,
  findPreviousWorkingDay,
  getCarryForwardCodeSet,
  isEmployeeListedOnDate,
  isHolidayForOffice,
} from '../../shared/eligibility';
import type { AttendanceEntry, EmployeeListedPeriod } from '../../shared/types';
import {
  getAllHolidays,
  getAllListedPeriods,
  getEmployees,
  getSettings,
  getStatusTypes,
} from './db';

/**
 * Executes the daily idempotent background jobs (FR-012 & FR-002 carry-forward):
 *  - `carry_forward` at >= 00:00 local time on working days
 *  - `cutoff` at >= settings.cutoff_time local time on working days
 * Records `job_runs` so each runs at most once per day and retries same-day failures on next 15-min tick.
 */
export async function runScheduledJobs(
  db: D1Database,
  nowInput: Date | string | number = new Date(),
  options: { force?: boolean } = {},
): Promise<{
  localDate: string;
  localTime: string;
  carryForwardRan: boolean;
  carryForwardCount: number;
  cutoffRan: boolean;
  cutoffCount: number;
}> {
  const nowDate = nowInput instanceof Date ? nowInput : new Date(nowInput);
  const nowIso = nowDate.toISOString();
  const settings = await getSettings(db);
  const { date: localDate, time: localTime } = getLocalDateAndTime(nowDate, settings.timezone);

  const result = {
    localDate,
    localTime,
    carryForwardRan: false,
    carryForwardCount: 0,
    cutoffRan: false,
    cutoffCount: 0,
  };

  if (localDate < settings.go_live_date) {
    return result;
  }

  const existingRuns = await db
    .prepare('SELECT job_name, status FROM job_runs WHERE run_date = ?')
    .bind(localDate)
    .all<{ job_name: string; status: string }>();
  const okJobs = new Set(
    existingRuns.results.filter((r) => r.status === 'ok').map((r) => r.job_name),
  );

  // Lazy-load shared tables only if at least one job needs to execute
  const needCarry = options.force || !okJobs.has('carry_forward');
  const needCutoff =
    timeToMinutes(localTime) >= timeToMinutes(settings.cutoff_time) &&
    (options.force || !okJobs.has('cutoff'));

  if (!needCarry && !needCutoff) {
    return result;
  }

  const [employees, listedPeriods, holidays, statusTypes] = await Promise.all([
    getEmployees(db),
    getAllListedPeriods(db),
    getAllHolidays(db),
    getStatusTypes(db),
  ]);
  const carryCodes = getCarryForwardCodeSet(statusTypes);

  const periodsByEmp = new Map<string, EmployeeListedPeriod[]>();
  for (const p of listedPeriods) {
    const arr = periodsByEmp.get(p.employee_code) ?? [];
    arr.push(p);
    periodsByEmp.set(p.employee_code, arr);
  }

  if (needCarry) {
    try {
      // Only query today + each office's single previous working day (tiny read footprint for NFR-006)
      const datesToFetch = new Set<string>([localDate]);
      const officeIds = [...new Set(employees.map((e) => e.office_id))];
      for (const officeId of officeIds) {
        if (isHolidayForOffice(holidays, officeId, localDate)) continue;
        const prevDay = findPreviousWorkingDay(localDate, settings.go_live_date, officeId, holidays);
        if (prevDay) datesToFetch.add(prevDay);
      }

      const dateList = [...datesToFetch];
      const placeholders = dateList.map(() => '?').join(', ');
      const { results: relevantEntries } = await db
        .prepare(
          `SELECT employee_code, work_date, status_code, source, set_by, client_edit_at, server_updated_at, reason
           FROM attendance_entries WHERE work_date IN (${placeholders})`,
        )
        .bind(...dateList)
        .all<AttendanceEntry>();

      const entriesByEmp = new Map<string, Map<string, AttendanceEntry>>();
      for (const e of relevantEntries) {
        const m = entriesByEmp.get(e.employee_code) ?? new Map<string, AttendanceEntry>();
        m.set(e.work_date, e);
        entriesByEmp.set(e.employee_code, m);
      }

      const statements: D1PreparedStatement[] = [];
      let count = 0;

      for (const emp of employees) {
        const periods = periodsByEmp.get(emp.employee_code) ?? [];
        if (!isEmployeeListedOnDate(emp, periods, localDate)) continue;
        if (isHolidayForOffice(holidays, emp.office_id, localDate)) continue;

        const empEntries = entriesByEmp.get(emp.employee_code) ?? new Map<string, AttendanceEntry>();
        // Never overwrite any existing row (user, system_holiday, system_carry_forward, system_cutoff)
        if (empEntries.has(localDate)) continue;

        const cfCode = computeCarryForwardStatus({
          employee: emp,
          periods,
          workDate: localDate,
          goLiveDate: settings.go_live_date,
          holidays,
          entriesByDate: empEntries,
          carryForwardCodes: carryCodes,
        });
        if (!cfCode) continue;

        count++;
        statements.push(
          db
            .prepare(
              `INSERT OR IGNORE INTO attendance_entries
               (employee_code, work_date, status_code, source, set_by, client_edit_at, server_updated_at, reason)
               VALUES (?, ?, ?, 'system_carry_forward', NULL, NULL, ?, NULL)`,
            )
            .bind(emp.employee_code, localDate, cfCode, nowIso),
        );
        statements.push(
          db
            .prepare(
              `INSERT INTO entry_history
               (employee_code, work_date, old_status, old_source, new_status, new_source, changed_by, changed_at, reason, action)
               VALUES (?, ?, NULL, NULL, ?, 'system_carry_forward', NULL, ?, NULL, 'carry_forward')`,
            )
            .bind(emp.employee_code, localDate, cfCode, nowIso),
        );
      }

      for (let i = 0; i < statements.length; i += 80) {
        await db.batch(statements.slice(i, i + 80));
      }

      await db
        .prepare(
          `INSERT INTO job_runs (job_name, run_date, status, ran_at)
           VALUES ('carry_forward', ?, 'ok', ?)
           ON CONFLICT(job_name, run_date) DO UPDATE SET status='ok', ran_at=excluded.ran_at`,
        )
        .bind(localDate, nowIso)
        .run();

      result.carryForwardRan = true;
      result.carryForwardCount = count;
    } catch {
      await db
        .prepare(
          `INSERT INTO job_runs (job_name, run_date, status, ran_at)
           VALUES ('carry_forward', ?, 'failed', ?)
           ON CONFLICT(job_name, run_date) DO UPDATE SET status='failed', ran_at=excluded.ran_at`,
        )
        .bind(localDate, nowIso)
        .run();
    }
  }

  if (needCutoff) {
    try {
      const todayRows = await db
        .prepare('SELECT employee_code FROM attendance_entries WHERE work_date = ?')
        .bind(localDate)
        .all<{ employee_code: string }>();
      const alreadyMarked = new Set(todayRows.results.map((r) => r.employee_code));

      const statements: D1PreparedStatement[] = [];
      let count = 0;

      for (const emp of employees) {
        const periods = periodsByEmp.get(emp.employee_code) ?? [];
        if (!isEmployeeListedOnDate(emp, periods, localDate)) continue;
        if (isHolidayForOffice(holidays, emp.office_id, localDate)) continue;
        if (alreadyMarked.has(emp.employee_code)) continue;

        count++;
        statements.push(
          db
            .prepare(
              `INSERT OR IGNORE INTO attendance_entries
               (employee_code, work_date, status_code, source, set_by, client_edit_at, server_updated_at, reason)
               VALUES (?, ?, 'NA', 'system_cutoff', NULL, NULL, ?, NULL)`,
            )
            .bind(emp.employee_code, localDate, nowIso),
        );
        statements.push(
          db
            .prepare(
              `INSERT INTO entry_history
               (employee_code, work_date, old_status, old_source, new_status, new_source, changed_by, changed_at, reason, action)
               VALUES (?, ?, NULL, NULL, 'NA', 'system_cutoff', NULL, ?, NULL, 'cutoff')`,
            )
            .bind(emp.employee_code, localDate, nowIso),
        );
      }

      for (let i = 0; i < statements.length; i += 80) {
        await db.batch(statements.slice(i, i + 80));
      }

      await db
        .prepare(
          `INSERT INTO job_runs (job_name, run_date, status, ran_at)
           VALUES ('cutoff', ?, 'ok', ?)
           ON CONFLICT(job_name, run_date) DO UPDATE SET status='ok', ran_at=excluded.ran_at`,
        )
        .bind(localDate, nowIso)
        .run();

      result.cutoffRan = true;
      result.cutoffCount = count;
    } catch {
      await db
        .prepare(
          `INSERT INTO job_runs (job_name, run_date, status, ran_at)
           VALUES ('cutoff', ?, 'failed', ?)
           ON CONFLICT(job_name, run_date) DO UPDATE SET status='failed', ran_at=excluded.ran_at`,
        )
        .bind(localDate, nowIso)
        .run();
    }
  }

  return result;
}
