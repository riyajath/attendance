import { useMemo, useRef, useState, type FormEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { getLocalToday } from '../../shared/date';
import type { Employee, EmployeeListedPeriod, EmployeeStatus, UploadRowError } from '../../shared/types';
import { Modal } from '../components/Modal';
import { ApiError, apiFetch } from '../lib/api';
import { useAuth } from '../lib/auth-context';
import { db } from '../lib/db';
import { parseEmployeeExcelFile } from '../lib/excel-upload';
import { downloadBootstrap } from '../lib/sync';

export function EmployeesPage() {
  const { settings, isOnline } = useAuth();
  const timezone = settings?.timezone ?? 'Asia/Kolkata';
  const today = useMemo(() => getLocalToday(timezone), [timezone]);

  const [officeFilter, setOfficeFilter] = useState<number>(0);
  const [notice, setNotice] = useState<{ kind: 'success' | 'warn' | 'danger'; text: string } | null>(null);
  const [uploadErrors, setUploadErrors] = useState<UploadRowError[]>([]);
  const [uploading, setUploading] = useState(false);

  const [showAdd, setShowAdd] = useState(false);
  const [editTarget, setEditTarget] = useState<Employee | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const offices = useLiveQuery(() => db.offices.orderBy('id').toArray(), [], []);
  const employees = useLiveQuery(() => db.employees.toArray(), [], []);
  const listedPeriods = useLiveQuery(() => db.listedPeriods.toArray(), [], []);

  const periodsByEmp = useMemo(() => {
    const map = new Map<string, EmployeeListedPeriod[]>();
    for (const p of listedPeriods) {
      const arr = map.get(p.employee_code) ?? [];
      arr.push(p);
      map.set(p.employee_code, arr);
    }
    return map;
  }, [listedPeriods]);

  const grouped = useMemo(() => {
    const targetOffices = officeFilter
      ? offices.filter((o) => o.id === officeFilter)
      : offices;
    return targetOffices.map((office) => {
      const list = employees
        .filter((e) => e.office_id === office.id)
        .sort((a, b) => a.sno - b.sno || a.employee_code.localeCompare(b.employee_code));
      return { office, list };
    });
  }, [offices, employees, officeFilter]);

  const requireOnline = (): boolean => {
    if (!isOnline) {
      setNotice({ kind: 'warn', text: 'Connection needed to manage employees.' });
      return false;
    }
    return true;
  };

  const handleUploadFile = async (file: File) => {
    setNotice(null);
    setUploadErrors([]);
    if (!requireOnline()) return;

    setUploading(true);
    try {
      const parsed = await parseEmployeeExcelFile(file);
      if (parsed.headerErrors.length > 0) {
        setUploadErrors(parsed.headerErrors);
        setNotice({ kind: 'danger', text: 'Upload failed. Nothing was imported.' });
        return;
      }

      const res = await apiFetch<{ added: number; updated: number }>('/api/employees/upload', {
        method: 'POST',
        body: JSON.stringify({ rows: parsed.rows, uploadDate: today }),
      });
      await downloadBootstrap();
      setNotice({
        kind: 'success',
        text: `Upload complete: ${res.added} added, ${res.updated} updated.`,
      });
    } catch (err: unknown) {
      if (err instanceof ApiError && err.uploadErrors && err.uploadErrors.length > 0) {
        setUploadErrors(err.uploadErrors);
      }
      setNotice({
        kind: 'danger',
        text: err instanceof Error ? err.message : 'Upload failed. Nothing was imported.',
      });
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div>
      <div className="page-header">
        <h1 className="page-title">Employees</h1>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            style={{ display: 'none' }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleUploadFile(file);
            }}
          />
          <button
            type="button"
            className="btn"
            disabled={uploading}
            onClick={() => {
              if (!requireOnline()) return;
              fileInputRef.current?.click();
            }}
          >
            {uploading ? 'Uploading…' : 'Upload Excel'}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              if (!requireOnline()) return;
              setShowAdd(true);
            }}
          >
            Add employee / post
          </button>
        </div>
      </div>

      {!isOnline && (
        <div className="banner banner-warn">
          Viewing cached employee list. Connection needed to add, edit, or upload employees.
        </div>
      )}

      {notice && (
        <div className={`banner banner-${notice.kind}`} role="alert">
          <div style={{ width: '100%' }}>
            <strong>{notice.text}</strong>
            {uploadErrors.length > 0 && (
              <ul className="error-list">
                {uploadErrors.map((er, i) => (
                  <li key={`${er.row}-${i}`}>{er.message}</li>
                ))}
              </ul>
            )}
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              setNotice(null);
              setUploadErrors([]);
            }}
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="card">
        <div className="field" style={{ maxWidth: 320 }}>
          <label htmlFor="emp-office-filter">Filter by office</label>
          <select
            id="emp-office-filter"
            className="select"
            value={officeFilter}
            onChange={(e) => setOfficeFilter(Number(e.target.value))}
          >
            <option value={0}>All offices</option>
            {offices.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {grouped.map(({ office, list }) => (
        <section key={office.id}>
          <h2 className="office-group-title">
            {office.name} ({list.length})
          </h2>
          {list.length === 0 ? (
            <div className="card empty-state">No employees in this office</div>
          ) : (
            <div className="table-wrap" style={{ marginBottom: 14 }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>S.No</th>
                    <th>Code</th>
                    <th>Name</th>
                    <th>Designation</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((emp) => {
                    const periods = periodsByEmp.get(emp.employee_code) ?? [];
                    const lastPeriod = periods[periods.length - 1];
                    return (
                      <tr key={emp.employee_code}>
                        <td>{emp.sno}</td>
                        <td>
                          <strong>{emp.employee_code}</strong>
                        </td>
                        <td>{emp.name ?? (emp.status === 'Vacant' ? 'Vacant post' : '—')}</td>
                        <td>{emp.designation}</td>
                        <td>
                          {emp.is_retired === 1 ? 'Retired Vacant' : emp.status}
                          {lastPeriod?.deactivated_date && (
                            <div className="muted">From {lastPeriod.deactivated_date}</div>
                          )}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => {
                              if (!requireOnline()) return;
                              setEditTarget(emp);
                            }}
                          >
                            Edit
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ))}

      {showAdd && (
        <AddEmployeeModal
          offices={offices}
          defaultDate={today}
          onClose={() => setShowAdd(false)}
          onSaved={async (msg) => {
            await downloadBootstrap();
            setShowAdd(false);
            setNotice({ kind: 'success', text: msg });
          }}
        />
      )}

      {editTarget && (
        <EditEmployeeModal
          employee={editTarget}
          offices={offices}
          defaultDate={today}
          onClose={() => setEditTarget(null)}
          onSaved={async (msg) => {
            await downloadBootstrap();
            setEditTarget(null);
            setNotice({ kind: 'success', text: msg });
          }}
        />
      )}
    </div>
  );
}

function AddEmployeeModal({
  offices,
  defaultDate,
  onClose,
  onSaved,
}: {
  offices: { id: number; name: string }[];
  defaultDate: string;
  onClose: () => void;
  onSaved: (msg: string) => Promise<void>;
}) {
  const [employeeCode, setEmployeeCode] = useState('');
  const [name, setName] = useState('');
  const [designation, setDesignation] = useState('');
  const [officeId, setOfficeId] = useState(offices[0]?.id ?? 0);
  const [status, setStatus] = useState<EmployeeStatus>('Active');
  const [startDate, setStartDate] = useState(defaultDate);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await apiFetch('/api/employees', {
        method: 'POST',
        body: JSON.stringify({
          employeeCode: employeeCode.trim(),
          name: name.trim(),
          designation: designation.trim(),
          officeId,
          status,
          startDate,
        }),
      });
      await onSaved(`Added ${employeeCode.trim()}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to add employee.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title="Add Employee / Vacant Post" onClose={onClose}>
      {error && <div className="banner banner-danger">{error}</div>}
      <form onSubmit={(e) => void handleSubmit(e)}>
        <div className="field" style={{ marginBottom: 10 }}>
          <label htmlFor="add-code">Employee Code</label>
          <input
            id="add-code"
            className="input"
            value={employeeCode}
            onChange={(e) => setEmployeeCode(e.target.value)}
            placeholder="e.g. EMP-101 or VAC-001"
            required
          />
        </div>
        <div className="field" style={{ marginBottom: 10 }}>
          <label htmlFor="add-status">Status</label>
          <select
            id="add-status"
            className="select"
            value={status}
            onChange={(e) => setStatus(e.target.value as EmployeeStatus)}
          >
            <option value="Active">Active</option>
            <option value="Inactive">Inactive</option>
            <option value="Vacant">Vacant</option>
          </select>
        </div>
        <div className="field" style={{ marginBottom: 10 }}>
          <label htmlFor="add-name">Name {status === 'Vacant' ? '(optional)' : ''}</label>
          <input
            id="add-name"
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required={status !== 'Vacant'}
          />
        </div>
        <div className="field" style={{ marginBottom: 10 }}>
          <label htmlFor="add-desig">Designation</label>
          <input
            id="add-desig"
            className="input"
            value={designation}
            onChange={(e) => setDesignation(e.target.value)}
            required
          />
        </div>
        <div className="field" style={{ marginBottom: 10 }}>
          <label htmlFor="add-office">Office</label>
          <select
            id="add-office"
            className="select"
            value={officeId}
            onChange={(e) => setOfficeId(Number(e.target.value))}
          >
            {offices.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </div>
        {status !== 'Vacant' && (
          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="add-start">Start Date</label>
            <input
              id="add-start"
              type="date"
              className="input"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              required
            />
          </div>
        )}
        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function EditEmployeeModal({
  employee,
  offices,
  defaultDate,
  onClose,
  onSaved,
}: {
  employee: Employee;
  offices: { id: number; name: string }[];
  defaultDate: string;
  onClose: () => void;
  onSaved: (msg: string) => Promise<void>;
}) {
  const [name, setName] = useState(employee.name ?? '');
  const [designation, setDesignation] = useState(employee.designation);
  const [officeId, setOfficeId] = useState(employee.office_id);
  const [deactivatedDate, setDeactivatedDate] = useState('');
  const [reactivateDate, setReactivateDate] = useState('');
  const [isRetired, setIsRetired] = useState(employee.is_retired === 1);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        name: name.trim(),
        designation: designation.trim(),
        officeId,
      };
      if (employee.status === 'Vacant') {
        payload.isRetired = isRetired;
      } else if (deactivatedDate) {
        payload.deactivatedDate = deactivatedDate;
      } else if (reactivateDate) {
        payload.reactivateDate = reactivateDate;
      }

      await apiFetch(`/api/employees/${encodeURIComponent(employee.employee_code)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      await onSaved(`Updated ${employee.employee_code}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to update employee.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title={`Edit ${employee.employee_code}`} onClose={onClose}>
      <p className="muted" style={{ marginTop: 0 }}>
        Employee Code cannot be changed. Records are never deleted.
      </p>
      {error && <div className="banner banner-danger">{error}</div>}
      <form onSubmit={(e) => void handleSubmit(e)}>
        <div className="field" style={{ marginBottom: 10 }}>
          <label htmlFor="edit-name">Name</label>
          <input
            id="edit-name"
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required={employee.status !== 'Vacant'}
          />
        </div>
        <div className="field" style={{ marginBottom: 10 }}>
          <label htmlFor="edit-desig">Designation</label>
          <input
            id="edit-desig"
            className="input"
            value={designation}
            onChange={(e) => setDesignation(e.target.value)}
            required
          />
        </div>
        <div className="field" style={{ marginBottom: 10 }}>
          <label htmlFor="edit-office">Office (does not alter past dates)</label>
          <select
            id="edit-office"
            className="select"
            value={officeId}
            onChange={(e) => setOfficeId(Number(e.target.value))}
          >
            {offices.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </div>

        {employee.status === 'Vacant' && (
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={isRetired}
              onChange={(e) => setIsRetired(e.target.checked)}
            />
            <span>Retire vacant post (never listed or counted)</span>
          </label>
        )}

        {employee.status === 'Active' && (
          <div className="field" style={{ marginBottom: 10 }}>
            <label htmlFor="edit-deact">Deactivate starting on date (optional)</label>
            <input
              id="edit-deact"
              type="date"
              className="input"
              value={deactivatedDate}
              onChange={(e) => setDeactivatedDate(e.target.value)}
            />
            <span className="muted">First day employee is no longer listed (e.g. {defaultDate}).</span>
          </div>
        )}

        {employee.status === 'Inactive' && (
          <div className="field" style={{ marginBottom: 10 }}>
            <label htmlFor="edit-react">Reactivate starting on date (optional)</label>
            <input
              id="edit-react"
              type="date"
              className="input"
              value={reactivateDate}
              onChange={(e) => setReactivateDate(e.target.value)}
            />
            <span className="muted">The inactive gap remains excluded.</span>
          </div>
        )}

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
