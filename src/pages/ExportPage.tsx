import { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { getLocalToday } from '../../shared/date';
import { buildAttendanceWorkbook, getExportFilename } from '../../shared/export-excel';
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

export function ExportPage() {
  const { settings, isOnline } = useAuth();
  const timezone = settings?.timezone ?? 'Asia/Kolkata';
  const today = useMemo(() => getLocalToday(timezone), [timezone]);

  const [exporting, setExporting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ kind: 'info' | 'warn' | 'success'; text: string } | null>(null);
  const [showOfflineWarn, setShowOfflineWarn] = useState(false);

  const downloadWorkbook = (wb: XLSX.WorkBook, filename: string) => {
    XLSX.writeFile(wb, filename);
  };

  const runOnlineExport = async () => {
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

      const wb = buildAttendanceWorkbook({
        offices: first.offices,
        statusTypes: first.statusTypes,
        employees: first.employees,
        listedPeriods: first.listedPeriods,
        holidays: first.holidays,
        attendance: allAttendance,
        fromDate: first.goLiveDate,
        toDate: first.localToday,
        localToday: first.localToday,
        partial: false,
      });

      const filename = getExportFilename(first.localToday, false);
      downloadWorkbook(wb, filename);
      setStatusMsg({
        kind: 'success',
        text: `Downloaded ${filename} (${allAttendance.length} recorded entries).`,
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

  const runOfflinePartialExport = async () => {
    setShowOfflineWarn(false);
    setExporting(true);
    setStatusMsg(null);
    try {
      const [offices, statusTypes, employees, listedPeriods, holidays, attendance, cacheFrom, cacheTo] =
        await Promise.all([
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

      const fromDate = cacheFrom ?? attendance.map((a) => a.work_date).sort()[0];
      const toDate = cacheTo ?? today;

      const wb = buildAttendanceWorkbook({
        offices,
        statusTypes,
        employees,
        listedPeriods,
        holidays,
        attendance,
        fromDate,
        toDate,
        localToday: today,
        partial: true,
      });

      const filename = getExportFilename(today, true);
      downloadWorkbook(wb, filename);
      setStatusMsg({
        kind: 'warn',
        text: `Downloaded partial offline file ${filename}.`,
      });
    } finally {
      setExporting(false);
    }
  };

  const handleExportClick = () => {
    if (isOnline) {
      void runOnlineExport();
    } else {
      setShowOfflineWarn(true);
    }
  };

  return (
    <div>
      <div className="page-header">
        <h1 className="page-title">Export to Excel</h1>
      </div>

      <div className="card">
        <p style={{ marginTop: 0 }}>
          Downloads one 4-sheet Excel workbook containing the complete employee list and continuous attendance history from the go-live date ({settings?.go_live_date ?? '—'}) to today ({today}).
        </p>
        <ul className="muted">
          <li><strong>Sheet 1 — Attendance History:</strong> One column per calendar date formatted DD-MMM-YYYY, plus vacant posts below employees.</li>
          <li><strong>Sheet 2 — Summary Totals:</strong> Live Excel COUNTIF formulas for every status code, HOLIDAY, and Working Days Marked.</li>
          <li><strong>Sheet 3 — Day Summary:</strong> Status-wise employee counts for the export end date (including Not Marked and 0 counts) with total at the bottom.</li>
          <li><strong>Sheet 4 — Status Reference:</strong> Full list of status codes and definitions.</li>
        </ul>

        {!isOnline && (
          <div className="banner banner-warn">
            You are offline. Exporting now creates a PARTIAL file using only the dates cached on this device.
          </div>
        )}

        <button
          type="button"
          className="btn btn-primary"
          disabled={exporting}
          onClick={handleExportClick}
        >
          {exporting ? 'Preparing workbook…' : isOnline ? 'Export attendance Excel' : 'Export PARTIAL Excel'}
        </button>
      </div>

      {statusMsg && (
        <div className={`banner banner-${statusMsg.kind}`} role="status">
          {statusMsg.text}
        </div>
      )}

      {showOfflineWarn && (
        <Modal
          title="Offline Partial Export"
          onClose={() => setShowOfflineWarn(false)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setShowOfflineWarn(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void runOfflinePartialExport()}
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
            The workbook will be marked <strong>PARTIAL</strong> in both the file name and a banner row on Sheet 1.
          </p>
        </Modal>
      )}
    </div>
  );
}
