import { CARRY_FORWARD_CODES } from './constants';
import { addDays, isWeekend } from './date';
import type {
  AttendanceEntry,
  Employee,
  EmployeeListedPeriod,
  Holiday,
  StatusType,
} from './types';

/**
 * Returns true if the employee is listed (eligible for attendance marking) on workDate.
 * Vacant posts (current or retired) are never listed for daily marking.
 * An inactive gap between deactivated_date (exclusive) and next start_date (inclusive) is excluded.
 */
export function isEmployeeListedOnDate(
  employee: Pick<Employee, 'status' | 'is_retired'>,
  periods: EmployeeListedPeriod[],
  workDate: string,
): boolean {
  if (employee.status === 'Vacant' || employee.is_retired === 1) {
    return false;
  }
  return periods.some((p) => {
    if (workDate < p.start_date) return false;
    if (p.deactivated_date !== null && workDate >= p.deactivated_date) return false;
    return true;
  });
}

export function isDateListedInPeriods(
  periods: EmployeeListedPeriod[],
  workDate: string,
): boolean {
  return periods.some((p) => {
    if (workDate < p.start_date) return false;
    if (p.deactivated_date !== null && workDate >= p.deactivated_date) return false;
    return true;
  });
}

export function isDeclaredHoliday(
  holidays: Holiday[],
  officeId: number,
  workDate: string,
): boolean {
  return holidays.some(
    (h) => h.office_id === officeId && h.holiday_date === workDate && h.is_cancelled === 0,
  );
}

export function isHolidayForOffice(
  holidays: Holiday[],
  officeId: number,
  workDate: string,
): boolean {
  const row = holidays.find((h) => h.office_id === officeId && h.holiday_date === workDate);
  if (row) {
    return row.is_cancelled === 0;
  }
  return isWeekend(workDate);
}

export function getCarryForwardCodeSet(statusTypes?: StatusType[]): Set<string> {
  if (!statusTypes || statusTypes.length === 0) return CARRY_FORWARD_CODES;
  const set = new Set<string>();
  for (const s of statusTypes) {
    if (s.auto_carry_forward === 1) set.add(s.code);
  }
  return set;
}

/**
 * Finds the most recent working day strictly before `workDate` (and >= `goLiveDate`)
 * for the given office. Returns null if none exists in range.
 */
export function findPreviousWorkingDay(
  workDate: string,
  goLiveDate: string,
  officeId: number,
  holidays: Holiday[],
): string | null {
  let cursor = addDays(workDate, -1);
  // Safety bound: look back up to 366 days
  for (let i = 0; i < 366 && cursor >= goLiveDate; i++) {
    if (!isHolidayForOffice(holidays, officeId, cursor)) {
      return cursor;
    }
    cursor = addDays(cursor, -1);
  }
  return null;
}

/**
 * Determines the carry-forward status code for an eligible employee on `workDate`
 * based on the status on their last working day.
 * Returns null if `workDate` is a holiday, employee is not listed, or last working day
 * was not a carry-forward status (`EL`, `ML`, `UEL`, `NA`).
 */
export function computeCarryForwardStatus(params: {
  employee: Employee;
  periods: EmployeeListedPeriod[];
  workDate: string;
  goLiveDate: string;
  holidays: Holiday[];
  entriesByDate: Map<string, AttendanceEntry>;
  carryForwardCodes?: Set<string>;
}): string | null {
  const { employee, periods, workDate, goLiveDate, holidays, entriesByDate } = params;
  const carryCodes = params.carryForwardCodes ?? CARRY_FORWARD_CODES;

  if (!isEmployeeListedOnDate(employee, periods, workDate)) return null;
  if (isHolidayForOffice(holidays, employee.office_id, workDate)) return null;

  const prevWorkDay = findPreviousWorkingDay(workDate, goLiveDate, employee.office_id, holidays);
  if (!prevWorkDay) return null;

  // Carry-forward does not jump across an inactive gap where employee wasn't listed on prevWorkDay
  if (!isEmployeeListedOnDate(employee, periods, prevWorkDay)) return null;

  const prevEntry = entriesByDate.get(prevWorkDay);
  if (!prevEntry) return null;
  if (prevEntry.source === 'system_holiday') return null;

  return carryCodes.has(prevEntry.status_code) ? prevEntry.status_code : null;
}

/**
 * Determines whether an existing attendance entry is considered a "Working Days Marked" value.
 * Counts all status codes except HOLIDAY and Not Marked (null / empty).
 */
export function isWorkingDayMarkedStatus(statusCode: string | null | undefined): boolean {
  if (!statusCode) return false;
  return statusCode !== 'HOLIDAY' && statusCode !== 'V';
}

/**
 * Returns the system default status/source when clearing an explicit user edit
 * or displaying an unmarked cell.
 */
export function computeSystemDefault(params: {
  employee: Employee;
  periods: EmployeeListedPeriod[];
  workDate: string;
  today: string;
  isAfterCutoff: boolean;
  goLiveDate: string;
  holidays: Holiday[];
  entriesByDate: Map<string, AttendanceEntry>;
  carryForwardCodes?: Set<string>;
}): { statusCode: string; source: 'system_holiday' | 'system_carry_forward' | 'system_cutoff' } | null {
  const { employee, periods, workDate, today, isAfterCutoff, holidays } = params;
  if (!isEmployeeListedOnDate(employee, periods, workDate)) return null;

  if (isHolidayForOffice(holidays, employee.office_id, workDate)) {
    return { statusCode: 'HOLIDAY', source: 'system_holiday' };
  }

  const cf = computeCarryForwardStatus(params);
  if (cf) {
    return { statusCode: cf, source: 'system_carry_forward' };
  }

  if (workDate === today && isAfterCutoff) {
    return { statusCode: 'P', source: 'system_cutoff' };
  }

  return null;
}
