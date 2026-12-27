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

describe('3-sheet Excel export (FR-008)', () => {
  it('builds Attendance History, Summary Totals with COUNTIF, and Status Reference matching hand counts', () => {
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

    expect(wb.SheetNames).toEqual(['Attendance History', 'Summary Totals', 'Status Reference']);

    const ws1 = wb.Sheets['Attendance History'];
    const s1 = XLSX.utils.sheet_to_json<string[]>(ws1, { header: 1 });
    expect(s1[0].slice(0, 7)).toEqual(['S.No', 'Employee Code', 'Name', 'Designation', 'Office', '01-Jan-2026', '02-Jan-2026']);
    // E1 on Sat 03-Jan = HOLIDAY
    expect(s1[1][7]).toBe('HOLIDAY');
    // E2 deactivated on 05-Jan shows "-"
    expect(s1[2][9]).toBe('-');
    // Vacant block appears after empty row
    expect(s1[5][0]).toBe('Vacant Posts');
    expect(s1[6][1]).toBe('VAC-1');

    const ws2 = wb.Sheets['Summary Totals'];
    // E1 P cell has live COUNTIF formula and cached value 1
    expect(ws2['F2'].f).toContain('COUNTIF');
    expect(ws2['F2'].v).toBe(1);
    // E1 CL = 1 -> Working Days Marked = 2 (col K: F=P, G=CL, H=EL, I=NA, J=HOLIDAY, K=WDM)
    expect(ws2['K2'].v).toBe(2);
    // Totals row (row 5): 3 employees (excluding Vacant)
    expect(ws2['B5'].v).toBe(3);

    const ws3 = wb.Sheets['Status Reference'];
    const s3 = XLSX.utils.sheet_to_json<string[]>(ws3, { header: 1 });
    expect(s3.some((r) => r[0] === 'V')).toBe(true);
    expect(s3.some((r) => r[0] === 'HOLIDAY')).toBe(true);
    expect(s3.some((r) => r[1] === 'Not Marked')).toBe(true);

    expect(getExportFilename('2026-01-07', false)).toBe('attendance-history-2026-01-07.xlsx');
    expect(getExportFilename('2026-01-07', true)).toBe('attendance-history-2026-01-07-PARTIAL.xlsx');
  });

  it('adds PARTIAL banner row on Sheet 1 for offline export', () => {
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
  });
});
