import { isWeekend, listDatesInRange } from '../../shared/date';
import { isDateListedInPeriods, isDeclaredHoliday } from '../../shared/eligibility';
import type { EmployeeListedPeriod, ReportResponse, ReportRow } from '../../shared/types';
import { db } from './db';

/**
 * Offline report computation from Dexie cache (FR-011).
 * Matches server D1 GROUP BY output strictly.
 */
export async function computeLocalReport(params: {
  from: string;
  to: string;
  designation: string;
  includeInactive: boolean;
}): Promise<ReportResponse> {
  const { from, to, designation, includeInactive } = params;
  const [offices, statusTypes, employees, listedPeriods, holidays, attendance] =
    await Promise.all([
      db.offices.toArray(),
      db.statusTypes.toArray(),
      db.employees.toArray(),
      db.listedPeriods.toArray(),
      db.holidays.toArray(),
      db.attendance.where('work_date').between(from, to, true, true).toArray(),
    ]);

  const officeMap = new Map(offices.map((o) => [o.id, o.name]));
  const statusCodes = [
    ...statusTypes
      .filter((s) => s.code !== 'V' && s.code !== 'HOLIDAY')
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((s) => s.code),
    'HOLIDAY',
  ];

  const periodsByEmp = new Map<string, EmployeeListedPeriod[]>();
  for (const p of listedPeriods) {
    const arr = periodsByEmp.get(p.employee_code) ?? [];
    arr.push(p);
    periodsByEmp.set(p.employee_code, arr);
  }

  const countMap = new Map<string, Record<string, number>>();
  const recordedSet = new Set<string>();
  for (const a of attendance) {
    recordedSet.add(`${a.employee_code}||${a.work_date}`);
    const rec = countMap.get(a.employee_code) ?? {};
    rec[a.status_code] = (rec[a.status_code] ?? 0) + 1;
    countMap.set(a.employee_code, rec);
  }

  const filtered = employees
    .filter((e) => {
      if (e.status === 'Vacant') return false;
      if (!includeInactive && e.status !== 'Active') return false;
      if (designation && e.designation.toLowerCase() !== designation.toLowerCase()) return false;
      return true;
    })
    .sort((a, b) => a.office_id - b.office_id || a.sno - b.sno || a.employee_code.localeCompare(b.employee_code));

  const dates = listDatesInRange(from, to);
  const totals: Record<string, number> & { working_days_marked: number; employee_count: number } = {
    working_days_marked: 0,
    employee_count: filtered.length,
  };
  for (const code of statusCodes) totals[code] = 0;

  let hasRecords = false;
  const rows: ReportRow[] = [];

  for (const emp of filtered) {
    const periods = periodsByEmp.get(emp.employee_code) ?? [];
    const empCounts: Record<string, number> = {};
    for (const code of statusCodes) empCounts[code] = 0;
    const dbCounts = countMap.get(emp.employee_code) ?? {};
    let wdm = 0;

    for (const [code, cnt] of Object.entries(dbCounts)) {
      if (cnt > 0) hasRecords = true;
      empCounts[code] = (empCounts[code] ?? 0) + cnt;
      if (code !== 'HOLIDAY' && code !== 'V') wdm += cnt;
    }

    for (const d of dates) {
      if (!isDateListedInPeriods(periods, d)) continue;
      if (recordedSet.has(`${emp.employee_code}||${d}`)) continue;
      if (isWeekend(d) || isDeclaredHoliday(holidays, emp.office_id, d)) {
        empCounts.HOLIDAY = (empCounts.HOLIDAY ?? 0) + 1;
      }
    }

    for (const code of statusCodes) totals[code] += empCounts[code] ?? 0;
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

  return { rows, totals, statusCodes, hasRecords };
}
