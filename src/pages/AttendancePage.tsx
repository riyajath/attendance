import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { getLocalToday } from '../../shared/date';
import { isEmployeeListedOnDate, isHolidayForOffice } from '../../shared/eligibility';
import type { AttendanceEntry, Employee, EmployeeListedPeriod, Holiday } from '../../shared/types';
import { HistoryDrawer } from '../components/HistoryDrawer';
import { Modal } from '../components/Modal';
import { StatusPicker } from '../components/StatusPicker';
import { apiFetch } from '../lib/api';
import { useAuth } from '../lib/auth-context';
import { db, getMeta } from '../lib/db';
import {
  ensureLocalCarryForward,
  queueAttendanceEdit,
  queueMarkAllPresent,
} from '../lib/sync';

export function AttendancePage() {
  const { user, settings, isOnline } = useAuth();
  const timezone = settings?.timezone ?? 'Asia/Kolkata';
  const goLiveDate = settings?.go_live_date ?? '2026-01-01';
  const today = useMemo(() => getLocalToday(timezone), [timezone]);

  const [selectedDate, setSelectedDate] = useState(today);
  const [selectedOfficeId, setSelectedOfficeId] = useState<number>(0);
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [notice, setNotice] = useState<{ kind: 'info' | 'warn' | 'success'; text: string } | null>(null);
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [remoteAttendance, setRemoteAttendance] = useState<Map<string, AttendanceEntry> | null>(null);
  const [remoteHolidays, setRemoteHolidays] = useState<Holiday[] | null>(null);
  const [pickerTarget, setPickerTarget] = useState<Employee | null>(null);
  const [historyTarget, setHistoryTarget] = useState<Employee | null>(null);
  const [bulkConfirm, setBulkConfirm] = useState<{ codes: string[] } | null>(null);

  const keyBufferRef = useRef<{ text: string; timer: ReturnType<typeof setTimeout> | null }>({
    text: '',
    timer: null,
  });

  const offices = useLiveQuery(() => db.offices.orderBy('id').toArray(), [], []);
  const statusTypes = useLiveQuery(() => db.statusTypes.orderBy('sort_order').toArray(), [], []);
  const employees = useLiveQuery(() => db.employees.toArray(), [], []);
  const listedPeriods = useLiveQuery(() => db.listedPeriods.toArray(), [], []);
  const holidays = useLiveQuery(() => db.holidays.toArray(), [], []);
  const localDayAttendance = useLiveQuery(
    () => db.attendance.where('work_date').equals(selectedDate).toArray(),
    [selectedDate],
    [],
  );
  const cacheRange = useLiveQuery(
    async () => ({
      from: await getMeta<string | null>('cacheFrom', null),
      to: await getMeta<string | null>('cacheTo', null),
    }),
    [],
    { from: null, to: null },
  );

  // Pick first office automatically
  useEffect(() => {
    if (selectedOfficeId === 0 && offices.length > 0) {
      setSelectedOfficeId(offices[0].id);
    }
  }, [offices, selectedOfficeId]);

  // Clamp date within allowed range [goLiveDate, today]
  useEffect(() => {
    if (selectedDate > today) setSelectedDate(today);
    else if (selectedDate < goLiveDate) setSelectedDate(goLiveDate);
  }, [today, goLiveDate, selectedDate]);

  // Pre-fill local carry-forward when viewing today offline before first sync
  useEffect(() => {
    if (selectedDate === today) {
      void ensureLocalCarryForward(today);
    }
  }, [selectedDate, today]);

  const isDateCached = useMemo(() => {
    if (!cacheRange.from) return true;
    return selectedDate >= cacheRange.from && selectedDate <= today;
  }, [cacheRange.from, selectedDate, today]);

  // Load uncached older dates on demand when online (FR-004, FR-005)
  useEffect(() => {
    setRemoteAttendance(null);
    setRemoteHolidays(null);
    setNotice(null);

    if (isDateCached) return;

    if (!isOnline) {
      setNotice({ kind: 'warn', text: 'Connection needed to view dates older than 30 days.' });
      return;
    }

    let active = true;
    setLoadingRemote(true);
    apiFetch<{ attendance: AttendanceEntry[]; holidays: Holiday[] }>(
      `/api/attendance?from=${encodeURIComponent(selectedDate)}&to=${encodeURIComponent(selectedDate)}`,
    )
      .then((res) => {
        if (!active) return;
        const map = new Map<string, AttendanceEntry>();
        for (const a of res.attendance) map.set(a.employee_code, a);
        setRemoteAttendance(map);
        setRemoteHolidays(res.holidays);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setNotice({
          kind: 'warn',
          text: err instanceof Error ? err.message : 'Unable to load attendance for this date.',
        });
      })
      .finally(() => {
        if (active) setLoadingRemote(false);
      });

    return () => {
      active = false;
    };
  }, [selectedDate, isDateCached, isOnline]);

  const selectableStatuses = useMemo(
    () => statusTypes.filter((s) => s.is_selectable === 1 && s.is_hidden === 0),
    [statusTypes],
  );

  const periodsByEmp = useMemo(() => {
    const map = new Map<string, EmployeeListedPeriod[]>();
    for (const p of listedPeriods) {
      const arr = map.get(p.employee_code) ?? [];
      arr.push(p);
      map.set(p.employee_code, arr);
    }
    return map;
  }, [listedPeriods]);

  const activeHolidays = remoteHolidays ?? holidays;

  const eligibleEmployees = useMemo(() => {
    if (!selectedOfficeId) return [];
    return employees
      .filter((e) => {
        if (e.office_id !== selectedOfficeId) return false;
        const periods = periodsByEmp.get(e.employee_code) ?? [];
        return isEmployeeListedOnDate(e, periods, selectedDate);
      })
      .sort((a, b) => a.sno - b.sno || a.employee_code.localeCompare(b.employee_code));
  }, [employees, selectedOfficeId, periodsByEmp, selectedDate]);

  const entryMap = useMemo(() => {
    const map = new Map<string, AttendanceEntry>();
    if (!isDateCached && remoteAttendance) {
      for (const [k, v] of remoteAttendance.entries()) map.set(k, v);
      // Overlay any locally queued edits for this date
      for (const a of localDayAttendance) map.set(a.employee_code, a);
      return map;
    }
    for (const a of localDayAttendance) map.set(a.employee_code, a);
    return map;
  }, [isDateCached, remoteAttendance, localDayAttendance]);

  const isHoliday = useMemo(() => {
    if (!selectedOfficeId) return false;
    return isHolidayForOffice(activeHolidays, selectedOfficeId, selectedDate);
  }, [activeHolidays, selectedOfficeId, selectedDate]);

  const selectedOfficeName = useMemo(
    () => offices.find((o) => o.id === selectedOfficeId)?.name ?? '',
    [offices, selectedOfficeId],
  );

  const applyEdit = async (
    emp: Employee,
    action: 'set' | 'clear',
    statusCode?: string,
    reason?: string,
  ) => {
    if (!user) return;
    if (!isDateCached && !isOnline) {
      setNotice({ kind: 'warn', text: 'Connection needed to edit dates not cached on this device.' });
      return;
    }
    const updated = await queueAttendanceEdit({
      userId: user.id,
      username: user.username,
      employeeCode: emp.employee_code,
      workDate: selectedDate,
      action,
      statusCode,
      reason,
    });
    if (!isDateCached && remoteAttendance) {
      const next = new Map(remoteAttendance);
      if (updated) next.set(emp.employee_code, updated);
      else next.delete(emp.employee_code);
      setRemoteAttendance(next);
    }
  };

  const handleMarkAllPresentClick = () => {
    setNotice(null);
    if (!isDateCached && !isOnline) {
      setNotice({ kind: 'warn', text: 'Connection needed to mark dates not cached on this device.' });
      return;
    }
    if (isHoliday) {
      setNotice({ kind: 'info', text: 'This date is a holiday. Nothing changed.' });
      return;
    }
    const eligibleCodes = eligibleEmployees
      .filter((emp) => {
        const entry = entryMap.get(emp.employee_code);
        if (!entry) return true; // Not Marked
        // Replace only system cutoff NA — NEVER user, holiday, or carry-forward (FR-003)
        return entry.source === 'system_cutoff';
      })
      .map((emp) => emp.employee_code);

    if (eligibleCodes.length === 0) {
      setNotice({ kind: 'info', text: 'There is nothing left to mark for this office and date.' });
      return;
    }
    setBulkConfirm({ codes: eligibleCodes });
  };

  const confirmMarkAllPresent = async () => {
    if (!user || !bulkConfirm) return;
    const count = await queueMarkAllPresent({
      userId: user.id,
      username: user.username,
      employeeCodes: bulkConfirm.codes,
      workDate: selectedDate,
    });
    setBulkConfirm(null);
    setNotice({
      kind: 'success',
      text: `Marked ${count} employee(s) as P${isOnline ? '.' : ' (saved offline, pending sync).'}`,
    });
  };

  // Keep focused row within bounds
  useEffect(() => {
    if (focusedIndex >= eligibleEmployees.length && eligibleEmployees.length > 0) {
      setFocusedIndex(eligibleEmployees.length - 1);
    }
  }, [eligibleEmployees.length, focusedIndex]);

  // PC keyboard shortcuts (ui-state.md, NFR-001, NFR-005)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (pickerTarget || historyTarget || bulkConfirm) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (eligibleEmployees.length === 0) return;

      const key = e.key;
      if (key === 'ArrowDown' || key.toLowerCase() === 'j') {
        e.preventDefault();
        setFocusedIndex((i) => Math.min(eligibleEmployees.length - 1, i + 1));
        return;
      }
      if (key === 'ArrowUp' || key.toLowerCase() === 'k') {
        e.preventDefault();
        setFocusedIndex((i) => Math.max(0, i - 1));
        return;
      }
      if (key === 'Enter' || key === ' ') {
        e.preventDefault();
        setPickerTarget(eligibleEmployees[focusedIndex]);
        return;
      }
      if (key.toLowerCase() === 'h') {
        e.preventDefault();
        setHistoryTarget(eligibleEmployees[focusedIndex]);
        return;
      }
      if (key === 'Backspace' || key === 'Delete') {
        e.preventDefault();
        void applyEdit(eligibleEmployees[focusedIndex], 'clear');
        return;
      }

      // Typed status code buffer (e.g. P, CL, EL, ML, TR)
      if (/^[a-zA-Z]$/.test(key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const buf = keyBufferRef.current;
        if (buf.timer) clearTimeout(buf.timer);
        buf.text = (buf.text + key.toUpperCase()).slice(-3);

        const exact = selectableStatuses.find((s) => s.code === buf.text);
        if (exact) {
          // If no longer code starts with this prefix, apply immediately; else wait briefly
          const hasLonger = selectableStatuses.some(
            (s) => s.code !== exact.code && s.code.startsWith(buf.text),
          );
          if (!hasLonger) {
            const target = eligibleEmployees[focusedIndex];
            void applyEdit(target, 'set', exact.code);
            setFocusedIndex((i) => Math.min(eligibleEmployees.length - 1, i + 1));
            buf.text = '';
            return;
          }
          buf.timer = setTimeout(() => {
            const target = eligibleEmployees[focusedIndex];
            if (target) {
              void applyEdit(target, 'set', exact.code);
              setFocusedIndex((i) => Math.min(eligibleEmployees.length - 1, i + 1));
            }
            buf.text = '';
          }, 320);
        } else {
          buf.timer = setTimeout(() => {
            buf.text = '';
          }, 450);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  // Live summary counts
  const counts = useMemo(() => {
    let marked = 0;
    let unmarked = 0;
    let present = 0;
    for (const emp of eligibleEmployees) {
      const entry = entryMap.get(emp.employee_code);
      const eff = entry?.status_code ?? (isHoliday ? 'HOLIDAY' : '');
      if (!eff) unmarked++;
      else {
        marked++;
        if (eff === 'P') present++;
      }
    }
    return { total: eligibleEmployees.length, marked, unmarked, present };
  }, [eligibleEmployees, entryMap, isHoliday]);

  const getChipClass = (statusCode: string, isCarryForward: boolean): string => {
    if (!statusCode) return 'status-chip is-empty';
    if (statusCode === 'HOLIDAY') return 'status-chip is-holiday';
    // Distinct color highlight for auto-carried-forward EL, ML, UEL, NA (no extra label per ui-state.md)
    if (isCarryForward) return 'status-chip is-carry';
    if (statusCode === 'P') return 'status-chip is-present';
    if (statusCode === 'NA') return 'status-chip is-na';
    return 'status-chip is-other';
  };

  return (
    <div>
      <div className="page-header">
        <h1 className="page-title">Attendance</h1>
        <button
          type="button"
          className="btn btn-primary"
          onClick={handleMarkAllPresentClick}
          disabled={eligibleEmployees.length === 0 || (!isDateCached && !isOnline)}
        >
          Mark All Present
        </button>
      </div>

      <div className="card">
        <div className="controls-row">
          <div className="field">
            <label htmlFor="att-date">Date</label>
            <input
              id="att-date"
              type="date"
              className="input"
              min={goLiveDate}
              max={today}
              value={selectedDate}
              onChange={(e) => {
                const v = e.target.value;
                if (v >= goLiveDate && v <= today) {
                  setSelectedDate(v);
                }
              }}
            />
          </div>
          <div className="field">
            <label htmlFor="att-office">Office</label>
            <select
              id="att-office"
              className="select"
              value={selectedOfficeId}
              onChange={(e) => {
                setSelectedOfficeId(Number(e.target.value));
                setFocusedIndex(0);
              }}
            >
              {offices.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="shortcut-hint">
          Keyboard: ↑/↓ or J/K move · Type status code (P, CL, EL, ML…) mark & advance · Enter open picker · Backspace Clear · H history
        </div>
      </div>

      {notice && (
        <div className={`banner banner-${notice.kind}`} role="status">
          <span>{notice.text}</span>
          <button type="button" className="btn btn-sm" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}

      {isHoliday && (
        <div className="banner banner-info" role="status">
          Holiday for {selectedOfficeName} on {selectedDate}. Eligible employees default to HOLIDAY unless individually changed.
        </div>
      )}

      {eligibleEmployees.length > 0 && (
        <div className="summary-bar">
          <span className="summary-tag">Total: {counts.total}</span>
          <span className="summary-tag">P: {counts.present}</span>
          <span className="summary-tag">Marked: {counts.marked}</span>
          <span className="summary-tag">Not Marked: {counts.unmarked}</span>
        </div>
      )}

      {loadingRemote && <div className="card">Loading attendance for {selectedDate}…</div>}

      {!loadingRemote && !isDateCached && !isOnline && (
        <div className="card empty-state">Connection needed</div>
      )}

      {!loadingRemote && (isDateCached || isOnline) && eligibleEmployees.length === 0 && (
        <div className="card empty-state">No employees in this office</div>
      )}

      {!loadingRemote && (isDateCached || isOnline) && eligibleEmployees.length > 0 && (
        <div className="emp-list" role="list">
          {eligibleEmployees.map((emp, idx) => {
            const entry = entryMap.get(emp.employee_code);
            const effStatus = entry?.status_code ?? (isHoliday ? 'HOLIDAY' : '');
            const isCarry = entry?.source === 'system_carry_forward';
            const isFocused = idx === focusedIndex;

            return (
              <div
                key={emp.employee_code}
                role="listitem"
                className={`emp-row ${isFocused ? 'is-focused' : ''} ${isCarry ? 'is-carry-row' : ''}`}
                onClick={() => setFocusedIndex(idx)}
              >
                <div className="emp-info">
                  <div className="emp-name">
                    {emp.sno}. {emp.name ?? emp.employee_code}
                  </div>
                  <div className="emp-meta">
                    {emp.employee_code} · {emp.designation}
                    {entry?.set_by_username ? ` · ${entry.set_by_username}` : ''}
                    {entry?.source === 'system_cutoff' ? ' · System' : ''}
                  </div>
                </div>
                <div className="emp-actions">
                  <button
                    type="button"
                    className={getChipClass(effStatus, isCarry)}
                    onClick={() => {
                      setFocusedIndex(idx);
                      setPickerTarget(emp);
                    }}
                    aria-label={`${emp.name ?? emp.employee_code}: ${effStatus || 'Not Marked'}. Click to change.`}
                  >
                    {effStatus || 'Mark'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      setFocusedIndex(idx);
                      setHistoryTarget(emp);
                    }}
                    aria-label={`View history for ${emp.name ?? emp.employee_code}`}
                  >
                    History
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {pickerTarget && (
        <StatusPicker
          employeeLabel={`${pickerTarget.name ?? pickerTarget.employee_code} (${pickerTarget.employee_code})`}
          workDate={selectedDate}
          currentStatus={
            entryMap.get(pickerTarget.employee_code)?.status_code ??
            (isHoliday ? 'HOLIDAY' : null)
          }
          selectableStatuses={selectableStatuses}
          onSelect={(code, reason) => void applyEdit(pickerTarget, 'set', code, reason)}
          onClear={(reason) => void applyEdit(pickerTarget, 'clear', undefined, reason)}
          onClose={() => setPickerTarget(null)}
        />
      )}

      {historyTarget && (
        <HistoryDrawer
          employeeCode={historyTarget.employee_code}
          employeeName={historyTarget.name ?? historyTarget.employee_code}
          workDate={selectedDate}
          onClose={() => setHistoryTarget(null)}
        />
      )}

      {bulkConfirm && (
        <Modal
          title="Confirm Mark All Present"
          onClose={() => setBulkConfirm(null)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setBulkConfirm(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void confirmMarkAllPresent()}
              >
                Confirm ({bulkConfirm.codes.length})
              </button>
            </>
          }
        >
          <p>
            Set <strong>P (Present)</strong> for <strong>{bulkConfirm.codes.length}</strong>{' '}
            employee(s)?
          </p>
          <p className="muted">
            Office: <strong>{selectedOfficeName}</strong> · Date: <strong>{selectedDate}</strong>
          </p>
          <p className="muted">
            Existing USER entries, HOLIDAY entries, and auto-carried-forward EL/ML/UEL/NA entries will not be changed.
          </p>
        </Modal>
      )}
    </div>
  );
}
