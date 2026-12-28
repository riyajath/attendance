import { Hono } from 'hono';
import { ERROR_CODES } from '../../shared/constants';
import {
  getLocalDateAndTime,
  isValidDateStr,
  timeToMinutes,
} from '../../shared/date';
import { isEmployeeListedOnDate } from '../../shared/eligibility';
import type { AttendanceEntry, EmployeeListedPeriod, Holiday } from '../../shared/types';
import {
  getAllHolidays,
  getAllListedPeriods,
  getEmployees,
  getSettings,
} from './db';
import type { HonoEnv } from './env';
import { jsonError, requireAuthMiddleware } from './middleware';

export const holidayRoutes = new Hono<HonoEnv>();

holidayRoutes.use('*', requireAuthMiddleware);

/**
 * Declare a holiday for one, several, or all offices (FR-010).
 * Applies from go-live date onward, including future dates.
 * Returns 409 EXISTING_ENTRIES if USER entries exist and confirmOverride is not true.
 */
holidayRoutes.post('/', async (c) => {
  let body: {
    holidayDate?: unknown;
    officeIds?: unknown;
    confirmOverride?: unknown;
  };
  try {
    body = await c.req.json();
  } catch {
    return jsonError(c, 400, ERROR_CODES.VALIDATION_ERROR, 'Invalid request body.');
  }

  const holidayDate = typeof body.holidayDate === 'string' ? body.holidayDate.trim() : '';
  const officeIds = Array.isArray(body.officeIds)
    ? [...new Set(body.officeIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))]
    : [];
  const confirmOverride = Boolean(body.confirmOverride);

  if (!isValidDateStr(holidayDate)) {
    return jsonError(c, 400, ERROR_CODES.VALIDATION_ERROR, 'Please choose a valid holiday date.');
  }
  if (officeIds.length === 0) {
    return jsonError(c, 400, ERROR_CODES.VALIDATION_ERROR, 'Select at least one office.');
  }

  const settings = await getSettings(c.env.DB);
  if (holidayDate < settings.go_live_date) {
    return jsonError(
      c,
      400,
      ERROR_CODES.INVALID_DATE,
      `Holiday date cannot be before go-live date (${settings.go_live_date}).`,
    );
  }

  const user = c.get('user');
  const nowDate = new Date();
  const nowIso = nowDate.toISOString();
  const { date: today } = getLocalDateAndTime(nowDate, settings.timezone);

  const [employees, listedPeriods] = await Promise.all([
    getEmployees(c.env.DB),
    getAllListedPeriods(c.env.DB),
  ]);
  const officeSet = new Set(officeIds);
  const periodsByEmp = new Map<string, EmployeeListedPeriod[]>();
  for (const p of listedPeriods) {
    const arr = periodsByEmp.get(p.employee_code) ?? [];
    arr.push(p);
    periodsByEmp.set(p.employee_code, arr);
  }

  const existingRows = await c.env.DB.prepare(
    `SELECT employee_code, work_date, status_code, source, set_by, client_edit_at, server_updated_at, reason
     FROM attendance_entries WHERE work_date = ?`,
  )
    .bind(holidayDate)
    .all<AttendanceEntry>();
  const existingMap = new Map(existingRows.results.map((r) => [r.employee_code, r]));

  const eligibleEmps = employees.filter((e) => {
    if (!officeSet.has(e.office_id)) return false;
    const periods = periodsByEmp.get(e.employee_code) ?? [];
    return isEmployeeListedOnDate(e, periods, holidayDate);
  });

  const userEntriesCount = eligibleEmps.filter((e) => existingMap.get(e.employee_code)?.source === 'user').length;

  if (userEntriesCount > 0 && !confirmOverride) {
    return jsonError(
      c,
      409,
      ERROR_CODES.EXISTING_ENTRIES,
      `${userEntriesCount} employee(s) already have entries marked by a USER on this date. Those entries will be kept while remaining eligible employees become HOLIDAY.`,
      { existingUserEntries: userEntriesCount },
    );
  }

  const stmts: D1PreparedStatement[] = [];
  for (const oid of officeIds) {
    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO holidays (holiday_date, office_id, is_cancelled, declared_by, declared_at, cancelled_by, cancelled_at)
         VALUES (?, ?, 0, ?, ?, NULL, NULL)
         ON CONFLICT(holiday_date, office_id) DO UPDATE SET
           is_cancelled=0, declared_by=excluded.declared_by, declared_at=excluded.declared_at,
           cancelled_by=NULL, cancelled_at=NULL`,
      ).bind(holidayDate, oid, user.id, nowIso),
    );
  }

  // Only materialize attendance rows for dates <= today (future dates stay declared holidays and resolve on display/export)
  let affected = 0;
  if (holidayDate <= today) {
    for (const emp of eligibleEmps) {
      const existing = existingMap.get(emp.employee_code) ?? null;
      if (existing && existing.source === 'user') {
        continue; // Keep USER entries intact
      }
      if (existing && existing.source === 'system_holiday') {
        continue; // Already HOLIDAY
      }
      affected++;
      stmts.push(
        c.env.DB.prepare(
          `INSERT INTO attendance_entries
           (employee_code, work_date, status_code, source, set_by, client_edit_at, server_updated_at, reason)
           VALUES (?, ?, 'HOLIDAY', 'system_holiday', NULL, NULL, ?, NULL)
           ON CONFLICT(employee_code, work_date) DO UPDATE SET
             status_code='HOLIDAY', source='system_holiday', set_by=NULL,
             client_edit_at=NULL, server_updated_at=excluded.server_updated_at, reason=NULL`,
        ).bind(emp.employee_code, holidayDate, nowIso),
      );
      stmts.push(
        c.env.DB.prepare(
          `INSERT INTO entry_history
           (employee_code, work_date, old_status, old_source, new_status, new_source, changed_by, changed_at, reason, action)
           VALUES (?, ?, ?, ?, 'HOLIDAY', 'system_holiday', ?, ?, NULL, 'holiday_declare')`,
        ).bind(
          emp.employee_code,
          holidayDate,
          existing?.status_code ?? null,
          existing?.source ?? null,
          user.id,
          nowIso,
        ),
      );
    }
  }

  for (let i = 0; i < stmts.length; i += 80) {
    await c.env.DB.batch(stmts.slice(i, i + 80));
  }

  const holidays: Holiday[] = await getAllHolidays(c.env.DB);
  return c.json({ holidays, affected, keptUserEntries: userEntriesCount });
});

/**
 * Cancel/revoke a declared or default weekend (Sat/Sun) holiday (FR-010, owner update).
 * Stores `is_cancelled = 1` in `holidays` so the date acts as a working day for those offices.
 * Restores each system_holiday row from its entry_history `holiday_declare` record (or today's cutoff P).
 */
holidayRoutes.post('/cancel', async (c) => {
  let body: { holidayDate?: unknown; officeIds?: unknown };
  try {
    body = await c.req.json();
  } catch {
    return jsonError(c, 400, ERROR_CODES.VALIDATION_ERROR, 'Invalid request body.');
  }

  const holidayDate = typeof body.holidayDate === 'string' ? body.holidayDate.trim() : '';
  const officeIds = Array.isArray(body.officeIds)
    ? [...new Set(body.officeIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))]
    : [];

  if (!isValidDateStr(holidayDate)) {
    return jsonError(c, 400, ERROR_CODES.VALIDATION_ERROR, 'Please choose a valid holiday date.');
  }
  if (officeIds.length === 0) {
    return jsonError(c, 400, ERROR_CODES.VALIDATION_ERROR, 'Select at least one office.');
  }

  const user = c.get('user');
  const settings = await getSettings(c.env.DB);
  if (holidayDate < settings.go_live_date) {
    return jsonError(
      c,
      400,
      ERROR_CODES.INVALID_DATE,
      `Holiday date cannot be before go-live date (${settings.go_live_date}).`,
    );
  }
  const nowDate = new Date();
  const nowIso = nowDate.toISOString();
  const { date: today, time: localTime } = getLocalDateAndTime(nowDate, settings.timezone);
  const isAfterCutoff = timeToMinutes(localTime) >= timeToMinutes(settings.cutoff_time);

  const stmts: D1PreparedStatement[] = [];
  for (const oid of officeIds) {
    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO holidays (holiday_date, office_id, is_cancelled, declared_by, declared_at, cancelled_by, cancelled_at)
         VALUES (?, ?, 1, NULL, ?, ?, ?)
         ON CONFLICT(holiday_date, office_id) DO UPDATE SET
           is_cancelled = 1, cancelled_by = excluded.cancelled_by, cancelled_at = excluded.cancelled_at`,
      ).bind(holidayDate, oid, nowIso, user.id, nowIso),
    );
  }

  let restored = 0;
  if (holidayDate <= today) {
    const [employees, listedPeriods] = await Promise.all([
      getEmployees(c.env.DB),
      getAllListedPeriods(c.env.DB),
    ]);
    const officeSet = new Set(officeIds);
    const periodsByEmp = new Map<string, EmployeeListedPeriod[]>();
    for (const p of listedPeriods) {
      const arr = periodsByEmp.get(p.employee_code) ?? [];
      arr.push(p);
      periodsByEmp.set(p.employee_code, arr);
    }

    const existingRows = await c.env.DB.prepare(
      'SELECT employee_code, status_code, source FROM attendance_entries WHERE work_date = ?',
    )
      .bind(holidayDate)
      .all<{ employee_code: string; status_code: string; source: string }>();
    const existingMap = new Map(existingRows.results.map((r) => [r.employee_code, r]));

    // Get latest holiday_declare history row per employee for this date
    const declareRows = await c.env.DB.prepare(
      `SELECT employee_code, old_status, old_source
       FROM entry_history
       WHERE work_date = ? AND action = 'holiday_declare'
       ORDER BY id ASC`,
    )
      .bind(holidayDate)
      .all<{ employee_code: string; old_status: string | null; old_source: string | null }>();
    const prevByEmp = new Map<string, { old_status: string | null; old_source: string | null }>();
    for (const d of declareRows.results) {
      prevByEmp.set(d.employee_code, { old_status: d.old_status, old_source: d.old_source });
    }

    for (const emp of employees) {
      if (!officeSet.has(emp.office_id)) continue;
      const periods = periodsByEmp.get(emp.employee_code) ?? [];
      if (!isEmployeeListedOnDate(emp, periods, holidayDate)) continue;

      const cur = existingMap.get(emp.employee_code);
      if (!cur || cur.source !== 'system_holiday') continue; // Keep USER entries unchanged

      const prev = prevByEmp.get(emp.employee_code);
      let restoreStatus: string | null = prev?.old_status ?? null;
      let restoreSource: string | null = prev?.old_source ?? null;

      // For today after cutoff, a restored NULL (Not Marked) becomes P (system_cutoff)
      if (!restoreStatus && holidayDate === today && isAfterCutoff) {
        restoreStatus = 'P';
        restoreSource = 'system_cutoff';
      }

      restored++;
      if (restoreStatus && restoreSource) {
        stmts.push(
          c.env.DB.prepare(
            `UPDATE attendance_entries
             SET status_code = ?, source = ?, set_by = NULL, client_edit_at = NULL, server_updated_at = ?, reason = NULL
             WHERE employee_code = ? AND work_date = ?`,
          ).bind(restoreStatus, restoreSource, nowIso, emp.employee_code, holidayDate),
        );
      } else {
        stmts.push(
          c.env.DB.prepare('DELETE FROM attendance_entries WHERE employee_code = ? AND work_date = ?').bind(
            emp.employee_code,
            holidayDate,
          ),
        );
      }

      stmts.push(
        c.env.DB.prepare(
          `INSERT INTO entry_history
           (employee_code, work_date, old_status, old_source, new_status, new_source, changed_by, changed_at, reason, action)
           VALUES (?, ?, 'HOLIDAY', 'system_holiday', ?, ?, ?, ?, NULL, 'holiday_cancel')`,
        ).bind(emp.employee_code, holidayDate, restoreStatus, restoreSource, user.id, nowIso),
      );
    }
  }

  for (let i = 0; i < stmts.length; i += 80) {
    await c.env.DB.batch(stmts.slice(i, i + 80));
  }

  const holidays = await getAllHolidays(c.env.DB);
  return c.json({ holidays, restored });
});
