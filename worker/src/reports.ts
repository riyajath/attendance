import { Hono } from 'hono';
import { ERROR_CODES, MAX_ATTENDANCE_RANGE_DAYS } from '../../shared/constants';
import {
  addDays,
  getLocalDateAndTime,
  isValidDateStr,
  isWeekend,
  listDatesInRange,
} from '../../shared/date';
import { isDateListedInPeriods, isDeclaredHoliday } from '../../shared/eligibility';
import type { EmployeeListedPeriod, ReportRow } from '../../shared/types';
import {
  getAllHolidays,
  getAllListedPeriods,
  getAttendanceInRange,
  getEmployees,
  getOffices,
  getSettings,
  getStatusTypes,
} from './db';
import type { HonoEnv } from './env';
import { jsonError, requireAuthMiddleware } from './middleware';

export const reportRoutes = new Hono<HonoEnv>();

reportRoutes.use('*', requireAuthMiddleware);

/**
 * Reports aggregation (FR-011).
 * Uses D1 GROUP BY for recorded attendance entries and adds implicit Sat/Sun/declared HOLIDAY counts.
 * Whole numbers only; no percentages (NG-020).
 */
reportRoutes.get('/reports', async (c) => {
  const from = c.req.query('from') ?? '';
  const to = c.req.query('to') ?? '';
  const designation = (c.req.query('designation') ?? '').trim();
  const includeInactive = c.req.query('includeInactive') === 'true' || c.req.query('includeInactive') === '1';

  if (!isValidDateStr(from) || !isValidDateStr(to)) {
    return jsonError(c, 400, ERROR_CODES.INVALID_DATE_RANGE, 'Please choose valid start and end dates.');
  }
  if (to < from) {
    return jsonError(
      c,
      400,
      ERROR_CODES.INVALID_DATE_RANGE,
      'End date cannot be before start date.',
    );
  }

  const [offices, statusTypes, employees, listedPeriods, holidays] = await Promise.all([
    getOffices(c.env.DB),
    getStatusTypes(c.env.DB),
    getEmployees(c.env.DB),
    getAllListedPeriods(c.env.DB),
    getAllHolidays(c.env.DB),
  ]);

  const officeMap = new Map(offices.map((o) => [o.id, o.name]));
  const statusCodes = [
    ...statusTypes
      .filter((s) => s.code !== 'V' && s.code !== 'HOLIDAY')
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((s) => s.code),
    'HOLIDAY',
  ];

  // D1 GROUP BY over attendance_entries
  const grouped = await c.env.DB.prepare(
    `SELECT employee_code, status_code, COUNT(*) AS cnt
     FROM attendance_entries
     WHERE work_date >= ? AND work_date <= ?
     GROUP BY employee_code, status_code`,
  )
    .bind(from, to)
    .all<{ employee_code: string; status_code: string; cnt: number }>();

  // Dates that already have any recorded entry per employee so implicit HOLIDAY doesn't double-count
  const recordedHolidayDates = await c.env.DB.prepare(
    `SELECT employee_code, work_date
     FROM attendance_entries
     WHERE work_date >= ? AND work_date <= ?`,
  )
    .bind(from, to)
    .all<{ employee_code: string; work_date: string }>();
  const recordedSet = new Set(
    recordedHolidayDates.results.map((r) => `${r.employee_code}||${r.work_date}`),
  );

  const countMap = new Map<string, Record<string, number>>();
  for (const row of grouped.results) {
    const rec = countMap.get(row.employee_code) ?? {};
    rec[row.status_code] = (rec[row.status_code] ?? 0) + Number(row.cnt);
    countMap.set(row.employee_code, rec);
  }

  const periodsByEmp = new Map<string, EmployeeListedPeriod[]>();
  for (const p of listedPeriods) {
    const arr = periodsByEmp.get(p.employee_code) ?? [];
    arr.push(p);
    periodsByEmp.set(p.employee_code, arr);
  }

  const filteredEmployees = employees.filter((e) => {
    if (e.status === 'Vacant') return false;
    if (!includeInactive && e.status !== 'Active') return false;
    if (designation && e.designation.toLowerCase() !== designation.toLowerCase()) return false;
    return true;
  });

  const dates = listDatesInRange(from, to);
  const totals: Record<string, number> & { working_days_marked: number; employee_count: number } = {
    working_days_marked: 0,
    employee_count: filteredEmployees.length,
  };
  for (const code of statusCodes) totals[code] = 0;

  let anyRecordedEntries = false;
  const rows: ReportRow[] = [];

  for (const emp of filteredEmployees) {
    const periods = periodsByEmp.get(emp.employee_code) ?? [];
    const empCounts: Record<string, number> = {};
    for (const code of statusCodes) empCounts[code] = 0;

    const dbCounts = countMap.get(emp.employee_code) ?? {};
    let wdm = 0;

    for (const [code, cnt] of Object.entries(dbCounts)) {
      if (cnt > 0) anyRecordedEntries = true;
      empCounts[code] = (empCounts[code] ?? 0) + cnt;
      if (code !== 'HOLIDAY' && code !== 'V') {
        wdm += cnt;
      }
    }

    // Add implicit Sat/Sun/declared HOLIDAY counts for listed dates with no DB row
    for (const d of dates) {
      if (!isDateListedInPeriods(periods, d)) continue;
      if (recordedSet.has(`${emp.employee_code}||${d}`)) continue;
      if (isWeekend(d) || isDeclaredHoliday(holidays, emp.office_id, d)) {
        empCounts.HOLIDAY = (empCounts.HOLIDAY ?? 0) + 1;
      }
    }

    for (const code of statusCodes) {
      totals[code] = (totals[code] ?? 0) + (empCounts[code] ?? 0);
    }
    totals.working_days_marked += wdm;

    rows.push({
      employee_code: emp.employee_code,
      sno: emp.sno,
      name: emp.name,
      designation: emp.designation,
      office_id: emp.office_id,
      office_name: officeMap.get(emp.office_id) ?? '',
      status: emp.status,
      counts: empCounts,
      working_days_marked: wdm,
    });
  }

  return c.json({
    rows,
    totals,
    statusCodes,
    hasRecords: anyRecordedEntries,
  });
});

/**
 * Paginated raw export data for client-side SheetJS 3-sheet workbook generation (FR-008).
 * Pages in 60-day chunks via `cursor` query param (YYYY-MM-DD start of next chunk).
 */
reportRoutes.get('/export-data', async (c) => {
  const settings = await getSettings(c.env.DB);
  const today = getLocalDateAndTime(new Date(), settings.timezone).date;
  const cursorParam = (c.req.query('cursor') ?? '').trim();

  const from = cursorParam && isValidDateStr(cursorParam) ? cursorParam : settings.go_live_date;
  const chunkEnd = addDays(from, MAX_ATTENDANCE_RANGE_DAYS - 1);
  const to = chunkEnd > today ? today : chunkEnd;
  const nextCursor = to < today ? addDays(to, 1) : null;

  const isFirstPage = !cursorParam;
  const attendance = from <= to ? await getAttendanceInRange(c.env.DB, from, to) : [];

  if (!isFirstPage) {
    return c.json({
      from,
      to,
      nextCursor,
      attendance,
    });
  }

  const [offices, statusTypes, employees, listedPeriods, holidays, totalEntriesRow] =
    await Promise.all([
      getOffices(c.env.DB),
      getStatusTypes(c.env.DB),
      getEmployees(c.env.DB),
      getAllListedPeriods(c.env.DB),
      getAllHolidays(c.env.DB),
      c.env.DB.prepare('SELECT COUNT(*) AS cnt FROM attendance_entries').first<{ cnt: number }>(),
    ]);

  return c.json({
    from,
    to,
    goLiveDate: settings.go_live_date,
    localToday: today,
    nextCursor,
    totalEntryCount: Number(totalEntriesRow?.cnt ?? 0),
    offices,
    statusTypes,
    employees,
    listedPeriods,
    holidays,
    attendance,
  });
});
