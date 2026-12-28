import { Hono } from 'hono';
import {
  CACHE_DAYS,
  ERROR_CODES,
  MAX_ATTENDANCE_RANGE_DAYS,
  MAX_SYNC_BATCH,
} from '../../shared/constants';
import {
  addDays,
  daysBetweenInclusive,
  getLocalDateAndTime,
  isValidDateStr,
  timeToMinutes,
} from '../../shared/date';
import {
  computeSystemDefault,
  getCarryForwardCodeSet,
  isEmployeeListedOnDate,
  isHolidayForOffice,
} from '../../shared/eligibility';
import type {
  AttendanceEntry,
  Employee,
  EmployeeListedPeriod,
  EntryHistoryRow,
  Holiday,
  SyncMutation,
  SyncResultItem,
} from '../../shared/types';
import {
  getAllHolidays,
  getAllListedPeriods,
  getAttendanceInRange,
  getAttendanceSince,
  getEmployees,
  getHolidaysInRange,
  getOffices,
  getSettings,
  getStatusTypes,
  getUserNamesMap,
} from './db';
import type { HonoEnv } from './env';
import { jsonError, requireAuthMiddleware } from './middleware';

export const attendanceRoutes = new Hono<HonoEnv>();

attendanceRoutes.use('*', requireAuthMiddleware);

attendanceRoutes.get('/bootstrap', async (c) => {
  const daysParam = Number(c.req.query('days') ?? CACHE_DAYS);
  const days = Number.isFinite(daysParam) && daysParam > 0
    ? Math.min(Math.floor(daysParam), MAX_ATTENDANCE_RANGE_DAYS)
    : CACHE_DAYS;

  const settings = await getSettings(c.env.DB);
  const serverNowDate = new Date();
  const serverNow = serverNowDate.toISOString();
  const { date: today } = getLocalDateAndTime(serverNowDate, settings.timezone);
  const rawFrom = addDays(today, -(days - 1));
  const from = rawFrom < settings.go_live_date ? settings.go_live_date : rawFrom;

  const [offices, statusTypes, employees, listedPeriods, holidays, attendance, userNames] =
    await Promise.all([
      getOffices(c.env.DB),
      getStatusTypes(c.env.DB),
      getEmployees(c.env.DB),
      getAllListedPeriods(c.env.DB),
      getAllHolidays(c.env.DB),
      from <= today ? getAttendanceInRange(c.env.DB, from, today) : Promise.resolve([]),
      getUserNamesMap(c.env.DB),
    ]);

  return c.json({
    offices,
    statusTypes,
    employees,
    listedPeriods,
    holidays,
    attendance,
    settings,
    serverNow,
    userNames,
  });
});

attendanceRoutes.get('/attendance', async (c) => {
  const from = c.req.query('from') ?? '';
  const to = c.req.query('to') ?? '';
  if (!isValidDateStr(from) || !isValidDateStr(to) || to < from) {
    return jsonError(
      c,
      400,
      ERROR_CODES.INVALID_DATE_RANGE,
      'Please choose a valid start and end date.',
    );
  }
  const span = daysBetweenInclusive(from, to);
  if (span > MAX_ATTENDANCE_RANGE_DAYS) {
    return jsonError(
      c,
      400,
      ERROR_CODES.INVALID_DATE_RANGE,
      `Date range cannot exceed ${MAX_ATTENDANCE_RANGE_DAYS} days per request.`,
    );
  }

  const [attendance, holidays] = await Promise.all([
    getAttendanceInRange(c.env.DB, from, to),
    getHolidaysInRange(c.env.DB, from, to),
  ]);
  return c.json({ attendance, holidays });
});

attendanceRoutes.get('/attendance/:code/:date/history', async (c) => {
  const code = c.req.param('code').trim();
  const workDate = c.req.param('date').trim();
  if (!code || !isValidDateStr(workDate)) {
    return jsonError(c, 400, ERROR_CODES.VALIDATION_ERROR, 'Invalid employee code or date.');
  }

  const { results } = await c.env.DB.prepare(
    `SELECT h.id, h.employee_code, h.work_date, h.old_status, h.old_source,
            h.new_status, h.new_source, h.changed_by, u.username AS changed_by_username,
            h.changed_at, h.reason, h.action
     FROM entry_history h
     LEFT JOIN users u ON u.id = h.changed_by
     WHERE h.employee_code = ? AND h.work_date = ?
     ORDER BY h.id DESC`,
  )
    .bind(code, workDate)
    .all<EntryHistoryRow>();

  return c.json({ history: results });
});

/**
 * Propagates carry-forward changes forward on subsequent unedited working days
 * (never altering explicit `source = 'user'` rows).
 */
async function propagateCarryForwardForward(params: {
  db: D1Database;
  employee: Employee;
  periods: EmployeeListedPeriod[];
  startAfterDate: string;
  today: string;
  isAfterCutoff: boolean;
  goLiveDate: string;
  holidays: Holiday[];
  entriesByDate: Map<string, AttendanceEntry>;
  carryCodes: Set<string>;
  nowIso: string;
  statements: D1PreparedStatement[];
}): Promise<void> {
  const {
    db,
    employee,
    periods,
    startAfterDate,
    today,
    isAfterCutoff,
    holidays,
    entriesByDate,
    carryCodes,
    nowIso,
    statements,
  } = params;

  let cur = addDays(startAfterDate, 1);
  // Look at previous date's effective status
  let prevEntry = entriesByDate.get(startAfterDate) ?? null;

  while (cur <= today) {
    if (!isEmployeeListedOnDate(employee, periods, cur)) break;
    if (isHolidayForOffice(holidays, employee.office_id, cur)) {
      cur = addDays(cur, 1);
      continue;
    }

    const existing = entriesByDate.get(cur) ?? null;
    // Stop immediately upon reaching any explicit USER edit
    if (existing && existing.source === 'user') {
      break;
    }

    const shouldCarry =
      prevEntry !== null &&
      prevEntry.source !== 'system_holiday' &&
      carryCodes.has(prevEntry.status_code);

    if (shouldCarry && prevEntry) {
      const nextCode = prevEntry.status_code;
      if (!existing || existing.status_code !== nextCode || existing.source !== 'system_carry_forward') {
        const updated: AttendanceEntry = {
          employee_code: employee.employee_code,
          work_date: cur,
          status_code: nextCode,
          source: 'system_carry_forward',
          set_by: null,
          client_edit_at: null,
          server_updated_at: nowIso,
          reason: null,
        };
        entriesByDate.set(cur, updated);
        statements.push(
          db
            .prepare(
              `INSERT INTO attendance_entries
               (employee_code, work_date, status_code, source, set_by, client_edit_at, server_updated_at, reason)
               VALUES (?, ?, ?, 'system_carry_forward', NULL, NULL, ?, NULL)
               ON CONFLICT(employee_code, work_date) DO UPDATE SET
                 status_code=excluded.status_code,
                 source='system_carry_forward',
                 set_by=NULL,
                 client_edit_at=NULL,
                 server_updated_at=excluded.server_updated_at,
                 reason=NULL`,
            )
            .bind(employee.employee_code, cur, nextCode, nowIso),
        );
        statements.push(
          db
            .prepare(
              `INSERT INTO entry_history
               (employee_code, work_date, old_status, old_source, new_status, new_source, changed_by, changed_at, reason, action)
               VALUES (?, ?, ?, ?, ?, 'system_carry_forward', NULL, ?, NULL, 'carry_forward')`,
            )
            .bind(
              employee.employee_code,
              cur,
              existing?.status_code ?? null,
              existing?.source ?? null,
              nextCode,
              nowIso,
            ),
        );
        prevEntry = updated;
      } else {
        prevEntry = existing;
      }
    } else {
      // Stop carrying forward: clear unedited system_carry_forward rows
      if (existing && existing.source === 'system_carry_forward') {
        if (cur === today && isAfterCutoff) {
          const updated: AttendanceEntry = {
            employee_code: employee.employee_code,
            work_date: cur,
            status_code: 'P',
            source: 'system_cutoff',
            set_by: null,
            client_edit_at: null,
            server_updated_at: nowIso,
            reason: null,
          };
          entriesByDate.set(cur, updated);
          statements.push(
            db
              .prepare(
                `UPDATE attendance_entries
                 SET status_code='P', source='system_cutoff', set_by=NULL, client_edit_at=NULL, server_updated_at=?, reason=NULL
                 WHERE employee_code=? AND work_date=?`,
              )
              .bind(nowIso, employee.employee_code, cur),
          );
          statements.push(
            db
              .prepare(
                `INSERT INTO entry_history
                 (employee_code, work_date, old_status, old_source, new_status, new_source, changed_by, changed_at, reason, action)
                 VALUES (?, ?, ?, ?, 'P', 'system_cutoff', NULL, ?, NULL, 'cutoff')`,
              )
              .bind(employee.employee_code, cur, existing.status_code, existing.source, nowIso),
          );
          prevEntry = updated;
        } else {
          entriesByDate.delete(cur);
          statements.push(
            db
              .prepare('DELETE FROM attendance_entries WHERE employee_code=? AND work_date=?')
              .bind(employee.employee_code, cur),
          );
          statements.push(
            db
              .prepare(
                `INSERT INTO entry_history
                 (employee_code, work_date, old_status, old_source, new_status, new_source, changed_by, changed_at, reason, action)
                 VALUES (?, ?, ?, ?, NULL, NULL, NULL, ?, NULL, 'carry_forward')`,
              )
              .bind(employee.employee_code, cur, existing.status_code, existing.source, nowIso),
          );
          prevEntry = null;
        }
      } else {
        // Nothing to clear; stop propagation
        break;
      }
    }

    cur = addDays(cur, 1);
  }
}

attendanceRoutes.post('/sync', async (c) => {
  let body: { mutations?: unknown; since?: unknown };
  try {
    body = await c.req.json();
  } catch {
    return jsonError(c, 400, ERROR_CODES.VALIDATION_ERROR, 'Invalid request body.');
  }

  const mutations = Array.isArray(body.mutations) ? (body.mutations as SyncMutation[]) : [];
  if (mutations.length > MAX_SYNC_BATCH) {
    return jsonError(
      c,
      400,
      ERROR_CODES.VALIDATION_ERROR,
      `A sync batch may contain at most ${MAX_SYNC_BATCH} mutations.`,
    );
  }

  const user = c.get('user');
  const since = typeof body.since === 'string' && body.since.trim() ? body.since.trim() : null;

  const settings = await getSettings(c.env.DB);
  const serverNowDate = new Date();
  const serverNow = serverNowDate.toISOString();
  const { date: today, time: localTime } = getLocalDateAndTime(serverNowDate, settings.timezone);
  const isAfterCutoff = timeToMinutes(localTime) >= timeToMinutes(settings.cutoff_time);

  const [offices, statusTypes, employees, listedPeriods, holidays, userNames] = await Promise.all([
    getOffices(c.env.DB),
    getStatusTypes(c.env.DB),
    getEmployees(c.env.DB),
    getAllListedPeriods(c.env.DB),
    getAllHolidays(c.env.DB),
    getUserNamesMap(c.env.DB),
  ]);

  const carryCodes = getCarryForwardCodeSet(statusTypes);
  const statusMap = new Map(statusTypes.map((s) => [s.code, s]));
  const empMap = new Map(employees.map((e) => [e.employee_code, e]));
  const periodsByEmp = new Map<string, EmployeeListedPeriod[]>();
  for (const p of listedPeriods) {
    const arr = periodsByEmp.get(p.employee_code) ?? [];
    arr.push(p);
    periodsByEmp.set(p.employee_code, arr);
  }

  // Pre-load existing attendance for affected employees across relevant date window
  const affectedEmpCodes = [...new Set(mutations.map((m) => m.employeeCode).filter(Boolean))];
  const entriesByEmp = new Map<string, Map<string, AttendanceEntry>>();
  if (affectedEmpCodes.length > 0) {
    let minDate = today;
    for (const m of mutations) {
      if (isValidDateStr(m.workDate) && m.workDate < minDate) {
        minDate = m.workDate;
      }
    }
    const lookbackStart = addDays(minDate, -60) < settings.go_live_date
      ? settings.go_live_date
      : addDays(minDate, -60);
    const existingRows = await getAttendanceInRange(c.env.DB, lookbackStart, today);
    for (const row of existingRows) {
      const m = entriesByEmp.get(row.employee_code) ?? new Map<string, AttendanceEntry>();
      m.set(row.work_date, row);
      entriesByEmp.set(row.employee_code, m);
    }
  }

  // Sort mutations by effective edit timestamp so batch order matches chronological order
  const indexed = mutations.map((m, idx) => {
    const rawMs = Date.parse(m.clientEditAt);
    const offset = Number.isFinite(m.clockOffsetMs) ? m.clockOffsetMs : 0;
    const effMs = Number.isFinite(rawMs) ? rawMs + offset : Date.parse(serverNow);
    return { m, idx, effMs };
  });
  indexed.sort((a, b) => a.effMs - b.effMs || a.idx - b.idx);

  const resultsByIdx = new Array<SyncResultItem>(mutations.length);
  const statements: D1PreparedStatement[] = [];

  for (const { m, idx, effMs } of indexed) {
    const effIso = new Date(effMs).toISOString();
    const reason = typeof m.reason === 'string' && m.reason.trim() ? m.reason.trim().slice(0, 500) : null;

    if (!m.clientMutationId || !m.employeeCode || !m.workDate) {
      resultsByIdx[idx] = {
        clientMutationId: m.clientMutationId ?? '',
        status: 'rejected',
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Mutation is missing required fields.',
      };
      continue;
    }

    if (
      !isValidDateStr(m.workDate) ||
      m.workDate < settings.go_live_date ||
      m.workDate > today
    ) {
      resultsByIdx[idx] = {
        clientMutationId: m.clientMutationId,
        status: 'rejected',
        code: ERROR_CODES.INVALID_DATE,
        message: `Date ${m.workDate} is outside the allowed range (${settings.go_live_date} to ${today}).`,
      };
      continue;
    }

    const emp = empMap.get(m.employeeCode);
    const periods = emp ? (periodsByEmp.get(emp.employee_code) ?? []) : [];
    if (!emp || !isEmployeeListedOnDate(emp, periods, m.workDate)) {
      resultsByIdx[idx] = {
        clientMutationId: m.clientMutationId,
        status: 'rejected',
        code: ERROR_CODES.EMPLOYEE_NOT_LISTED,
        message: `Employee ${m.employeeCode} is not listed on ${m.workDate}.`,
      };
      continue;
    }

    const empEntries = entriesByEmp.get(emp.employee_code) ?? new Map<string, AttendanceEntry>();
    entriesByEmp.set(emp.employee_code, empEntries);
    const existing = empEntries.get(m.workDate) ?? null;

    // Lock attendance edits on holidays (Sat/Sun default weekly offs unless revoked, or declared holidays)
    if (isHolidayForOffice(holidays, emp.office_id, m.workDate)) {
      resultsByIdx[idx] = {
        clientMutationId: m.clientMutationId,
        status: m.action === 'bulk_mark' ? 'dropped' : 'rejected',
        code: m.action === 'bulk_mark' ? undefined : ERROR_CODES.WEEKLY_OFF_LOCKED,
        message: 'This date is a holiday. Revoke the holiday first to edit attendance.',
        entry: existing,
      };
      continue;
    }

    if (m.action === 'bulk_mark') {
      // Mark All Present NEVER overwrites user entries, HOLIDAY, or auto-carried-forward EL/ML/UEL/NA
      if (
        existing &&
        (existing.source === 'user' ||
          existing.source === 'system_holiday' ||
          existing.source === 'system_carry_forward')
      ) {
        resultsByIdx[idx] = {
          clientMutationId: m.clientMutationId,
          status: 'dropped',
          message: 'Skipped to keep existing status.',
          entry: existing,
        };
        continue;
      }

      const nextEntry: AttendanceEntry = {
        employee_code: emp.employee_code,
        work_date: m.workDate,
        status_code: 'P',
        source: 'user',
        set_by: user.id,
        set_by_username: user.username,
        client_edit_at: effIso,
        server_updated_at: serverNow,
        reason: null,
      };
      empEntries.set(m.workDate, nextEntry);
      statements.push(
        c.env.DB.prepare(
          `INSERT INTO attendance_entries
           (employee_code, work_date, status_code, source, set_by, client_edit_at, server_updated_at, reason)
           VALUES (?, ?, 'P', 'user', ?, ?, ?, NULL)
           ON CONFLICT(employee_code, work_date) DO UPDATE SET
             status_code='P', source='user', set_by=excluded.set_by,
             client_edit_at=excluded.client_edit_at, server_updated_at=excluded.server_updated_at, reason=NULL`,
        ).bind(emp.employee_code, m.workDate, user.id, effIso, serverNow),
      );
      statements.push(
        c.env.DB.prepare(
          `INSERT INTO entry_history
           (employee_code, work_date, old_status, old_source, new_status, new_source, changed_by, changed_at, reason, action)
           VALUES (?, ?, ?, ?, 'P', 'user', ?, ?, NULL, 'bulk_mark')`,
        ).bind(
          emp.employee_code,
          m.workDate,
          existing?.status_code ?? null,
          existing?.source ?? null,
          user.id,
          serverNow,
        ),
      );

      resultsByIdx[idx] = {
        clientMutationId: m.clientMutationId,
        status: 'accepted',
        entry: nextEntry,
      };
      continue;
    }

    if (m.action === 'clear') {
      if (existing && existing.source === 'user') {
        const existingEffMs = Date.parse(existing.client_edit_at ?? existing.server_updated_at);
        if (Number.isFinite(existingEffMs) && effMs < existingEffMs) {
          statements.push(
            c.env.DB.prepare(
              `INSERT INTO entry_history
               (employee_code, work_date, old_status, old_source, new_status, new_source, changed_by, changed_at, reason, action)
               VALUES (?, ?, NULL, 'user', ?, ?, ?, ?, ?, 'conflict_override')`,
            ).bind(
              emp.employee_code,
              m.workDate,
              existing.status_code,
              existing.source,
              user.id,
              serverNow,
              reason,
            ),
          );
          resultsByIdx[idx] = {
            clientMutationId: m.clientMutationId,
            status: 'dropped',
            message: 'A newer edit already exists for this entry.',
            entry: existing,
          };
          continue;
        }
      }

      const fallback = computeSystemDefault({
        employee: emp,
        periods,
        workDate: m.workDate,
        today,
        isAfterCutoff,
        goLiveDate: settings.go_live_date,
        holidays,
        entriesByDate: empEntries,
        carryForwardCodes: carryCodes,
      });

      if (fallback) {
        const restored: AttendanceEntry = {
          employee_code: emp.employee_code,
          work_date: m.workDate,
          status_code: fallback.statusCode,
          source: fallback.source,
          set_by: null,
          client_edit_at: null,
          server_updated_at: serverNow,
          reason: null,
        };
        empEntries.set(m.workDate, restored);
        statements.push(
          c.env.DB.prepare(
            `INSERT INTO attendance_entries
             (employee_code, work_date, status_code, source, set_by, client_edit_at, server_updated_at, reason)
             VALUES (?, ?, ?, ?, NULL, NULL, ?, NULL)
             ON CONFLICT(employee_code, work_date) DO UPDATE SET
               status_code=excluded.status_code, source=excluded.source, set_by=NULL,
               client_edit_at=NULL, server_updated_at=excluded.server_updated_at, reason=NULL`,
          ).bind(emp.employee_code, m.workDate, fallback.statusCode, fallback.source, serverNow),
        );
        statements.push(
          c.env.DB.prepare(
            `INSERT INTO entry_history
             (employee_code, work_date, old_status, old_source, new_status, new_source, changed_by, changed_at, reason, action)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'clear')`,
          ).bind(
            emp.employee_code,
            m.workDate,
            existing?.status_code ?? null,
            existing?.source ?? null,
            fallback.statusCode,
            fallback.source,
            user.id,
            serverNow,
            reason,
          ),
        );
        resultsByIdx[idx] = {
          clientMutationId: m.clientMutationId,
          status: 'accepted',
          entry: restored,
        };
      } else {
        empEntries.delete(m.workDate);
        statements.push(
          c.env.DB.prepare('DELETE FROM attendance_entries WHERE employee_code=? AND work_date=?').bind(
            emp.employee_code,
            m.workDate,
          ),
        );
        statements.push(
          c.env.DB.prepare(
            `INSERT INTO entry_history
             (employee_code, work_date, old_status, old_source, new_status, new_source, changed_by, changed_at, reason, action)
             VALUES (?, ?, ?, ?, NULL, NULL, ?, ?, ?, 'clear')`,
          ).bind(
            emp.employee_code,
            m.workDate,
            existing?.status_code ?? null,
            existing?.source ?? null,
            user.id,
            serverNow,
            reason,
          ),
        );
        resultsByIdx[idx] = {
          clientMutationId: m.clientMutationId,
          status: 'accepted',
          entry: null,
        };
      }

      if (m.workDate < today) {
        await propagateCarryForwardForward({
          db: c.env.DB,
          employee: emp,
          periods,
          startAfterDate: m.workDate,
          today,
          isAfterCutoff,
          goLiveDate: settings.go_live_date,
          holidays,
          entriesByDate: empEntries,
          carryCodes,
          nowIso: serverNow,
          statements,
        });
      }
      continue;
    }

    // Individual `set` action
    const statusCode = (m.statusCode ?? '').trim().toUpperCase();
    const st = statusMap.get(statusCode);
    // Note: hidden statuses remain accepted if selected offline before being hidden (FR-004)
    if (!st || statusCode === 'V' || statusCode === 'HOLIDAY') {
      resultsByIdx[idx] = {
        clientMutationId: m.clientMutationId,
        status: 'rejected',
        code: ERROR_CODES.UNKNOWN_STATUS,
        message: `Unknown status code "${statusCode}".`,
      };
      continue;
    }

    let historyAction: 'set' | 'conflict_override' = 'set';
    if (existing && existing.source === 'user') {
      const existingEffMs = Date.parse(existing.client_edit_at ?? existing.server_updated_at);
      if (Number.isFinite(existingEffMs) && effMs < existingEffMs) {
        // Incoming edit is older — keep existing winner, record losing attempt in history
        statements.push(
          c.env.DB.prepare(
            `INSERT INTO entry_history
             (employee_code, work_date, old_status, old_source, new_status, new_source, changed_by, changed_at, reason, action)
             VALUES (?, ?, ?, 'user', ?, 'user', ?, ?, ?, 'conflict_override')`,
          ).bind(
            emp.employee_code,
            m.workDate,
            statusCode,
            existing.status_code,
            user.id,
            serverNow,
            reason,
          ),
        );
        resultsByIdx[idx] = {
          clientMutationId: m.clientMutationId,
          status: 'dropped',
          message: 'A newer edit already exists for this entry.',
          entry: existing,
        };
        continue;
      }
      if (existing.set_by !== user.id) {
        historyAction = 'conflict_override';
      }
    }

    const nextEntry: AttendanceEntry = {
      employee_code: emp.employee_code,
      work_date: m.workDate,
      status_code: statusCode,
      source: 'user',
      set_by: user.id,
      set_by_username: user.username,
      client_edit_at: effIso,
      server_updated_at: serverNow,
      reason,
    };
    empEntries.set(m.workDate, nextEntry);
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO attendance_entries
         (employee_code, work_date, status_code, source, set_by, client_edit_at, server_updated_at, reason)
         VALUES (?, ?, ?, 'user', ?, ?, ?, ?)
         ON CONFLICT(employee_code, work_date) DO UPDATE SET
           status_code=excluded.status_code, source='user', set_by=excluded.set_by,
           client_edit_at=excluded.client_edit_at, server_updated_at=excluded.server_updated_at, reason=excluded.reason`,
      ).bind(emp.employee_code, m.workDate, statusCode, user.id, effIso, serverNow, reason),
    );
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO entry_history
         (employee_code, work_date, old_status, old_source, new_status, new_source, changed_by, changed_at, reason, action)
         VALUES (?, ?, ?, ?, ?, 'user', ?, ?, ?, ?)`,
      ).bind(
        emp.employee_code,
        m.workDate,
        existing?.status_code ?? null,
        existing?.source ?? null,
        statusCode,
        user.id,
        serverNow,
        reason,
        historyAction,
      ),
    );

    if (m.workDate < today) {
      await propagateCarryForwardForward({
        db: c.env.DB,
        employee: emp,
        periods,
        startAfterDate: m.workDate,
        today,
        isAfterCutoff,
        goLiveDate: settings.go_live_date,
        holidays,
        entriesByDate: empEntries,
        carryCodes,
        nowIso: serverNow,
        statements,
      });
    }

    resultsByIdx[idx] = {
      clientMutationId: m.clientMutationId,
      status: 'accepted',
      entry: nextEntry,
    };
  }

  // Write all mutations & history atomically in chunks within D1 batch limits
  for (let i = 0; i < statements.length; i += 80) {
    await c.env.DB.batch(statements.slice(i, i + 80));
  }

  // Pull delta (recent 30 days or since last sync timestamp)
  const rawFrom = addDays(today, -(CACHE_DAYS - 1));
  const cacheFrom = rawFrom < settings.go_live_date ? settings.go_live_date : rawFrom;
  const deltaAttendance = since
    ? await getAttendanceSince(c.env.DB, since)
    : await getAttendanceInRange(c.env.DB, cacheFrom, today);

  return c.json({
    serverNow,
    results: resultsByIdx,
    delta: {
      attendance: deltaAttendance,
      holidays,
      employees,
      listedPeriods,
      offices,
      statusTypes,
      settings,
      userNames,
    },
  });
});
