import {
  DEFAULT_CUTOFF_TIME,
  DEFAULT_GO_LIVE_DATE,
  DEFAULT_TIMEZONE,
} from '../../shared/constants';
import type {
  AppSettings,
  AttendanceEntry,
  Employee,
  EmployeeListedPeriod,
  Holiday,
  Office,
  StatusType,
} from '../../shared/types';

export async function getSettings(db: D1Database): Promise<AppSettings> {
  const { results } = await db
    .prepare('SELECT key, value FROM settings')
    .all<{ key: string; value: string }>();
  const map: Record<string, string> = {};
  for (const row of results) map[row.key] = row.value;
  return {
    timezone: map.timezone || DEFAULT_TIMEZONE,
    cutoff_time: map.cutoff_time || DEFAULT_CUTOFF_TIME,
    go_live_date: map.go_live_date || DEFAULT_GO_LIVE_DATE,
  };
}

export async function getOffices(db: D1Database): Promise<Office[]> {
  const { results } = await db
    .prepare('SELECT id, name, created_at FROM offices ORDER BY id ASC')
    .all<Office>();
  return results;
}

export async function getStatusTypes(db: D1Database): Promise<StatusType[]> {
  const { results } = await db
    .prepare(
      'SELECT code, full_name, is_selectable, auto_carry_forward, is_hidden, sort_order FROM status_types ORDER BY sort_order ASC',
    )
    .all<StatusType>();
  return results;
}

export async function getEmployees(db: D1Database): Promise<Employee[]> {
  const { results } = await db
    .prepare(
      'SELECT employee_code, sno, name, designation, office_id, status, is_retired, updated_at FROM employees ORDER BY office_id ASC, sno ASC, employee_code ASC',
    )
    .all<Employee>();
  return results;
}

export async function getEmployeeByCode(
  db: D1Database,
  code: string,
): Promise<Employee | null> {
  return db
    .prepare(
      'SELECT employee_code, sno, name, designation, office_id, status, is_retired, updated_at FROM employees WHERE employee_code = ?',
    )
    .bind(code)
    .first<Employee>();
}

export async function getAllListedPeriods(
  db: D1Database,
): Promise<EmployeeListedPeriod[]> {
  const { results } = await db
    .prepare(
      'SELECT id, employee_code, start_date, deactivated_date FROM employee_listed_periods ORDER BY employee_code ASC, start_date ASC',
    )
    .all<EmployeeListedPeriod>();
  return results;
}

export async function getListedPeriodsForEmployee(
  db: D1Database,
  code: string,
): Promise<EmployeeListedPeriod[]> {
  const { results } = await db
    .prepare(
      'SELECT id, employee_code, start_date, deactivated_date FROM employee_listed_periods WHERE employee_code = ? ORDER BY start_date ASC',
    )
    .bind(code)
    .all<EmployeeListedPeriod>();
  return results;
}

export async function getAllHolidays(db: D1Database): Promise<Holiday[]> {
  const { results } = await db
    .prepare(
      'SELECT id, holiday_date, office_id, is_cancelled, declared_by, declared_at, cancelled_by, cancelled_at FROM holidays ORDER BY holiday_date ASC, office_id ASC',
    )
    .all<Holiday>();
  return results;
}

export async function getHolidaysInRange(
  db: D1Database,
  from: string,
  to: string,
): Promise<Holiday[]> {
  const { results } = await db
    .prepare(
      'SELECT id, holiday_date, office_id, is_cancelled, declared_by, declared_at, cancelled_by, cancelled_at FROM holidays WHERE holiday_date >= ? AND holiday_date <= ? ORDER BY holiday_date ASC, office_id ASC',
    )
    .bind(from, to)
    .all<Holiday>();
  return results;
}

export async function getAttendanceInRange(
  db: D1Database,
  from: string,
  to: string,
): Promise<AttendanceEntry[]> {
  const { results } = await db
    .prepare(
      `SELECT a.employee_code, a.work_date, a.status_code, a.source, a.set_by, u.username AS set_by_username,
              a.client_edit_at, a.server_updated_at, a.reason
       FROM attendance_entries a
       LEFT JOIN users u ON u.id = a.set_by
       WHERE a.work_date >= ? AND a.work_date <= ?
       ORDER BY a.work_date ASC, a.employee_code ASC`,
    )
    .bind(from, to)
    .all<AttendanceEntry>();
  return results;
}

export async function getAttendanceSince(
  db: D1Database,
  sinceIso: string,
): Promise<AttendanceEntry[]> {
  const { results } = await db
    .prepare(
      `SELECT a.employee_code, a.work_date, a.status_code, a.source, a.set_by, u.username AS set_by_username,
              a.client_edit_at, a.server_updated_at, a.reason
       FROM attendance_entries a
       LEFT JOIN users u ON u.id = a.set_by
       WHERE a.server_updated_at >= ?
       ORDER BY a.work_date ASC, a.employee_code ASC`,
    )
    .bind(sinceIso)
    .all<AttendanceEntry>();
  return results;
}

export async function getUserNamesMap(
  db: D1Database,
): Promise<Record<number, string>> {
  const { results } = await db
    .prepare('SELECT id, username FROM users')
    .all<{ id: number; username: string }>();
  const map: Record<number, string> = {};
  for (const r of results) map[r.id] = r.username;
  return map;
}
