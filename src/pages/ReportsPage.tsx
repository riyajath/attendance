import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { getLocalToday, isValidDateStr, isWeekend, startOfMonth } from '../../shared/date';
import { isDeclaredHoliday } from '../../shared/eligibility';
import type { ReportResponse } from '../../shared/types';
import { apiFetch } from '../lib/api';
import { useAuth } from '../lib/auth-context';
import { db, getMeta } from '../lib/db';
import { computeLocalReport } from '../lib/reports-local';

type PeriodMode = 'month' | 'all' | 'custom';
type ReportView = 'employee' | 'day';

export function ReportsPage() {
  const { settings, isOnline } = useAuth();
  const timezone = settings?.timezone ?? 'Asia/Kolkata';
  const goLiveDate = settings?.go_live_date ?? '2026-01-01';
  const today = useMemo(() => getLocalToday(timezone), [timezone]);

  const [reportView, setReportView] = useState<ReportView>('employee');
  const [summaryDate, setSummaryDate] = useState(today);
  const [periodMode, setPeriodMode] = useState<PeriodMode>('month');
  const [customFrom, setCustomFrom] = useState(startOfMonth(today));
  const [customTo, setCustomTo] = useState(today);
  const [designation, setDesignation] = useState('');
  const [includeInactive, setIncludeInactive] = useState(false);

  const [report, setReport] = useState<ReportResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const employees = useLiveQuery(() => db.employees.toArray(), [], []);
  const offices = useLiveQuery(() => db.offices.orderBy('id').toArray(), [], []);
  const holidays = useLiveQuery(() => db.holidays.toArray(), [], []);
  const statusTypes = useLiveQuery(() => db.statusTypes.toArray(), [], []);
  const statusNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of statusTypes) map.set(s.code, s.full_name);
    return map;
  }, [statusTypes]);
  const dayHolidayMessage = useMemo(() => {
    if (reportView !== 'day' || !isValidDateStr(summaryDate)) return null;
    if (isWeekend(summaryDate)) return 'Today is Holiday!';
    const holidayOffices = offices.filter((o) => isDeclaredHoliday(holidays, o.id, summaryDate));
    if (offices.length > 0 && holidayOffices.length === offices.length) {
      return 'Today is Holiday!';
    }
    if (holidayOffices.length > 0) {
      return `Today is Holiday! (${holidayOffices.map((o) => o.name).join(', ')})`;
    }
    if (holidays.some((h) => h.holiday_date === summaryDate && h.is_cancelled === 0)) {
      return 'Today is Holiday!';
    }
    return null;
  }, [reportView, summaryDate, offices, holidays]);
  const dayStatusCodes = useMemo(
    () => (report ? report.statusCodes.filter((code) => code !== 'HOLIDAY') : []),
    [report],
  );
  const designations = useMemo(() => {
    const set = new Set<string>();
    for (const e of employees) {
      if (e.status !== 'Vacant' && e.designation) set.add(e.designation);
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [employees]);

  const activeRange = useMemo(() => {
    if (reportView === 'day') {
      return { from: summaryDate, to: summaryDate };
    }
    if (periodMode === 'month') {
      const mStart = startOfMonth(today);
      return { from: mStart < goLiveDate ? goLiveDate : mStart, to: today };
    }
    if (periodMode === 'all') {
      return { from: goLiveDate, to: today };
    }
    return { from: customFrom, to: customTo };
  }, [reportView, summaryDate, periodMode, today, goLiveDate, customFrom, customTo]);

  const runReport = useCallback(async () => {
    setError(null);
    const { from, to } = activeRange;
    if (reportView === 'day') {
      if (!from) {
        setError('Please select a valid date.');
        setReport(null);
        return;
      }
      if (from < goLiveDate) {
        setError('Date cannot be before go-live date.');
        setReport(null);
        return;
      }
      if (from > today) {
        setError('Future dates cannot be selected.');
        setReport(null);
        return;
      }
    } else if (!from || !to) {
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
  }, [activeRange, reportView, goLiveDate, today, designation, includeInactive, isOnline]);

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
            <label htmlFor="rep-view">Report</label>
            <select
              id="rep-view"
              className="select"
              value={reportView}
              onChange={(e) => setReportView(e.target.value as ReportView)}
            >
              <option value="employee">Employee Summary</option>
              <option value="day">Day Summary</option>
            </select>
          </div>

          {reportView === 'day' && (
            <div className="field">
              <label htmlFor="rep-day-date">Date</label>
              <input
                id="rep-day-date"
                type="date"
                className="input"
                min={goLiveDate}
                max={today}
                value={summaryDate}
                onChange={(e) => setSummaryDate(e.target.value)}
              />
            </div>
          )}

          {reportView === 'employee' && (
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
          )}

          {reportView === 'employee' && periodMode === 'custom' && (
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
          {reportView === 'day'
            ? `Showing Day Summary for ${summaryDate} (whole-number counts only, marked entries).`
            : `Showing ${activeRange.from} to ${activeRange.to} (whole-number counts only).`}
        </p>
      </div>

      {error && (
        <div className="banner banner-warn" role="alert">
          {error}
        </div>
      )}

      {reportView === 'day' && !error && dayHolidayMessage && (
        <div className="banner banner-info" role="status">
          {dayHolidayMessage}
        </div>
      )}

      {loading && <div className="card">Loading report…</div>}

      {!loading && !error && report && !report.hasRecords && !(reportView === 'day' && dayHolidayMessage) && (
        <div className="card empty-state">No records</div>
      )}

      {!loading && !error && report && report.hasRecords && reportView === 'day' && (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Status</th>
                <th className="num">Employee Count</th>
              </tr>
            </thead>
            <tbody>
              {dayStatusCodes.map((code) => (
                <tr key={code}>
                  <td>{code}</td>
                  <td>{statusNameMap.get(code) ?? code}</td>
                  <td className="num">{report.totals[code] ?? 0}</td>
                </tr>
              ))}
              <tr>
                <td colSpan={2}>
                  <strong>Total</strong>
                </td>
                <td className="num">
                  <strong>
                    {dayStatusCodes.reduce((sum, code) => sum + (report.totals[code] ?? 0), 0)}
                  </strong>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {!loading && !error && report && report.hasRecords && reportView === 'employee' && (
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
