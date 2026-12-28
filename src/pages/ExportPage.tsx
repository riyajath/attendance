import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import * as XLSX from 'xlsx';
import { getLocalToday, listDatesInRange, startOfMonth } from '../../shared/date';
import {
  buildAttendanceWorkbook,
  getExportFilename,
  type ExportMode,
  type ExportSheetsSelection,
} from '../../shared/export-excel';
import type {
  AttendanceEntry,
  Employee,
  EmployeeListedPeriod,
  Holiday,
  Office,
  StatusType,
} from '../../shared/types';
import { Modal } from '../components/Modal';
import { apiFetch } from '../lib/api';
import { useAuth } from '../lib/auth-context';
import { db, getMeta } from '../lib/db';

interface FirstExportPageResp {
  from: string;
  to: string;
  goLiveDate: string;
  localToday: string;
  nextCursor: string | null;
  totalEntryCount: number;
  offices: Office[];
  statusTypes: StatusType[];
  employees: Employee[];
  listedPeriods: EmployeeListedPeriod[];
  holidays: Holiday[];
  attendance: AttendanceEntry[];
}

interface NextExportPageResp {
  nextCursor: string | null;
  attendance: AttendanceEntry[];
}

interface ExportJobConfig {
  mode: ExportMode;
  fromDate: string;
  toDate: string;
  officeId: number;
  designation: string;
  includeInactive: boolean;
  hideZeroDaySummary: boolean;
  sheets: ExportSheetsSelection;
}

const DEFAULT_SHEETS: ExportSheetsSelection = {
  history: true,
  summary: true,
  daySummary: true,
  reference: true,
};

const RANGE_OPTIONS: { value: Exclude<ExportMode, 'day-summary'>; label: string }[] = [
  { value: 'full', label: 'Full History' },
  { value: 'month', label: 'Current Month' },
  { value: 'day', label: 'Single Day' },
  { value: 'custom', label: 'Custom Range' },
];

function DownloadIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </svg>
  );
}

export function ExportPage() {
  const { settings, isOnline } = useAuth();
  const timezone = settings?.timezone ?? 'Asia/Kolkata';
  const goLiveDate = settings?.go_live_date ?? '2026-01-01';
  const today = useMemo(() => getLocalToday(timezone), [timezone]);

  const offices = useLiveQuery(() => db.offices.orderBy('id').toArray(), [], []);
  const employees = useLiveQuery(() => db.employees.toArray(), [], []);

  const designations = useMemo(() => {
    const set = new Set<string>();
    for (const e of employees) {
      if (e.status !== 'Vacant' && e.designation) set.add(e.designation);
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [employees]);

  const [mode, setMode] = useState<Exclude<ExportMode, 'day-summary'>>('full');
  const [singleDay, setSingleDay] = useState(today);
  const [customFrom, setCustomFrom] = useState(() => {
    const mStart = startOfMonth(today);
    return mStart < goLiveDate ? goLiveDate : mStart;
  });
  const [customTo, setCustomTo] = useState(today);
  const [officeId, setOfficeId] = useState<number>(0);
  const [designation, setDesignation] = useState('');
  const [includeInactive, setIncludeInactive] = useState(true);
  const [hideZeroDaySummary, setHideZeroDaySummary] = useState(false);
  const [sheets, setSheets] = useState<ExportSheetsSelection>(DEFAULT_SHEETS);

  const [exporting, setExporting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ kind: 'info' | 'warn' | 'success'; text: string } | null>(null);
  const [pendingOfflineJob, setPendingOfflineJob] = useState<ExportJobConfig | null>(null);

  const selectedSheetCount = Object.values(sheets).filter(Boolean).length;

  const activeRange = useMemo(() => {
    if (mode === 'full') return { from: goLiveDate, to: today };
    if (mode === 'month') {
      const mStart = startOfMonth(today);
      return { from: mStart < goLiveDate ? goLiveDate : mStart, to: today };
    }
    if (mode === 'day') return { from: singleDay, to: singleDay };
    return { from: customFrom, to: customTo };
  }, [mode, goLiveDate, today, singleDay, customFrom, customTo]);

  const rangeError = useMemo(() => {
    const { from, to } = activeRange;
    if (!from || !to) return 'Please choose valid start and end dates.';
    if (from < goLiveDate) return `Start date cannot be before go-live date (${goLiveDate}).`;
    if (to > today) return 'End date cannot be in the future.';
    if (to < from) return 'End date cannot be before start date.';
    return null;
  }, [activeRange, goLiveDate, today]);

  const previewStats = useMemo(() => {
    const normalizedDesig = designation.trim().toLowerCase();
    const empCount = employees.filter((e) => {
      if (e.status === 'Vacant') return false;
      if (!includeInactive && e.status !== 'Active') return false;
      if (officeId > 0 && e.office_id !== officeId) return false;
      if (normalizedDesig && e.designation.toLowerCase() !== normalizedDesig) return false;
      return true;
    }).length;
    const dayCount =
      !rangeError && activeRange.from <= activeRange.to
        ? listDatesInRange(activeRange.from, activeRange.to).length
        : 0;
    const filename = getExportFilename(today, !isOnline, {
      mode,
      fromDate: activeRange.from,
      toDate: activeRange.to,
    });
    return { empCount, dayCount, filename };
  }, [employees, includeInactive, officeId, designation, rangeError, activeRange, today, isOnline, mode]);

  const hasCustomOptions =
    mode !== 'full' ||
    officeId !== 0 ||
    designation !== '' ||
    !includeInactive ||
    hideZeroDaySummary ||
    selectedSheetCount !== 4;

  const resetOptions = () => {
    setMode('full');
    setSingleDay(today);
    const mStart = startOfMonth(today);
    setCustomFrom(mStart < goLiveDate ? goLiveDate : mStart);
    setCustomTo(today);
    setOfficeId(0);
    setDesignation('');
    setIncludeInactive(true);
    setHideZeroDaySummary(false);
    setSheets(DEFAULT_SHEETS);
    setStatusMsg(null);
  };

  const toggleSheet = (key: keyof ExportSheetsSelection) => {
    setSheets((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const runOnlineExport = async (job: ExportJobConfig) => {
    setExporting(true);
    setStatusMsg(null);
    try {
      const first = await apiFetch<FirstExportPageResp>('/api/export-data');
      if (first.totalEntryCount === 0 && first.attendance.length === 0) {
        setStatusMsg({ kind: 'info', text: 'No records' });
        return;
      }

      const allAttendance: AttendanceEntry[] = [...first.attendance];
      let cursor = first.nextCursor;
      while (cursor) {
        const page = await apiFetch<NextExportPageResp>(
          `/api/export-data?cursor=${encodeURIComponent(cursor)}`,
        );
        allAttendance.push(...page.attendance);
        cursor = page.nextCursor;
      }

      const clampedFrom = job.fromDate < first.goLiveDate ? first.goLiveDate : job.fromDate;
      const clampedTo = job.toDate > first.localToday ? first.localToday : job.toDate;

      const wb = buildAttendanceWorkbook({
        offices: first.offices,
        statusTypes: first.statusTypes,
        employees: first.employees,
        listedPeriods: first.listedPeriods,
        holidays: first.holidays,
        attendance: allAttendance,
        fromDate: clampedFrom,
        toDate: clampedTo,
        localToday: first.localToday,
        partial: false,
        officeId: job.officeId,
        designation: job.designation,
        includeInactive: job.includeInactive,
        hideZeroDaySummary: job.hideZeroDaySummary,
        sheets: job.sheets,
      });

      const filename = getExportFilename(first.localToday, false, {
        mode: job.mode,
        fromDate: clampedFrom,
        toDate: clampedTo,
      });
      XLSX.writeFile(wb, filename);
      setStatusMsg({
        kind: 'success',
        text: `Downloaded ${filename} (${wb.SheetNames.length} sheet${wb.SheetNames.length === 1 ? '' : 's'}).`,
      });
    } catch (err: unknown) {
      setStatusMsg({
        kind: 'warn',
        text: err instanceof Error ? err.message : 'Unable to export attendance.',
      });
    } finally {
      setExporting(false);
    }
  };

  const runOfflinePartialExport = async (job: ExportJobConfig) => {
    setPendingOfflineJob(null);
    setExporting(true);
    setStatusMsg(null);
    try {
      const [
        cachedOffices,
        statusTypes,
        cachedEmployees,
        listedPeriods,
        holidays,
        attendance,
        cacheFrom,
        cacheTo,
      ] = await Promise.all([
        db.offices.toArray(),
        db.statusTypes.toArray(),
        db.employees.toArray(),
        db.listedPeriods.toArray(),
        db.holidays.toArray(),
        db.attendance.toArray(),
        getMeta<string | null>('cacheFrom', null),
        getMeta<string | null>('cacheTo', null),
      ]);

      if (attendance.length === 0) {
        setStatusMsg({ kind: 'info', text: 'No records' });
        return;
      }

      const earliestCached = cacheFrom ?? attendance.map((a) => a.work_date).sort()[0];
      const latestCached = cacheTo ?? today;
      const clampedFrom = job.fromDate < earliestCached ? earliestCached : job.fromDate;
      const clampedTo = job.toDate > latestCached ? latestCached : job.toDate;

      if (clampedTo < clampedFrom) {
        setStatusMsg({
          kind: 'warn',
          text: 'Connection needed for the selected dates (not cached on this device).',
        });
        return;
      }

      const wb = buildAttendanceWorkbook({
        offices: cachedOffices,
        statusTypes,
        employees: cachedEmployees,
        listedPeriods,
        holidays,
        attendance,
        fromDate: clampedFrom,
        toDate: clampedTo,
        localToday: today,
        partial: true,
        officeId: job.officeId,
        designation: job.designation,
        includeInactive: job.includeInactive,
        hideZeroDaySummary: job.hideZeroDaySummary,
        sheets: job.sheets,
      });

      const filename = getExportFilename(today, true, {
        mode: job.mode,
        fromDate: clampedFrom,
        toDate: clampedTo,
      });
      XLSX.writeFile(wb, filename);
      setStatusMsg({
        kind: 'warn',
        text: `Downloaded partial offline file ${filename}.`,
      });
    } finally {
      setExporting(false);
    }
  };

  const triggerExport = (job: ExportJobConfig) => {
    if (isOnline) {
      void runOnlineExport(job);
    } else {
      setPendingOfflineJob(job);
    }
  };

  const handleDownloadClick = () => {
    if (rangeError || selectedSheetCount === 0) return;
    triggerExport({
      mode,
      fromDate: activeRange.from,
      toDate: activeRange.to,
      officeId,
      designation,
      includeInactive,
      hideZeroDaySummary,
      sheets,
    });
  };

  const handleQuickTodaySummary = () => {
    triggerExport({
      mode: 'day-summary',
      fromDate: today,
      toDate: today,
      officeId: 0,
      designation: '',
      includeInactive: true,
      hideZeroDaySummary: false,
      sheets: { history: false, summary: false, daySummary: true, reference: false },
    });
  };

  return (
    <div>
      <div className="page-header">
        <h1 className="page-title">Export to Excel</h1>
        <button
          type="button"
          className="btn btn-primary"
          disabled={exporting}
          onClick={handleQuickTodaySummary}
        >
          <DownloadIcon />
          {exporting ? 'Preparing…' : "Today's Summary"}
        </button>
      </div>

      {!isOnline && (
        <div className="banner banner-warn">
          You are offline. Exporting now creates a PARTIAL file using only the dates cached on this device.
        </div>
      )}

      <div className="card">
        <h2 className="export-section-title">1. Date Range</h2>
        <div className="segmented-group" role="group" aria-label="Export date range">
          {RANGE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className={`segmented-btn ${mode === opt.value ? 'is-active' : ''}`}
              aria-pressed={mode === opt.value}
              onClick={() => setMode(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {mode === 'day' && (
          <div className="field" style={{ maxWidth: 260, marginTop: 12 }}>
            <label htmlFor="exp-day">Date</label>
            <input
              id="exp-day"
              type="date"
              className="input"
              min={goLiveDate}
              max={today}
              value={singleDay}
              onChange={(e) => setSingleDay(e.target.value)}
            />
          </div>
        )}

        {mode === 'custom' && (
          <div className="controls-row" style={{ marginTop: 12 }}>
            <div className="field" style={{ maxWidth: 240 }}>
              <label htmlFor="exp-from">From</label>
              <input
                id="exp-from"
                type="date"
                className="input"
                min={goLiveDate}
                max={today}
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
              />
            </div>
            <div className="field" style={{ maxWidth: 240 }}>
              <label htmlFor="exp-to">To</label>
              <input
                id="exp-to"
                type="date"
                className="input"
                min={goLiveDate}
                max={today}
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
              />
            </div>
          </div>
        )}

        {rangeError && (
          <div className="banner banner-warn" role="alert" style={{ marginTop: 12, marginBottom: 0 }}>
            {rangeError}
          </div>
        )}
      </div>

      <div className="export-grid">
        <div className="card">
          <h2 className="export-section-title">2. Filters</h2>
          <div className="field" style={{ marginBottom: 10 }}>
            <label htmlFor="exp-office">Office</label>
            <select
              id="exp-office"
              className="select"
              value={officeId}
              onChange={(e) => setOfficeId(Number(e.target.value))}
            >
              <option value={0}>All offices</option>
              {offices.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field" style={{ marginBottom: 8 }}>
            <label htmlFor="exp-desig">Designation</label>
            <select
              id="exp-desig"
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
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={includeInactive}
              onChange={(e) => setIncludeInactive(e.target.checked)}
            />
            <span>Include Inactive employees</span>
          </label>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={hideZeroDaySummary}
              onChange={(e) => setHideZeroDaySummary(e.target.checked)}
            />
            <span>Hide 0-count rows in Day Summary</span>
          </label>
        </div>

        <div className="card">
          <h2 className="export-section-title">3. Sheets to Include</h2>
          <div className="export-sheet-grid">
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={sheets.history}
                onChange={() => toggleSheet('history')}
              />
              <span>
                <strong>Attendance History</strong>
                <span className="muted" style={{ display: 'block' }}>Daily status grid</span>
              </span>
            </label>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={sheets.summary}
                onChange={() => toggleSheet('summary')}
              />
              <span>
                <strong>Summary Totals</strong>
                <span className="muted" style={{ display: 'block' }}>Per-employee counts</span>
              </span>
            </label>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={sheets.daySummary}
                onChange={() => toggleSheet('daySummary')}
              />
              <span>
                <strong>Day Summary</strong>
                <span className="muted" style={{ display: 'block' }}>Status totals for end date</span>
              </span>
            </label>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={sheets.reference}
                onChange={() => toggleSheet('reference')}
              />
              <span>
                <strong>Status Reference</strong>
                <span className="muted" style={{ display: 'block' }}>Code definitions</span>
              </span>
            </label>
          </div>
          {selectedSheetCount === 0 && (
            <div className="banner banner-warn" role="alert" style={{ marginTop: 8, marginBottom: 0 }}>
              Select at least one sheet to export.
            </div>
          )}
          {selectedSheetCount > 0 && !sheets.history && (sheets.summary || sheets.daySummary) && (
            <p className="muted" style={{ margin: '8px 0 0' }}>
              Without Attendance History, counts are saved as exact values (no cross-sheet formulas).
            </p>
          )}
        </div>
      </div>

      <div className="card">
        <div className="export-preview">
          <div>
            <div className="export-preview-stats">
              <strong>{previewStats.empCount}</strong> employee{previewStats.empCount === 1 ? '' : 's'}
              {' · '}
              <strong>{previewStats.dayCount}</strong> day{previewStats.dayCount === 1 ? '' : 's'}
              {' · '}
              <strong>{selectedSheetCount}</strong> sheet{selectedSheetCount === 1 ? '' : 's'}
            </div>
            <div className="muted" style={{ marginTop: 2 }}>
              File: <strong>{previewStats.filename}</strong>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {hasCustomOptions && (
              <button type="button" className="btn" onClick={resetOptions} disabled={exporting}>
                Reset options
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary"
              disabled={exporting || Boolean(rangeError) || selectedSheetCount === 0}
              onClick={handleDownloadClick}
            >
              <DownloadIcon />
              {exporting ? 'Preparing workbook…' : isOnline ? 'Download Excel' : 'Download PARTIAL Excel'}
            </button>
          </div>
        </div>
      </div>

      {statusMsg && (
        <div className={`banner banner-${statusMsg.kind}`} role="status">
          {statusMsg.text}
        </div>
      )}

      {pendingOfflineJob && (
        <Modal
          title="Offline Partial Export"
          onClose={() => setPendingOfflineJob(null)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setPendingOfflineJob(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void runOfflinePartialExport(pendingOfflineJob)}
              >
                Download PARTIAL file
              </button>
            </>
          }
        >
          <p>
            You are currently offline, so data may be missing (dates older than the last 30 days or edits from other USERs).
          </p>
          <p className="muted">
            The workbook will be marked <strong>PARTIAL</strong> in the file name and header.
          </p>
        </Modal>
      )}
    </div>
  );
}
