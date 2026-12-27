import * as XLSX from 'xlsx';
import { validateUploadHeaders } from '../../shared/validation';
import type { EmployeeUploadRow, UploadRowError } from '../../shared/types';

export interface ParsedEmployeeExcel {
  rows: EmployeeUploadRow[];
  headerErrors: UploadRowError[];
}

/**
 * Parses an employee Excel workbook on the device using SheetJS CE 0.20.x (FR-007).
 */
export async function parseEmployeeExcelFile(file: File): Promise<ParsedEmployeeExcel> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) {
    return {
      rows: [],
      headerErrors: [{ row: 0, message: 'The uploaded workbook has no sheets.' }],
    };
  }
  const sheet = wb.Sheets[sheetName];
  const aoa = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
  if (aoa.length === 0) {
    return {
      rows: [],
      headerErrors: [{ row: 0, message: 'The uploaded sheet is empty.' }],
    };
  }

  const headers = (aoa[0] as unknown[]).map((h) => String(h ?? '').trim());
  const headerErrors = validateUploadHeaders(headers);
  if (headerErrors.length > 0) {
    return { rows: [], headerErrors };
  }

  const colIdx = (name: string) =>
    headers.findIndex((h) => h.toLowerCase() === name.toLowerCase());
  const idxSno = colIdx('S.No');
  const idxCode = colIdx('Employee Code');
  const idxName = colIdx('Name');
  const idxDesig = colIdx('Designation');
  const idxOffice = colIdx('Office');
  const idxStatus = colIdx('Status');

  const rows: EmployeeUploadRow[] = [];
  for (let i = 1; i < aoa.length; i++) {
    const line = aoa[i] as unknown[];
    const hasContent = line.some((c) => String(c ?? '').trim() !== '');
    if (!hasContent) continue;
    rows.push({
      rowNumber: i + 1,
      sno: String(line[idxSno] ?? '').trim(),
      employeeCode: String(line[idxCode] ?? '').trim(),
      name: String(line[idxName] ?? '').trim(),
      designation: String(line[idxDesig] ?? '').trim(),
      office: String(line[idxOffice] ?? '').trim(),
      status: idxStatus >= 0 ? String(line[idxStatus] ?? '').trim() : '',
    });
  }

  return { rows, headerErrors: [] };
}
