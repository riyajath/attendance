import { describe, expect, it } from 'vitest';
import {
  computeCarryForwardStatus,
  computeSystemDefault,
  isEmployeeListedOnDate,
  isHolidayForOffice,
  isWorkingDayMarkedStatus,
} from '../../shared/eligibility';
import type { AttendanceEntry, Employee, EmployeeListedPeriod, Holiday } from '../../shared/types';

const baseEmp: Employee = {
  employee_code: 'EMP-001',
  sno: 1,
  name: 'Asha Rao',
  designation: 'Clerk',
  office_id: 1,
  status: 'Active',
  is_retired: 0,
  updated_at: '2026-01-01T00:00:00.000Z',
};

function makeEntry(date: string, code: string, source: AttendanceEntry['source'] = 'user'): AttendanceEntry {
  return {
    employee_code: 'EMP-001',
    work_date: date,
    status_code: code,
    source,
    set_by: source === 'user' ? 1 : null,
    client_edit_at: null,
    server_updated_at: '2026-01-01T00:00:00.000Z',
    reason: null,
  };
}

describe('eligibility & auto carry-forward', () => {
  it('excludes vacant posts, retired posts, pre-start dates, and inactive gaps', () => {
    const periods: EmployeeListedPeriod[] = [
      { employee_code: 'EMP-001', start_date: '2026-01-10', deactivated_date: '2026-01-20' },
      { employee_code: 'EMP-001', start_date: '2026-01-25', deactivated_date: null },
    ];
    expect(isEmployeeListedOnDate(baseEmp, periods, '2026-01-09')).toBe(false);
    expect(isEmployeeListedOnDate(baseEmp, periods, '2026-01-10')).toBe(true);
    expect(isEmployeeListedOnDate(baseEmp, periods, '2026-01-19')).toBe(true);
    expect(isEmployeeListedOnDate(baseEmp, periods, '2026-01-20')).toBe(false);
    expect(isEmployeeListedOnDate(baseEmp, periods, '2026-01-24')).toBe(false);
    expect(isEmployeeListedOnDate(baseEmp, periods, '2026-01-25')).toBe(true);

    expect(
      isEmployeeListedOnDate({ status: 'Vacant', is_retired: 0 }, periods, '2026-01-12'),
    ).toBe(false);
    expect(
      isEmployeeListedOnDate({ status: 'Active', is_retired: 1 }, periods, '2026-01-12'),
    ).toBe(false);
  });

  it('carries forward EL, ML, UEL, MAL, D, TR, NA across weekends and declared holidays', () => {
    const periods: EmployeeListedPeriod[] = [
      { employee_code: 'EMP-001', start_date: '2026-01-01', deactivated_date: null },
    ];
    // 2026-01-02 Fri, 03 Sat, 04 Sun, 05 Mon (declared holiday), 06 Tue
    const holidays: Holiday[] = [
      { holiday_date: '2026-01-05', office_id: 1, is_cancelled: 0, declared_at: '2026-01-01T00:00:00Z' },
    ];

    for (const code of ['EL', 'ML', 'UEL', 'MAL', 'D', 'TR', 'NA']) {
      const entries = new Map<string, AttendanceEntry>([['2026-01-02', makeEntry('2026-01-02', code)]]);
      // Weekend & declared holiday stay null (HOLIDAY wins)
      expect(
        computeCarryForwardStatus({
          employee: baseEmp,
          periods,
          workDate: '2026-01-03',
          goLiveDate: '2026-01-01',
          holidays,
          entriesByDate: entries,
        }),
      ).toBeNull();
      expect(
        computeCarryForwardStatus({
          employee: baseEmp,
          periods,
          workDate: '2026-01-05',
          goLiveDate: '2026-01-01',
          holidays,
          entriesByDate: entries,
        }),
      ).toBeNull();
      // Tuesday resumes from Friday
      expect(
        computeCarryForwardStatus({
          employee: baseEmp,
          periods,
          workDate: '2026-01-06',
          goLiveDate: '2026-01-01',
          holidays,
          entriesByDate: entries,
        }),
      ).toBe(code);
    }

    // Non-carry status (e.g. P or CL) stops carry-forward
    const entriesP = new Map<string, AttendanceEntry>([['2026-01-02', makeEntry('2026-01-02', 'P')]]);
    expect(
      computeCarryForwardStatus({
        employee: baseEmp,
        periods,
        workDate: '2026-01-06',
        goLiveDate: '2026-01-01',
        holidays,
        entriesByDate: entriesP,
      }),
    ).toBeNull();
  });

  it('computes system default on Clear (HOLIDAY > carry-forward > today after cutoff P)', () => {
    const periods: EmployeeListedPeriod[] = [
      { employee_code: 'EMP-001', start_date: '2026-01-01', deactivated_date: null },
    ];
    const entries = new Map<string, AttendanceEntry>([['2026-01-02', makeEntry('2026-01-02', 'ML')]]);
    expect(
      computeSystemDefault({
        employee: baseEmp,
        periods,
        workDate: '2026-01-05',
        today: '2026-01-05',
        isAfterCutoff: true,
        goLiveDate: '2026-01-01',
        holidays: [],
        entriesByDate: entries,
      }),
    ).toEqual({ statusCode: 'ML', source: 'system_carry_forward' });

    expect(
      computeSystemDefault({
        employee: baseEmp,
        periods,
        workDate: '2026-01-05',
        today: '2026-01-05',
        isAfterCutoff: true,
        goLiveDate: '2026-01-01',
        holidays: [],
        entriesByDate: new Map(),
      }),
    ).toEqual({ statusCode: 'P', source: 'system_cutoff' });

    expect(isWorkingDayMarkedStatus('P')).toBe(true);
    expect(isWorkingDayMarkedStatus('NA')).toBe(true);
    expect(isWorkingDayMarkedStatus('HOLIDAY')).toBe(false);
    expect(isWorkingDayMarkedStatus(null)).toBe(false);
  });

  it('treats revoked Saturday/Sunday (is_cancelled=1) as working days per office', () => {
    const sat = '2026-01-03';
    const sun = '2026-01-04';
    expect(isHolidayForOffice([], 1, sat)).toBe(true);
    expect(isHolidayForOffice([], 1, sun)).toBe(true);

    const revoked = [
      { holiday_date: sat, office_id: 1, is_cancelled: 1, declared_at: '' },
      { holiday_date: sun, office_id: 1, is_cancelled: 1, declared_at: '' },
    ];
    expect(isHolidayForOffice(revoked, 1, sat)).toBe(false);
    expect(isHolidayForOffice(revoked, 1, sun)).toBe(false);
    // Other office remains a default weekend holiday
    expect(isHolidayForOffice(revoked, 2, sat)).toBe(true);
    expect(isHolidayForOffice(revoked, 2, sun)).toBe(true);

    // Explicitly restored (is_cancelled=0) returns to holiday
    const restored = [{ holiday_date: sat, office_id: 1, is_cancelled: 0, declared_at: '' }];
    expect(isHolidayForOffice(restored, 1, sat)).toBe(true);
  });
});
