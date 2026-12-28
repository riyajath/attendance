import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { buildAttendanceWorkbook, getExportFilename } from '../../shared/export-excel';
import type { StatusType } from '../../shared/types';

const statusTypes: StatusType[] = [
  { code: 'P', full_name: 'Present', is_selectable: 1, auto_carry_forward: 0, is_hidden: 0, sort_order: 1 },
  { code: 'CL', full_name: 'Casual Leave', is_selectable: 1, auto_carry_forward: 0, is_hidden: 0, sort_order: 2 },
  { code: 'EL', full_name: 'Earned Leave', is_selectable: 1, auto_carry_forward: 1, is_hidden: 0, sort_order: 3 },
  { code: 'NA', full_name: 'Not Attended', is_selectable: 1, auto_carry_forward: 1, is_hidden: 0, sort_order: 4 },
  { code: 'V', full_name: 'Vacant', is_selectable: 0, auto_carry_forward: 0, is_hidden: 0, sort_order: 5 },
  { code: 'HOLIDAY', full_name: 'Holiday', is_selectable: 0, auto_carry_forward: 0, is_hidden: 0, sort_order: 6 },
];

describe('4-sheet Excel export (FR-008)', () => {
  it('builds Attendance History, Summary Totals with COUNTIF, Day Summary, and Status Reference matching hand counts', () => {
    const wb = buildAttendanceWorkbook({
      offices: [{ id: 1, name: 'Head Office' }],
      statusTypes,
      employees: [
        { employee_code: 'E1', sno: 1, name: 'Alice', designation: 'Clerk', office_id: 1, status: 'Active', is_retired: 0, updated_at: '' },
        { employee_code: 'E2', sno: 2, name: 'Bob', designation: 'Officer', office_id: 1, status: 'Inactive', is_retired: 0, updated_at: '' },
        { employee_code: 'E3', sno: 3, name: 'Caro', designation: 'Clerk', office_id: 1, status: 'Active', is_retired: 0, updated_at: '' },
        { employee_code: 'VAC-1', sno: 4, name: null, designation: 'Clerk', office_id: 1, status: 'Vacant', is_retired: 0, updated_at: '' },
      ],
      listedPeriods: [
        { employee_code: 'E1', start_date: '2026-01-01', deactivated_date: null },
        // Bob deactivated on 2026-01-05 (first unlisted day)
        { employee_code: 'E2', start_date: '2026-01-01', deactivated_date: '2026-01-05' },
        { employee_code: 'E3', start_date: '2026-01-01', deactivated_date: null },
      ],
      holidays: [],
      attendance: [
        { employee_code: 'E1', work_date: '2026-01-01', status_code: 'P', source: 'user', set_by: 1, client_edit_at: null, server_updated_at: '', reason: null },
        { employee_code: 'E1', work_date: '2026-01-02', status_code: 'CL', source: 'user', set_by: 1, client_edit_at: null, server_updated_at: '', reason: null },
        { employee_code: 'E2', work_date: '2026-01-01', status_code: 'P', source: 'user', set_by: 1, client_edit_at: null, server_updated_at: '', reason: null },
        { employee_code: 'E2', work_date: '2026-01-02', status_code: 'P', source: 'user', set_by: 1, client_edit_at: null, server_updated_at: '', reason: null },
        { employee_code: 'E3', work_date: '2026-01-05', status_code: 'EL', source: 'user', set_by: 1, client_edit_at: null, server_updated_at: '', reason: null },
      ],
      fromDate: '2026-01-01',
      toDate: '2026-01-07',
      localToday: '2026-01-07',
      partial: false,
    });

    expect(wb.SheetNames).toEqual([
      'Attendance History',
      'Summary Totals',
      'Day Summary',
      'Status Reference',
    ]);

    const ws1 = wb.Sheets['Attendance History'];
    const s1 = XLSX.utils.sheet_to_json<string[]>(ws1, { header: 1 });
    expect(s1[0].slice(0, 6)).toEqual(['S.No', 'Name', 'Designation', 'Office', '01-Jan-2026', '02-Jan-2026']);
    // E1 on Sat 03-Jan = HOLIDAY
    expect(s1[1][6]).toBe('HOLIDAY');
    // E2 deactivated on 05-Jan shows "-"
    expect(s1[2][8]).toBe('-');
    // Vacant block appears after empty row (no employee code)
    expect(s1[5][0]).toBe('Vacant Posts');
    expect(s1[6][1]).toBe('Vacant');

    const ws2 = wb.Sheets['Summary Totals'];
    // E1 P cell has live COUNTIF formula and cached value 1
    expect(ws2['E2'].f).toContain('COUNTIF');
    expect(ws2['E2'].v).toBe(1);
    // E1 CL = 1 -> Working Days Marked = 2 (col J: E=P, F=CL, G=EL, H=NA, I=HOLIDAY, J=WDM)
    expect(ws2['J2'].v).toBe(2);
    // Totals row (row 5): 3 employees (excluding Vacant)
    expect(ws2['B5'].v).toBe('3 employees');

    const wsDay = wb.Sheets['Day Summary'];
    const sDay = XLSX.utils.sheet_to_json<(string | number)[]>(wsDay, { header: 1 });
    expect(String(sDay[0][0])).toContain('07-Jan-2026');
    // All statuses except HOLIDAY, including 0 counts: P, CL, EL, NA, (blank), TOTAL
    expect(sDay.slice(3, 9)).toEqual([
      ['P', 'Present', 0],
      ['CL', 'Casual Leave', 0],
      ['EL', 'Earned Leave', 0],
      ['NA', 'Not Attended', 0],
      ['(blank)', 'Not Marked', 2],
      ['TOTAL', 'Total (listed employees)', 2],
    ]);
    expect(wsDay['C4'].f).toBe("COUNTIF('Attendance History'!$K$2:$K$4,\"P\")");
    expect(wsDay['C8'].f).toBe("COUNTBLANK('Attendance History'!$K$2:$K$4)");
    expect(wsDay['C9'].f).toBe('SUM(C4:C8)');

    const ws3 = wb.Sheets['Status Reference'];
    const s3 = XLSX.utils.sheet_to_json<string[]>(ws3, { header: 1 });
    expect(s3.some((r) => r[0] === 'V')).toBe(true);
    expect(s3.some((r) => r[0] === 'HOLIDAY')).toBe(true);
    expect(s3.some((r) => r[1] === 'Not Marked')).toBe(true);

    expect(getExportFilename('2026-01-07', false)).toBe('attendance-history-2026-01-07.xlsx');
    expect(getExportFilename('2026-01-07', true)).toBe('attendance-history-2026-01-07-PARTIAL.xlsx');
  });

  it('counts Present, leave codes, Not Marked, and excludes inactive/vacant on Day Summary', () => {
    const wb = buildAttendanceWorkbook({
      offices: [{ id: 1, name: 'Head Office' }],
      statusTypes,
      employees: [
        { employee_code: 'E1', sno: 1, name: 'Alice', designation: 'Clerk', office_id: 1, status: 'Active', is_retired: 0, updated_at: '' },
        { employee_code: 'E2', sno: 2, name: 'Bob', designation: 'Clerk', office_id: 1, status: 'Active', is_retired: 0, updated_at: '' },
        { employee_code: 'E3', sno: 3, name: 'Caro', designation: 'Clerk', office_id: 1, status: 'Active', is_retired: 0, updated_at: '' },
        { employee_code: 'E4', sno: 4, name: 'Dan', designation: 'Clerk', office_id: 1, status: 'Active', is_retired: 0, updated_at: '' },
        { employee_code: 'E5', sno: 5, name: 'Eve', designation: 'Clerk', office_id: 1, status: 'Inactive', is_retired: 0, updated_at: '' },
        { employee_code: 'VAC-1', sno: 6, name: null, designation: 'Clerk', office_id: 1, status: 'Vacant', is_retired: 0, updated_at: '' },
      ],
      listedPeriods: [
        { employee_code: 'E1', start_date: '2026-01-01', deactivated_date: null },
        { employee_code: 'E2', start_date: '2026-01-01', deactivated_date: null },
        { employee_code: 'E3', start_date: '2026-01-01', deactivated_date: null },
        { employee_code: 'E4', start_date: '2026-01-01', deactivated_date: null },
        { employee_code: 'E5', start_date: '2026-01-01', deactivated_date: '2026-01-05' },
      ],
      holidays: [],
      attendance: [
        { employee_code: 'E1', work_date: '2026-01-07', status_code: 'P', source: 'user', set_by: 1, client_edit_at: null, server_updated_at: '', reason: null },
        { employee_code: 'E2', work_date: '2026-01-07', status_code: 'P', source: 'user', set_by: 1, client_edit_at: null, server_updated_at: '', reason: null },
        { employee_code: 'E3', work_date: '2026-01-07', status_code: 'CL', source: 'user', set_by: 1, client_edit_at: null, server_updated_at: '', reason: null },
      ],
      fromDate: '2026-01-07',
      toDate: '2026-01-07',
      localToday: '2026-01-07',
      partial: false,
    });

    const sDay = XLSX.utils.sheet_to_json<(string | number)[]>(wb.Sheets['Day Summary'], { header: 1 });
    expect(sDay.slice(3, 9)).toEqual([
      ['P', 'Present', 2],
      ['CL', 'Casual Leave', 1],
      ['EL', 'Earned Leave', 0],
      ['NA', 'Not Attended', 0],
      ['(blank)', 'Not Marked', 1],
      ['TOTAL', 'Total (listed employees)', 4],
    ]);
  });

  it('shows holiday message instead of HOLIDAY row on Day Summary when date is a holiday', () => {
    const wb = buildAttendanceWorkbook({
      offices: [{ id: 1, name: 'Head Office' }],
      statusTypes,
      employees: [
        { employee_code: 'E1', sno: 1, name: 'Alice', designation: 'Clerk', office_id: 1, status: 'Active', is_retired: 0, updated_at: '' },
        { employee_code: 'E2', sno: 2, name: 'Bob', designation: 'Clerk', office_id: 1, status: 'Active', is_retired: 0, updated_at: '' },
      ],
      listedPeriods: [
        { employee_code: 'E1', start_date: '2026-01-01', deactivated_date: null },
        { employee_code: 'E2', start_date: '2026-01-01', deactivated_date: null },
      ],
      holidays: [],
      attendance: [
        { employee_code: 'E1', work_date: '2026-01-03', status_code: 'P', source: 'user', set_by: 1, client_edit_at: null, server_updated_at: '', reason: null },
      ],
      fromDate: '2026-01-03',
      toDate: '2026-01-03', // Saturday
      localToday: '2026-01-03',
      partial: false,
    });

    const sDay = XLSX.utils.sheet_to_json<(string | number)[]>(wb.Sheets['Day Summary'], { header: 1 });
    expect(sDay[1][0]).toBe('Today is Holiday!');
    expect(sDay.some((r) => r[0] === 'HOLIDAY')).toBe(false);
    expect(sDay.slice(3, 9)).toEqual([
      ['P', 'Present', 1],
      ['CL', 'Casual Leave', 0],
      ['EL', 'Earned Leave', 0],
      ['NA', 'Not Attended', 0],
      ['(blank)', 'Not Marked', 0],
      ['TOTAL', 'Total (listed employees)', 1],
    ]);
  });

  it('adds PARTIAL banner row on Sheet 1 and marks Day Summary for offline export', () => {
    const wb = buildAttendanceWorkbook({
      offices: [{ id: 1, name: 'Head Office' }],
      statusTypes,
      employees: [
        { employee_code: 'E1', sno: 1, name: 'Alice', designation: 'Clerk', office_id: 1, status: 'Active', is_retired: 0, updated_at: '' },
      ],
      listedPeriods: [{ employee_code: 'E1', start_date: '2026-01-01', deactivated_date: null }],
      holidays: [],
      attendance: [
        { employee_code: 'E1', work_date: '2026-01-01', status_code: 'P', source: 'user', set_by: 1, client_edit_at: null, server_updated_at: '', reason: null },
      ],
      fromDate: '2026-01-01',
      toDate: '2026-01-01',
      localToday: '2026-01-01',
      partial: true,
    });
    const s1 = XLSX.utils.sheet_to_json<string[]>(wb.Sheets['Attendance History'], { header: 1 });
    expect(String(s1[0][0])).toContain('PARTIAL EXPORT');
    const sDay = XLSX.utils.sheet_to_json<string[]>(wb.Sheets['Day Summary'], { header: 1 });
    expect(String(sDay[0][0])).toContain('PARTIAL');
  });

  it('supports office/designation/inactive filters, hideZeroDaySummary, and standalone Day Summary without cross-sheet formulas', () => {
    const wb = buildAttendanceWorkbook({
      offices: [
        { id: 1, name: 'Head Office' },
        { id: 2, name: 'Branch' },
      ],
      statusTypes,
      employees: [
        { employee_code: 'E1', sno: 1, name: 'Alice', designation: 'Clerk', office_id: 1, status: 'Active', is_retired: 0, updated_at: '' },
        { employee_code: 'E2', sno: 2, name: 'Bob', designation: 'Officer', office_id: 1, status: 'Active', is_retired: 0, updated_at: '' },
        { employee_code: 'E3', sno: 3, name: 'Caro', designation: 'Clerk', office_id: 2, status: 'Active', is_retired: 0, updated_at: '' },
        { employee_code: 'E4', sno: 4, name: 'Dan', designation: 'Clerk', office_id: 1, status: 'Inactive', is_retired: 0, updated_at: '' },
      ],
      listedPeriods: [
        { employee_code: 'E1', start_date: '2026-01-01', deactivated_date: null },
        { employee_code: 'E2', start_date: '2026-01-01', deactivated_date: null },
        { employee_code: 'E3', start_date: '2026-01-01', deactivated_date: null },
        { employee_code: 'E4', start_date: '2026-01-01', deactivated_date: '2026-01-05' },
      ],
      holidays: [],
      attendance: [
        { employee_code: 'E1', work_date: '2026-01-07', status_code: 'P', source: 'user', set_by: 1, client_edit_at: null, server_updated_at: '', reason: null },
        { employee_code: 'E2', work_date: '2026-01-07', status_code: 'CL', source: 'user', set_by: 1, client_edit_at: null, server_updated_at: '', reason: null },
        { employee_code: 'E3', work_date: '2026-01-07', status_code: 'EL', source: 'user', set_by: 1, client_edit_at: null, server_updated_at: '', reason: null },
      ],
      fromDate: '2026-01-07',
      toDate: '2026-01-07',
      localToday: '2026-01-07',
      officeId: 1,
      designation: 'Clerk',
      includeInactive: false,
      hideZeroDaySummary: true,
      sheets: { history: false, summary: false, daySummary: true, reference: false },
    });

    expect(wb.SheetNames).toEqual(['Day Summary']);
    const wsDay = wb.Sheets['Day Summary'];
    const sDay = XLSX.utils.sheet_to_json<(string | number)[]>(wsDay, { header: 1 });
    expect(String(sDay[0][0])).toContain('Head Office');
    expect(String(sDay[0][0])).toContain('Clerk');
    // Only P=1 and TOTAL=1 (0-count statuses and 0 Not Marked hidden)
    expect(sDay.slice(3, 5)).toEqual([
      ['P', 'Present', 1],
      ['TOTAL', 'Total (listed employees)', 1],
    ]);
    // No cross-sheet COUNTIF formula (prevents #REF! without Attendance History)
    expect(wsDay['C4'].f).toBeUndefined();
    expect(wsDay['C4'].v).toBe(1);
    expect(wsDay['C5'].f).toBe('SUM(C4:C4)');
    expect(wsDay['C5'].v).toBe(1);

    expect(getExportFilename('2026-01-07', false, { mode: 'day-summary', toDate: '2026-01-07' })).toBe('day-summary-2026-01-07.xlsx');
    expect(getExportFilename('2026-01-07', true, { mode: 'day-summary', toDate: '2026-01-07' })).toBe('day-summary-2026-01-07-PARTIAL.xlsx');
    expect(getExportFilename('2026-01-07', false, { mode: 'month', toDate: '2026-01-07' })).toBe('attendance-2026-01.xlsx');
    expect(getExportFilename('2026-01-07', false, { mode: 'day', toDate: '2026-01-07' })).toBe('attendance-2026-01-07.xlsx');
    expect(getExportFilename('2026-01-07', false, { mode: 'custom', fromDate: '2026-01-01', toDate: '2026-01-05' })).toBe('attendance-2026-01-01-to-2026-01-05.xlsx');
  });
});
