import { describe, expect, it } from 'vitest';
import {
  validateEmployeeUploadRows,
  validatePassword,
  validateUploadHeaders,
} from '../../shared/validation';

describe('validation', () => {
  it('enforces minimum 8-char password', () => {
    expect(validatePassword('short')).not.toBeNull();
    expect(validatePassword('longenough')).toBeNull();
  });

  it('detects missing required Excel headers', () => {
    const errs = validateUploadHeaders(['S.No', 'Employee Code', 'Name', 'Designation']);
    expect(errs).toHaveLength(1);
    expect(errs[0].field).toBe('Office');
    expect(validateUploadHeaders(['S.No', 'Employee Code', 'Name', 'Designation', 'Office', 'Status'])).toHaveLength(0);
  });

  it('reports duplicate codes, unknown offices, and allows blank Name for Vacant', () => {
    const offices = new Map([['head office', 1]]);
    const { valid, errors } = validateEmployeeUploadRows(
      [
        { rowNumber: 2, sno: '1', employeeCode: 'E1', name: 'Alice', designation: 'Clerk', office: 'Head Office', status: 'Active' },
        { rowNumber: 3, sno: '2', employeeCode: 'VAC-1', name: '', designation: 'Clerk', office: 'Head Office', status: 'Vacant' },
        { rowNumber: 4, sno: '3', employeeCode: 'E1', name: 'Dup', designation: 'Clerk', office: 'Unknown', status: '' },
      ],
      offices,
    );
    expect(valid).toHaveLength(2);
    expect(errors.length).toBeGreaterThanOrEqual(2);
    expect(errors.some((e) => e.message.includes('Duplicate'))).toBe(true);
    expect(errors.some((e) => e.message.includes('Unknown Office'))).toBe(true);
  });
});
