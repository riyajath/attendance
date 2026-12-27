import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { getLocalToday, startOfMonth } from '../../shared/date';
import type { ReportResponse } from '../../shared/types';
import { apiFetch } from '../lib/api';
import { useAuth } from '../lib/auth-context';
import { db, getMeta } from '../lib/db';
import { computeLocalReport } from '../lib/reports-local';

type PeriodMode = 'month' | 'all' | 'custom';

export function ReportsPage() {
  const { settings, isOnline } = useAuth();
  const timezone = settings?.timezone ?? 'Asia/Kolkata';
  const goLiveDate = settings?.go_live_date ?? '2026-01-01';
  const today = useMemo(() => getLocalToday(timezone), [timezone]);

  const [periodMode, setPeriodMode] = useState<PeriodMode>('month');
  const [customFrom, setCustomFrom] = useState(startOfMonth(today));
  const [customTo, setCustomTo] = useState(today);
  const [designation, setDesignation] = useState('');
  const [includeInactive, setIncludeInactive] = useState(false);

  const [report, setReport] = useState<ReportResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const employees = useLiveQuery(() => db.employees.toArray(), [], []);
  const designations = useMemo(() => {
    const set = new Set<string>();
    for (const e of employees) {
      if (e.status !== 'Vacant' && e.designation) set.add(e.designation);
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [employees]);

  const activeRange = useMemo(() => {
    if (periodMode === 'month') {
      const mStart = startOfMonth(today);
      return { from: mStart < goLiveDate ? goLiveDate : mStart, to: today };
    }
    if (periodMode === 'all') {
      return { from: goLiveDate, to: today };
    }
    return { from: customFrom, to: customTo };
  }, [periodMode, today, goLiveDate, customFrom, customTo]);

  const runReport = useCallback(async () => {
    setError(null);
    const { from, to } = activeRange;
    if (!from || !to) {
      setError('Please select valid start and end dates.');
      return;
    }
    if (to < from) {
      setError('End date cannot be before start date.');
      setReport(null);
      return;
    }

    setLoading(true);
    try {
      if (isOnline) {
        const params = new URLSearchParams({
          from,
          to,
          includeInactive: String(includeInactive),
        });
        if (designation) params.set('designation', designation);
        const res = await apiFetch<ReportResponse>(`/api/reports?${params.toString()}`);
        setReport(res);
      } else {
        const cacheFrom = await getMeta<string | null>('cacheFrom', null);
        const cacheTo = await getMeta<string | null>('cacheTo', null);
        if (!cacheFrom || !cacheTo || from < cacheFrom || to > cacheTo) {
          setReport(null);
          setError('Connection needed for this report period.');
          return;
        }
        const local = await computeLocalReport({ from, to, designation, includeInactive });
        setReport(local);
      }
    } catch (err: unknown) {
      setReport(null);
      setError(err instanceof Error ? err.message : 'Unable to load report.');
    } finally {
      setLoading(false);
    }
  }, [activeRange, designation, includeInactive, isOnline]);

  useEffect(() => {
    void runReport();
  }, [runReport]);

  return (
    <div>
      <div className="page-header">
        <h1 className="page-title">Reports</h1>
      </div>

      <div className="card">
        <div className="controls-row">
          <div className="field">
            <label htmlFor="rep-period">Period</label>
            <select
              id="rep-period"
              className="select"
              value={periodMode}
              onChange={(e) => setPeriodMode(e.target.value as PeriodMode)}
            >
              <option value="month">Current Month</option>
              <option value="all">All Time (from {goLiveDate})</option>
              <option value="custom">Custom Date Range</option>
            </select>
          </div>

          {periodMode === 'custom' && (
            <>
              <div className="field">
                <label htmlFor="rep-from">From</label>
                <input
                  id="rep-from"
                  type="date"
                  className="input"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="rep-to">To</label>
                <input
                  id="rep-to"
                  type="date"
                  className="input"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                />
              </div>
            </>
          )}

          <div className="field">
            <label htmlFor="rep-desig">Designation</label>
            <select
              id="rep-desig"
              className="select"
              value={designation}
              onChange={(e) => setDesignation(e.target.value)}
            >
              <option value="">All designations</option>
              {designations.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          <label className="checkbox-row" style={{ flex: '0 0 auto' }}>
            <input
              type="checkbox"
              checked={includeInactive}
              onChange={(e) => setIncludeInactive(e.target.checked)}
            />
            <span>Include Inactive</span>
          </label>
        </div>
        <p className="muted" style={{ marginBottom: 0 }}>
          Showing {activeRange.from} to {activeRange.to} (whole-number counts only).
        </p>
      </div>

      {error && (
        <div className="banner banner-warn" role="alert">
          {error}
        </div>
      )}

      {loading && <div className="card">Loading report…</div>}

      {!loading && !error && report && !report.hasRecords && (
        <div className="card empty-state">No records</div>
      )}

      {!loading && !error && report && report.hasRecords && (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>S.No</th>
                <th>Code</th>
                <th>Name</th>
                <th>Designation</th>
                {report.statusCodes.map((code) => (
                  <th key={code} className="num">
                    {code}
                  </th>
                ))}
                <th className="num">Working Days Marked</th>
              </tr>
            </thead>
            <tbody>
              {report.rows.map((r) => (
                <tr key={r.employee_code}>
                  <td>{r.sno}</td>
                  <td>{r.employee_code}</td>
                  <td>{r.name ?? '—'}</td>
                  <td>{r.designation}</td>
                  {report.statusCodes.map((code) => (
                    <td key={code} className="num">
                      {r.counts[code] ?? 0}
                    </td>
                  ))}
                  <td className="num">
                    <strong>{r.working_days_marked}</strong>
                  </td>
                </tr>
              ))}
              <tr>
                <td colSpan={4}>
                  <strong>Total ({report.totals.employee_count} employees)</strong>
                </td>
                {report.statusCodes.map((code) => (
                  <td key={code} className="num">
                    <strong>{report.totals[code] ?? 0}</strong>
                  </td>
                ))}
                <td className="num">
                  <strong>{report.totals.working_days_marked}</strong>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
