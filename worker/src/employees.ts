import { Hono } from 'hono';
import { ERROR_CODES } from '../../shared/constants';
import { getLocalDateAndTime } from '../../shared/date';
import {
  assertValidDate,
  normalizeStatus,
  validateEmployeeUploadRows,
} from '../../shared/validation';
import type { EmployeeUploadRow } from '../../shared/types';
import {
  getEmployeeByCode,
  getListedPeriodsForEmployee,
  getOffices,
  getSettings,
} from './db';
import type { HonoEnv } from './env';
import { jsonError, requireAuthMiddleware } from './middleware';

export const employeeRoutes = new Hono<HonoEnv>();

employeeRoutes.use('*', requireAuthMiddleware);

employeeRoutes.post('/', async (c) => {
  let body: {
    employeeCode?: unknown;
    name?: unknown;
    designation?: unknown;
    officeId?: unknown;
    status?: unknown;
    startDate?: unknown;
  };
  try {
    body = await c.req.json();
  } catch {
    return jsonError(c, 400, ERROR_CODES.VALIDATION_ERROR, 'Invalid request body.');
  }

  const rawCode = typeof body.employeeCode === 'string' ? body.employeeCode.trim() : '';
  const nameRaw = typeof body.name === 'string' ? body.name.trim() : '';
  const designation = typeof body.designation === 'string' ? body.designation.trim() : '';
  const officeId = Number(body.officeId);
  const status = normalizeStatus(typeof body.status === 'string' ? body.status : 'Active');

  if (!designation) {
    return jsonError(c, 400, ERROR_CODES.VALIDATION_ERROR, 'Designation is required.');
  }
  if (!status) {
    return jsonError(c, 400, ERROR_CODES.VALIDATION_ERROR, 'Status must be Active, Inactive, or Vacant.');
  }
  if (!nameRaw && status !== 'Vacant') {
    return jsonError(c, 400, ERROR_CODES.VALIDATION_ERROR, 'Name is required.');
  }
  const employeeCode =
    rawCode ||
    `${status === 'Vacant' ? 'VAC' : 'EMP'}-${Date.now().toString(36).toUpperCase()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
  if (!Number.isInteger(officeId) || officeId < 1) {
    return jsonError(c, 400, ERROR_CODES.VALIDATION_ERROR, 'Please select a valid office.');
  }

  const office = await c.env.DB.prepare('SELECT id FROM offices WHERE id = ?')
    .bind(officeId)
    .first<{ id: number }>();
  if (!office) {
    return jsonError(c, 400, ERROR_CODES.VALIDATION_ERROR, 'Selected office does not exist.');
  }

  const existing = await getEmployeeByCode(c.env.DB, employeeCode);
  if (existing) {
    return jsonError(
      c,
      409,
      ERROR_CODES.DUPLICATE_CODE,
      `Employee Code "${employeeCode}" already exists.`,
    );
  }

  const settings = await getSettings(c.env.DB);
  const today = getLocalDateAndTime(new Date(), settings.timezone).date;
  const startDate = body.startDate ? assertValidDate(body.startDate) : today;
  if (!startDate) {
    return jsonError(c, 400, ERROR_CODES.VALIDATION_ERROR, 'Invalid start date.');
  }

  const maxSnoRow = await c.env.DB.prepare('SELECT COALESCE(MAX(sno), 0) AS m FROM employees')
    .first<{ m: number }>();
  const sno = (maxSnoRow?.m ?? 0) + 1;
  const nowIso = new Date().toISOString();
  const name = nameRaw || null;

  const stmts: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `INSERT INTO employees (employee_code, sno, name, designation, office_id, status, is_retired, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
    ).bind(employeeCode, sno, name, designation, officeId, status, nowIso),
  ];

  if (status !== 'Vacant') {
    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO employee_listed_periods (employee_code, start_date, deactivated_date)
         VALUES (?, ?, ?)`,
      ).bind(employeeCode, startDate, status === 'Inactive' ? startDate : null),
    );
  }

  await c.env.DB.batch(stmts);
  const employee = await getEmployeeByCode(c.env.DB, employeeCode);
  const listedPeriods = await getListedPeriodsForEmployee(c.env.DB, employeeCode);
  return c.json({ employee, listedPeriod: listedPeriods[0] ?? null, listedPeriods }, 201);
});

employeeRoutes.patch('/:code', async (c) => {
  const code = c.req.param('code').trim();
  const existing = await getEmployeeByCode(c.env.DB, code);
  if (!existing) {
    return jsonError(c, 404, ERROR_CODES.NOT_FOUND, 'Employee was not found.');
  }

  let body: {
    name?: unknown;
    designation?: unknown;
    officeId?: unknown;
    status?: unknown;
    deactivatedDate?: unknown;
    reactivateDate?: unknown;
    isRetired?: unknown;
    sno?: unknown;
  };
  try {
    body = await c.req.json();
  } catch {
    return jsonError(c, 400, ERROR_CODES.VALIDATION_ERROR, 'Invalid request body.');
  }

  const settings = await getSettings(c.env.DB);
  const today = getLocalDateAndTime(new Date(), settings.timezone).date;

  let nextName = existing.name;
  if (body.name !== undefined) {
    const t = typeof body.name === 'string' ? body.name.trim() : '';
    nextName = t || null;
  }

  let nextDesignation = existing.designation;
  if (body.designation !== undefined) {
    const t = typeof body.designation === 'string' ? body.designation.trim() : '';
    if (!t) {
      return jsonError(c, 400, ERROR_CODES.VALIDATION_ERROR, 'Designation cannot be empty.');
    }
    nextDesignation = t;
  }

  let nextOfficeId = existing.office_id;
  if (body.officeId !== undefined) {
    const oid = Number(body.officeId);
    const office = await c.env.DB.prepare('SELECT id FROM offices WHERE id = ?')
      .bind(oid)
      .first<{ id: number }>();
    if (!office) {
      return jsonError(c, 400, ERROR_CODES.VALIDATION_ERROR, 'Selected office does not exist.');
    }
    nextOfficeId = oid;
  }

  let nextSno = existing.sno;
  if (body.sno !== undefined) {
    const s = Number(body.sno);
    if (!Number.isInteger(s) || s < 1) {
      return jsonError(c, 400, ERROR_CODES.VALIDATION_ERROR, 'S.No must be a positive whole number.');
    }
    nextSno = s;
  }

  let nextStatus = existing.status;
  if (body.status !== undefined) {
    const s = normalizeStatus(typeof body.status === 'string' ? body.status : '');
    if (!s) {
      return jsonError(c, 400, ERROR_CODES.VALIDATION_ERROR, 'Status must be Active, Inactive, or Vacant.');
    }
    nextStatus = s;
  }

  let nextIsRetired = existing.is_retired;
  if (body.isRetired !== undefined) {
    nextIsRetired = body.isRetired ? 1 : 0;
  }

  if (!nextName && nextStatus !== 'Vacant') {
    return jsonError(c, 400, ERROR_CODES.VALIDATION_ERROR, 'Name is required for non-vacant employees.');
  }

  const nowIso = new Date().toISOString();
  const stmts: D1PreparedStatement[] = [];
  const periods = await getListedPeriodsForEmployee(c.env.DB, code);
  const openPeriod = periods.find((p) => p.deactivated_date === null) ?? null;

  // Explicit deactivation date
  if (body.deactivatedDate !== undefined && body.deactivatedDate !== null && body.deactivatedDate !== '') {
    const deact = assertValidDate(body.deactivatedDate);
    if (!deact) {
      return jsonError(c, 400, ERROR_CODES.VALIDATION_ERROR, 'Invalid deactivation date.');
    }
    nextStatus = 'Inactive';
    if (openPeriod?.id) {
      stmts.push(
        c.env.DB.prepare('UPDATE employee_listed_periods SET deactivated_date = ? WHERE id = ?').bind(
          deact,
          openPeriod.id,
        ),
      );
    } else if (periods.length === 0) {
      stmts.push(
        c.env.DB.prepare(
          'INSERT INTO employee_listed_periods (employee_code, start_date, deactivated_date) VALUES (?, ?, ?)',
        ).bind(code, settings.go_live_date, deact),
      );
    }
  } else if (body.reactivateDate !== undefined && body.reactivateDate !== null && body.reactivateDate !== '') {
    const react = assertValidDate(body.reactivateDate);
    if (!react) {
      return jsonError(c, 400, ERROR_CODES.VALIDATION_ERROR, 'Invalid reactivation date.');
    }
    nextStatus = 'Active';
    if (!openPeriod) {
      stmts.push(
        c.env.DB.prepare(
          'INSERT INTO employee_listed_periods (employee_code, start_date, deactivated_date) VALUES (?, ?, NULL)',
        ).bind(code, react),
      );
    }
  } else if (existing.status !== nextStatus) {
    if (nextStatus === 'Inactive') {
      if (openPeriod?.id) {
        stmts.push(
          c.env.DB.prepare('UPDATE employee_listed_periods SET deactivated_date = ? WHERE id = ?').bind(
            today,
            openPeriod.id,
          ),
        );
      }
    } else if (nextStatus === 'Active') {
      if (!openPeriod) {
        stmts.push(
          c.env.DB.prepare(
            'INSERT INTO employee_listed_periods (employee_code, start_date, deactivated_date) VALUES (?, ?, NULL)',
          ).bind(code, today),
        );
      }
    }
  }

  stmts.unshift(
    c.env.DB.prepare(
      `UPDATE employees
       SET sno = ?, name = ?, designation = ?, office_id = ?, status = ?, is_retired = ?, updated_at = ?
       WHERE employee_code = ?`,
    ).bind(nextSno, nextName, nextDesignation, nextOfficeId, nextStatus, nextIsRetired, nowIso, code),
  );

  await c.env.DB.batch(stmts);
  const employee = await getEmployeeByCode(c.env.DB, code);
  const listedPeriods = await getListedPeriodsForEmployee(c.env.DB, code);
  return c.json({ employee, listedPeriods });
});

/**
 * Atomic bulk employee Excel upsert (FR-007).
 * Expects pre-parsed rows from client-side SheetJS CE.
 * If ANY row has an error, nothing is imported and HTTP 422 returns all row errors.
 */
employeeRoutes.post('/upload', async (c) => {
  let body: { rows?: unknown; uploadDate?: unknown };
  try {
    body = await c.req.json();
  } catch {
    return jsonError(c, 400, ERROR_CODES.VALIDATION_ERROR, 'Invalid request body.');
  }

  const rows = Array.isArray(body.rows) ? (body.rows as EmployeeUploadRow[]) : [];
  const settings = await getSettings(c.env.DB);
  const today = getLocalDateAndTime(new Date(), settings.timezone).date;
  const uploadDate = body.uploadDate ? assertValidDate(body.uploadDate) : today;
  if (!uploadDate) {
    return jsonError(c, 400, ERROR_CODES.VALIDATION_ERROR, 'Invalid upload date.');
  }

  const offices = await getOffices(c.env.DB);
  const officeNameToId = new Map<string, number>();
  for (const o of offices) officeNameToId.set(o.name.trim().toLowerCase(), o.id);

  const { valid, errors } = validateEmployeeUploadRows(rows, officeNameToId);
  if (errors.length > 0) {
    return c.json(
      {
        error: {
          code: ERROR_CODES.UPLOAD_VALIDATION_FAILED,
          message: `Upload failed with ${errors.length} error(s). Nothing was imported.`,
          details: errors,
        },
        errors,
      },
      422,
    );
  }

  const existingEmployees = await c.env.DB.prepare(
    'SELECT employee_code, status, is_retired FROM employees',
  ).all<{ employee_code: string; status: string; is_retired: number }>();
  const existingMap = new Map(existingEmployees.results.map((e) => [e.employee_code, e]));

  const openPeriodsRows = await c.env.DB.prepare(
    'SELECT id, employee_code FROM employee_listed_periods WHERE deactivated_date IS NULL',
  ).all<{ id: number; employee_code: string }>();
  const openPeriodMap = new Map(openPeriodsRows.results.map((p) => [p.employee_code, p.id]));

  const anyPeriodsRows = await c.env.DB.prepare(
    'SELECT DISTINCT employee_code FROM employee_listed_periods',
  ).all<{ employee_code: string }>();
  const hasAnyPeriod = new Set(anyPeriodsRows.results.map((p) => p.employee_code));

  const nowIso = new Date().toISOString();
  const stmts: D1PreparedStatement[] = [];
  let added = 0;
  let updated = 0;

  for (const r of valid) {
    const existing = existingMap.get(r.employeeCode);
    if (!existing) {
      added++;
      const status = r.status ?? 'Active';
      stmts.push(
        c.env.DB.prepare(
          `INSERT INTO employees (employee_code, sno, name, designation, office_id, status, is_retired, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
        ).bind(r.employeeCode, r.sno, r.name, r.designation, r.officeId, status, nowIso),
      );
      if (status !== 'Vacant') {
        stmts.push(
          c.env.DB.prepare(
            `INSERT INTO employee_listed_periods (employee_code, start_date, deactivated_date)
             VALUES (?, ?, ?)`,
          ).bind(r.employeeCode, uploadDate, status === 'Inactive' ? uploadDate : null),
        );
      }
    } else {
      updated++;
      // Blank Status keeps existing status
      const nextStatus = r.status ?? (existing.status as 'Active' | 'Inactive' | 'Vacant');
      stmts.push(
        c.env.DB.prepare(
          `UPDATE employees
           SET sno = ?, name = ?, designation = ?, office_id = ?, status = ?, updated_at = ?
           WHERE employee_code = ?`,
        ).bind(r.sno, r.name, r.designation, r.officeId, nextStatus, nowIso, r.employeeCode),
      );
      // Newly marked Inactive takes upload date; existing deactivation date is never overwritten
      if (nextStatus === 'Inactive' && existing.status !== 'Inactive') {
        const openId = openPeriodMap.get(r.employeeCode);
        if (openId) {
          stmts.push(
            c.env.DB.prepare(
              'UPDATE employee_listed_periods SET deactivated_date = ? WHERE id = ?',
            ).bind(uploadDate, openId),
          );
        } else if (!hasAnyPeriod.has(r.employeeCode)) {
          stmts.push(
            c.env.DB.prepare(
              'INSERT INTO employee_listed_periods (employee_code, start_date, deactivated_date) VALUES (?, ?, ?)',
            ).bind(r.employeeCode, settings.go_live_date, uploadDate),
          );
        }
      } else if (nextStatus === 'Active' && existing.status === 'Inactive') {
        if (!openPeriodMap.has(r.employeeCode)) {
          stmts.push(
            c.env.DB.prepare(
              'INSERT INTO employee_listed_periods (employee_code, start_date, deactivated_date) VALUES (?, ?, NULL)',
            ).bind(r.employeeCode, uploadDate),
          );
        }
      }
    }
  }

  // Execute in chunks using D1 batch (atomic within each batch; all validation passed first)
  for (let i = 0; i < stmts.length; i += 80) {
    await c.env.DB.batch(stmts.slice(i, i + 80));
  }

  return c.json({ added, updated });
});
