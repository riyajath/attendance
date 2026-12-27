import {
  EXCEL_REQUIRED_COLUMNS,
  MAX_UPLOAD_ROWS,
  MIN_PASSWORD_LENGTH,
} from './constants';
import { isValidDateStr } from './date';
import type { EmployeeStatus, EmployeeUploadRow, UploadRowError } from './types';

export const USERNAME_RE = /^[a-zA-Z0-9._-]{3,40}$/;

export function normalizeUsername(username: string): string {
  return username.trim().toLowerCase();
}

export function validateUsername(username: string): string | null {
  const trimmed = username.trim();
  if (!USERNAME_RE.test(trimmed)) {
    return 'Username must be 3–40 characters (letters, numbers, dot, underscore, or hyphen).';
  }
  return null;
}

export function validatePassword(password: string): string | null {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  return null;
}

export function normalizeStatus(raw: string): EmployeeStatus | null {
  const s = raw.trim().toLowerCase();
  if (s === 'active') return 'Active';
  if (s === 'inactive') return 'Inactive';
  if (s === 'vacant') return 'Vacant';
  return null;
}

export function validateUploadHeaders(headers: string[]): UploadRowError[] {
  const normalized = new Set(headers.map((h) => h.trim().toLowerCase()));
  const errors: UploadRowError[] = [];
  for (const col of EXCEL_REQUIRED_COLUMNS) {
    if (!normalized.has(col.toLowerCase())) {
      errors.push({
        row: 1,
        field: col,
        message: `Missing required column "${col}".`,
      });
    }
  }
  return errors;
}

export interface ValidatedUploadRow {
  sno: number;
  employeeCode: string;
  name: string | null;
  designation: string;
  officeId: number;
  officeName: string;
  status: EmployeeStatus | null; // null = blank in file (keep existing / Active for new)
}

export function validateEmployeeUploadRows(
  rows: EmployeeUploadRow[],
  officeNameToId: Map<string, number>,
): { valid: ValidatedUploadRow[]; errors: UploadRowError[] } {
  const errors: UploadRowError[] = [];
  const valid: ValidatedUploadRow[] = [];

  if (rows.length === 0) {
    errors.push({ row: 0, message: 'The uploaded file contains no employee rows.' });
    return { valid, errors };
  }
  if (rows.length > MAX_UPLOAD_ROWS) {
    errors.push({
      row: 0,
      message: `Too many rows (${rows.length}). Maximum allowed is ${MAX_UPLOAD_ROWS}.`,
    });
    return { valid, errors };
  }

  const seenCodes = new Map<string, number>();

  for (const r of rows) {
    const rowNum = r.rowNumber;
    const code = String(r.employeeCode ?? '').trim();
    const snoRaw = String(r.sno ?? '').trim();
    const snoNum = Number(snoRaw);
    const designation = String(r.designation ?? '').trim();
    const officeRaw = String(r.office ?? '').trim();
    const statusRaw = String(r.status ?? '').trim();
    const nameRaw = String(r.name ?? '').trim();

    if (!snoRaw || !Number.isInteger(snoNum) || snoNum < 1) {
      errors.push({ row: rowNum, field: 'S.No', message: `Row ${rowNum}: S.No must be a positive whole number.` });
    }

    if (!code) {
      errors.push({ row: rowNum, field: 'Employee Code', message: `Row ${rowNum}: Employee Code is required.` });
    } else {
      const codeKey = code.toLowerCase();
      if (seenCodes.has(codeKey)) {
        errors.push({
          row: rowNum,
          field: 'Employee Code',
          message: `Row ${rowNum}: Duplicate Employee Code "${code}" (also in row ${seenCodes.get(codeKey)}).`,
        });
      } else {
        seenCodes.set(codeKey, rowNum);
      }
    }

    let status: EmployeeStatus | null = null;
    if (statusRaw !== '') {
      status = normalizeStatus(statusRaw);
      if (!status) {
        errors.push({
          row: rowNum,
          field: 'Status',
          message: `Row ${rowNum}: Unknown Status "${statusRaw}". Use Active, Inactive, or Vacant.`,
        });
      }
    }

    // Name is required unless the row is Vacant
    if (!nameRaw && status !== 'Vacant') {
      errors.push({ row: rowNum, field: 'Name', message: `Row ${rowNum}: Name is required for non-vacant employees.` });
    }

    if (!designation) {
      errors.push({ row: rowNum, field: 'Designation', message: `Row ${rowNum}: Designation is required.` });
    }

    const officeId = officeNameToId.get(officeRaw.toLowerCase());
    if (!officeRaw || officeId === undefined) {
      errors.push({
        row: rowNum,
        field: 'Office',
        message: `Row ${rowNum}: Unknown Office "${officeRaw}".`,
      });
    }

    if (
      snoRaw &&
      Number.isInteger(snoNum) &&
      snoNum >= 1 &&
      code &&
      designation &&
      officeId !== undefined &&
      (statusRaw === '' || status !== null) &&
      (nameRaw !== '' || status === 'Vacant')
    ) {
      valid.push({
        sno: snoNum,
        employeeCode: code,
        name: nameRaw || null,
        designation,
        officeId,
        officeName: officeRaw,
        status,
      });
    }
  }

  return { valid, errors };
}

export function assertValidDate(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return isValidDateStr(trimmed) ? trimmed : null;
}
