import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as XLSX from 'xlsx';
import {
  validateEmployeeUploadRows,
  validateUploadHeaders,
} from '../shared/validation';
import type { EmployeeUploadRow } from '../shared/types';
import { executeD1Sql, parseCliArgs, queryD1Json, sqlQuote } from './d1-cli';

/**
 * FR-013: Load initial office list and employee Excel file from /seed/.
 * Usage:
 *   npm run seed -- --offices seed/offices.json --employees seed/employees.xlsx [--remote]
 */
function main() {
  const { flags } = parseCliArgs(process.argv.slice(2));
  const remote = Boolean(flags.remote);
  const officesPath = typeof flags.offices === 'string'
    ? resolve(flags.offices)
    : resolve('seed/offices.json');
  const employeesPath = typeof flags.employees === 'string'
    ? resolve(flags.employees)
    : resolve('seed/employees.xlsx');

  if (!existsSync(officesPath)) {
    console.error(`Error: Office list file not found: ${officesPath}`);
    console.error('Pass --offices <path> or place offices.json in /seed/.');
    process.exit(1);
  }

  const rawOffices = JSON.parse(readFileSync(officesPath, 'utf8')) as unknown;
  if (!Array.isArray(rawOffices) || rawOffices.length === 0) {
    console.error('Error: Office list must be a non-empty JSON array of office names.');
    process.exit(1);
  }
  const officeNames = [...new Set(rawOffices.map((o) => String(o).trim()).filter(Boolean))];
  if (officeNames.length === 0) {
    console.error('Error: No valid office names found.');
    process.exit(1);
  }

  const now = new Date().toISOString();
  const officeSql = officeNames
    .map((name) => `INSERT OR IGNORE INTO offices (name, created_at) VALUES (${sqlQuote(name)}, ${sqlQuote(now)});`)
    .join('\n');
  executeD1Sql(officeSql, { remote });
  console.log(`Loaded ${officeNames.length} offices (duplicates ignored).`);

  if (!existsSync(employeesPath)) {
    console.log(`No employee file at ${employeesPath}; skipping employee seed.`);
    return;
  }

  const settingsRows = queryD1Json<{ key: string; value: string }>(
    `SELECT key, value FROM settings WHERE key = 'go_live_date';`,
    { remote },
  );
  const goLiveDate = settingsRows[0]?.value ?? '2026-01-01';

  const dbOffices = queryD1Json<{ id: number; name: string }>(
    'SELECT id, name FROM offices;',
    { remote },
  );
  const officeNameToId = new Map<string, number>();
  for (const o of dbOffices) {
    officeNameToId.set(o.name.trim().toLowerCase(), o.id);
  }

  const buf = readFileSync(employeesPath);
  const wb = XLSX.read(buf, { type: 'buffer' });
  const sheetName = wb.SheetNames[0];
  const sheet = wb.Sheets[sheetName];
  const aoa = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
  if (aoa.length < 2) {
    console.error('Error: Employee Excel file must contain a header row and at least one data row.');
    process.exit(1);
  }

  const headers = (aoa[0] as unknown[]).map((h) => String(h ?? '').trim());
  const headerErrors = validateUploadHeaders(headers);
  if (headerErrors.length > 0) {
    console.error('Validation failed:');
    for (const e of headerErrors) console.error(`  - ${e.message}`);
    process.exit(1);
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
    const nonEmpty = line.some((c) => String(c ?? '').trim() !== '');
    if (!nonEmpty) continue;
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

  const { valid, errors } = validateEmployeeUploadRows(rows, officeNameToId);
  if (errors.length > 0) {
    console.error(`Validation failed (${errors.length} error(s)). Nothing imported:`);
    for (const e of errors) console.error(`  - ${e.message}`);
    process.exit(1);
  }

  const statements: string[] = [];
  for (const r of valid) {
    const status = r.status ?? 'Active';
    statements.push(
      `INSERT INTO employees (employee_code, sno, name, designation, office_id, status, is_retired, updated_at) ` +
        `VALUES (${sqlQuote(r.employeeCode)}, ${sqlQuote(r.sno)}, ${sqlQuote(r.name)}, ${sqlQuote(r.designation)}, ${sqlQuote(r.officeId)}, ${sqlQuote(status)}, 0, ${sqlQuote(now)}) ` +
        `ON CONFLICT(employee_code) DO UPDATE SET sno=excluded.sno, name=excluded.name, designation=excluded.designation, office_id=excluded.office_id, status=excluded.status, updated_at=excluded.updated_at;`,
    );
    if (status !== 'Vacant') {
      statements.push(
        `INSERT INTO employee_listed_periods (employee_code, start_date, deactivated_date) ` +
          `SELECT ${sqlQuote(r.employeeCode)}, ${sqlQuote(goLiveDate)}, ${status === 'Inactive' ? sqlQuote(goLiveDate) : 'NULL'} ` +
          `WHERE NOT EXISTS (SELECT 1 FROM employee_listed_periods WHERE employee_code = ${sqlQuote(r.employeeCode)});`,
      );
    }
  }

  executeD1Sql(statements.join('\n'), { remote });
  console.log(`Seeded ${valid.length} employees with start date ${goLiveDate}.`);
}

main();
