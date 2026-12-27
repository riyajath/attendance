import * as XLSX from 'xlsx';
import { formatDateDisplay, isWeekend, listDatesInRange } from './date';
import { isDateListedInPeriods, isDeclaredHoliday } from './eligibility';
import type {
  AttendanceEntry,
  Employee,
  EmployeeListedPeriod,
  Holiday,
  Office,
  StatusType,
} from './types';

export interface ExportWorkbookInput {
  offices: Office[];
  statusTypes: StatusType[];
  employees: Employee[];
  listedPeriods: EmployeeListedPeriod[];
  holidays: Holiday[];
  attendance: AttendanceEntry[];
  fromDate: string;
  toDate: string;
  localToday: string;
  partial?: boolean;
}

export function getExportFilename(localToday: string, partial = false): string {
  return partial
    ? `attendance-history-${localToday}-PARTIAL.xlsx`
    : `attendance-history-${localToday}.xlsx`;
}

function colIndexToLetter(index: number): string {
  let n = index;
  let letters = '';
  while (n >= 0) {
    letters = String.fromCharCode((n % 26) + 65) + letters;
    n = Math.floor(n / 26) - 1;
  }
  return letters;
}

/**
 * Builds the 3-sheet continuous attendance history workbook per FR-008 / ADR-004:
 * - Sheet 1: `Attendance History`
 * - Sheet 2: `Summary Totals` (using live Excel COUNTIF formulas)
 * - Sheet 3: `Status Reference`
 */
export function buildAttendanceWorkbook(input: ExportWorkbookInput): XLSX.WorkBook {
  const {
    offices,
    statusTypes,
    employees,
    listedPeriods,
    holidays,
    attendance,
    fromDate,
    toDate,
    partial = false,
  } = input;

  const officeMap = new Map<number, string>();
  for (const o of offices) officeMap.set(o.id, o.name);

  const periodsByEmp = new Map<string, EmployeeListedPeriod[]>();
  for (const p of listedPeriods) {
    const arr = periodsByEmp.get(p.employee_code) ?? [];
    arr.push(p);
    periodsByEmp.set(p.employee_code, arr);
  }

  const attendanceMap = new Map<string, string>();
  for (const a of attendance) {
    attendanceMap.set(`${a.employee_code}||${a.work_date}`, a.status_code);
  }

  const dates = listDatesInRange(fromDate, toDate);
  const nonVacantEmployees = employees
    .filter((e) => e.status !== 'Vacant')
    .sort((a, b) => a.office_id - b.office_id || a.sno - b.sno || a.employee_code.localeCompare(b.employee_code));
  const vacantPosts = employees
    .filter((e) => e.status === 'Vacant' && e.is_retired === 0)
    .sort((a, b) => a.office_id - b.office_id || a.sno - b.sno || a.employee_code.localeCompare(b.employee_code));

  // Sheet 1: Attendance History
  const s1Rows: (string | number)[][] = [];
  if (partial) {
    s1Rows.push([
      `PARTIAL EXPORT — Generated offline on ${input.localToday}. Dates covered: ${formatDateDisplay(fromDate)} to ${formatDateDisplay(toDate)}. Some recent or older records may be missing.`,
    ]);
  }
  const s1HeaderRowIndex = s1Rows.length; // 0-based
  const s1Header = [
    'S.No',
    'Employee Code',
    'Name',
    'Designation',
    'Office',
    ...dates.map((d) => formatDateDisplay(d)),
  ];
  s1Rows.push(s1Header);

  const empFirstRowExcel = s1HeaderRowIndex + 2; // 1-based Excel row of first employee

  for (const emp of nonVacantEmployees) {
    const periods = periodsByEmp.get(emp.employee_code) ?? [];
    const row: (string | number)[] = [
      emp.sno,
      emp.employee_code,
      emp.name ?? '',
      emp.designation,
      officeMap.get(emp.office_id) ?? '',
    ];
    for (const d of dates) {
      if (!isDateListedInPeriods(periods, d)) {
        row.push('-');
        continue;
      }
      const recorded = attendanceMap.get(`${emp.employee_code}||${d}`);
      if (recorded) {
        row.push(recorded);
      } else if (isWeekend(d) || isDeclaredHoliday(holidays, emp.office_id, d)) {
        row.push('HOLIDAY');
      } else {
        row.push('');
      }
    }
    s1Rows.push(row);
  }

  // Vacant posts block below employees, with no date values
  if (vacantPosts.length > 0) {
    s1Rows.push([]);
    s1Rows.push(['Vacant Posts']);
    for (const post of vacantPosts) {
      s1Rows.push([
        post.sno,
        post.employee_code,
        post.name ?? 'Vacant',
        post.designation,
        officeMap.get(post.office_id) ?? '',
      ]);
    }
  }

  const ws1 = XLSX.utils.aoa_to_sheet(s1Rows);
  ws1['!cols'] = [
    { wch: 7 },
    { wch: 15 },
    { wch: 24 },
    { wch: 20 },
    { wch: 18 },
    ...dates.map(() => ({ wch: 12 })),
  ];

  // Sheet 2: Summary Totals
  const summaryStatuses = [
    ...statusTypes
      .filter((s) => s.code !== 'V' && s.code !== 'HOLIDAY')
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((s) => s.code),
    'HOLIDAY',
  ];

  const firstDateCol = dates.length > 0 ? colIndexToLetter(5) : null;
  const lastDateCol = dates.length > 0 ? colIndexToLetter(5 + dates.length - 1) : null;
  const s2Header = [
    'S.No',
    'Employee Code',
    'Name',
    'Designation',
    'Office',
    ...summaryStatuses,
    'Working Days Marked',
  ];
  const s2Data: (string | number | null)[][] = [s2Header];

  for (let i = 0; i < nonVacantEmployees.length; i++) {
    const emp = nonVacantEmployees[i];
    const row: (string | number | null)[] = [
      emp.sno,
      emp.employee_code,
      emp.name ?? '',
      emp.designation,
      officeMap.get(emp.office_id) ?? '',
      ...summaryStatuses.map(() => 0),
      0,
    ];
    s2Data.push(row);
    void i;
  }

  // Final totals row
  const totalsRowIndex0 = 1 + nonVacantEmployees.length;
  const totalsRow: (string | number)[] = [
    'TOTAL',
    nonVacantEmployees.length,
    `${nonVacantEmployees.length} employees`,
    '',
    '',
    ...summaryStatuses.map(() => 0),
    0,
  ];
  s2Data.push(totalsRow);

  const ws2 = XLSX.utils.aoa_to_sheet(s2Data);

  // Inject live COUNTIF / SUM formulas + cached numeric values
  const holidayIdx = summaryStatuses.indexOf('HOLIDAY');
  const workingDaysColIdx = 5 + summaryStatuses.length;
  const colTotals = new Array<number>(summaryStatuses.length).fill(0);
  let grandWorkingDays = 0;

  for (let i = 0; i < nonVacantEmployees.length; i++) {
    const emp = nonVacantEmployees[i];
    const periods = periodsByEmp.get(emp.employee_code) ?? [];
    const excelRow = i + 2;
    const s1Row = empFirstRowExcel + i;

    const counts = new Map<string, number>();
    let wdm = 0;
    for (const d of dates) {
      if (!isDateListedInPeriods(periods, d)) continue;
      let code = attendanceMap.get(`${emp.employee_code}||${d}`);
      if (!code && (isWeekend(d) || isDeclaredHoliday(holidays, emp.office_id, d))) {
        code = 'HOLIDAY';
      }
      if (!code) continue;
      counts.set(code, (counts.get(code) ?? 0) + 1);
      if (code !== 'HOLIDAY' && code !== 'V') {
        wdm++;
      }
    }

    for (let s = 0; s < summaryStatuses.length; s++) {
      const code = summaryStatuses[s];
      const val = counts.get(code) ?? 0;
      colTotals[s] += val;
      const cellRef = XLSX.utils.encode_cell({ r: i + 1, c: 5 + s });
      if (firstDateCol && lastDateCol) {
        const range = `'Attendance History'!$${firstDateCol}$${s1Row}:$${lastDateCol}$${s1Row}`;
        ws2[cellRef] = { t: 'n', f: `COUNTIF(${range},"${code}")`, v: val };
      } else {
        ws2[cellRef] = { t: 'n', v: val };
      }
    }

    grandWorkingDays += wdm;
    const wdmRef = XLSX.utils.encode_cell({ r: i + 1, c: workingDaysColIdx });
    const firstNonHolidayCol = colIndexToLetter(5);
    const lastNonHolidayCol = colIndexToLetter(5 + holidayIdx - 1);
    if (holidayIdx > 0) {
      ws2[wdmRef] = {
        t: 'n',
        f: `SUM(${firstNonHolidayCol}${excelRow}:${lastNonHolidayCol}${excelRow})`,
        v: wdm,
      };
    } else {
      ws2[wdmRef] = { t: 'n', v: wdm };
    }
  }

  for (let s = 0; s < summaryStatuses.length + 1; s++) {
    const colIdx = 5 + s;
    const colLetter = colIndexToLetter(colIdx);
    const cellRef = XLSX.utils.encode_cell({ r: totalsRowIndex0, c: colIdx });
    const v = s < summaryStatuses.length ? colTotals[s] : grandWorkingDays;
    if (nonVacantEmployees.length > 0) {
      ws2[cellRef] = {
        t: 'n',
        f: `SUM(${colLetter}2:${colLetter}${totalsRowIndex0})`,
        v,
      };
    } else {
      ws2[cellRef] = { t: 'n', v: 0 };
    }
  }

  ws2['!cols'] = [
    { wch: 7 },
    { wch: 15 },
    { wch: 24 },
    { wch: 20 },
    { wch: 18 },
    ...summaryStatuses.map(() => ({ wch: 9 })),
    { wch: 19 },
  ];

  // Sheet 3: Status Reference
  const s3Rows: string[][] = [['Code', 'Full Name', 'Notes']];
  const sortedStatuses = [...statusTypes].sort((a, b) => a.sort_order - b.sort_order);
  for (const s of sortedStatuses) {
    const notes =
      s.code === 'V'
        ? 'Vacant post marker (not selectable for employees)'
        : s.code === 'HOLIDAY'
          ? 'System holiday (Sat/Sun or declared holiday)'
          : s.auto_carry_forward === 1
            ? 'Auto-carries forward on working days until changed'
            : s.is_hidden === 1
              ? 'Hidden from new selection; retained for past entries'
              : 'Selectable';
    s3Rows.push([s.code, s.full_name, notes]);
  }
  s3Rows.push(['(blank)', 'Not Marked', 'No attendance entry recorded (differs from NA)']);
  s3Rows.push(['-', 'Not Listed', 'Employee not yet started or deactivated on this date']);

  const ws3 = XLSX.utils.aoa_to_sheet(s3Rows);
  ws3['!cols'] = [{ wch: 12 }, { wch: 26 }, { wch: 52 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws1, 'Attendance History');
  XLSX.utils.book_append_sheet(wb, ws2, 'Summary Totals');
  XLSX.utils.book_append_sheet(wb, ws3, 'Status Reference');
  return wb;
}
