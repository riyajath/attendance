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
  const [searchQuery, setSearchQuery] = useState('');
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [notice, setNotice] = useState<{ kind: 'info' | 'warn' | 'success'; text: string } | null>(null);
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [remoteAttendance, setRemoteAttendance] = useState<Map<string, AttendanceEntry> | null>(null);
  const [remoteHolidays, setRemoteHolidays] = useState<Holiday[] | null>(null);
  const [pickerTarget, setPickerTarget] = useState<Employee | null>(null);
  const [historyTarget, setHistoryTarget] = useState<Employee | null>(null);
  const [bulkConfirm, setBulkConfirm] = useState<{ codes: string[] } | null>(null);
  const [resetConfirm, setResetConfirm] = useState<{ codes: string[] } | null>(null);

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

  // Office selector defaults to All offices (0)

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

  const officeNameMap = useMemo(
    () => new Map(offices.map((o) => [o.id, o.name])),
    [offices],
  );

  const eligibleEmployees = useMemo(() => {
    return employees
      .filter((e) => {
        if (selectedOfficeId !== 0 && e.office_id !== selectedOfficeId) return false;
        const periods = periodsByEmp.get(e.employee_code) ?? [];
        return isEmployeeListedOnDate(e, periods, selectedDate);
      })
      .sort(
        (a, b) =>
          a.office_id - b.office_id ||
          a.sno - b.sno ||
          a.employee_code.localeCompare(b.employee_code),
      );
  }, [employees, selectedOfficeId, periodsByEmp, selectedDate]);

  const filteredEmployees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return eligibleEmployees;
    return eligibleEmployees.filter((e) => {
      const nameMatch = (e.name ?? '').toLowerCase().includes(q);
      const snoMatch = String(e.sno).includes(q);
      return nameMatch || snoMatch;
    });
  }, [eligibleEmployees, searchQuery]);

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

  const isEmpHoliday = (emp: Employee): boolean =>
    isHolidayForOffice(activeHolidays, emp.office_id, selectedDate);

  const holidayOfficeNames = useMemo(() => {
    const scopeOffices =
      selectedOfficeId === 0
        ? offices
        : offices.filter((o) => o.id === selectedOfficeId);
    return scopeOffices
      .filter((o) => isHolidayForOffice(activeHolidays, o.id, selectedDate))
      .map((o) => o.name);
  }, [offices, selectedOfficeId, activeHolidays, selectedDate]);

  const isAllScopeHoliday = useMemo(() => {
    const scopeOffices =
      selectedOfficeId === 0
        ? offices
        : offices.filter((o) => o.id === selectedOfficeId);
    return scopeOffices.length > 0 && holidayOfficeNames.length === scopeOffices.length;
  }, [offices, selectedOfficeId, holidayOfficeNames.length]);

  const selectedOfficeName = useMemo(
    () =>
      selectedOfficeId === 0
        ? 'All offices'
        : (offices.find((o) => o.id === selectedOfficeId)?.name ?? ''),
    [offices, selectedOfficeId],
  );

  const applyEdit = async (
    emp: Employee,
    action: 'set' | 'clear',
    statusCode?: string,
    reason?: string,
  ) => {
    if (!user) return;
    if (isEmpHoliday(emp)) {
      setNotice({
        kind: 'warn',
        text: 'This date is a holiday. Revoke it in the Holidays tab to edit attendance.',
      });
      return;
    }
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
    if (isAllScopeHoliday) {
      setNotice({ kind: 'info', text: 'This date is a holiday. Revoke it in the Holidays tab first.' });
      return;
    }
    const eligibleCodes = eligibleEmployees
      .filter((emp) => {
        if (isEmpHoliday(emp)) return false;
        const entry = entryMap.get(emp.employee_code);
        if (!entry) return true; // Not Marked
        // Replace only system cutoff entries — NEVER user, holiday, or carry-forward (FR-003)
        return entry.source === 'system_cutoff';
      })
      .map((emp) => emp.employee_code);

    if (eligibleCodes.length === 0) {
      setNotice({ kind: 'info', text: 'There is nothing left to mark for this office and date.' });
      return;
    }
    setBulkConfirm({ codes: eligibleCodes });
  };

  const handleResetClick = () => {
    setNotice(null);
    if (!isDateCached && !isOnline) {
      setNotice({ kind: 'warn', text: 'Connection needed to reset dates not cached on this device.' });
      return;
    }
    if (isAllScopeHoliday) {
      setNotice({ kind: 'info', text: 'This date is a holiday. Revoke it in the Holidays tab first.' });
      return;
    }
    // Reset only explicit USER entries; NEVER touch auto-carry-forward or holiday entries
    const codesToReset = eligibleEmployees
      .filter((emp) => {
        if (isEmpHoliday(emp)) return false;
        const entry = entryMap.get(emp.employee_code);
        return entry?.source === 'user';
      })
      .map((emp) => emp.employee_code);

    if (codesToReset.length === 0) {
      setNotice({ kind: 'info', text: 'No manually marked entries to reset (auto-carry entries are preserved).' });
      return;
    }
    setResetConfirm({ codes: codesToReset });
  };

  const confirmReset = async () => {
    if (!user || !resetConfirm) return;
    const targets = eligibleEmployees.filter((e) => resetConfirm.codes.includes(e.employee_code));
    for (const emp of targets) {
      await applyEdit(emp, 'clear', undefined, 'Reset attendance');
    }
    const count = targets.length;
    setResetConfirm(null);
    setNotice({
      kind: 'success',
      text: `Reset ${count} employee(s) to default (auto-carry entries preserved)${isOnline ? '.' : ' (saved offline, pending sync).'}`,
    });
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
    if (focusedIndex >= filteredEmployees.length && filteredEmployees.length > 0) {
      setFocusedIndex(filteredEmployees.length - 1);
    } else if (filteredEmployees.length === 0 && focusedIndex !== 0) {
      setFocusedIndex(0);
    }
  }, [filteredEmployees.length, focusedIndex]);

  // PC keyboard shortcuts (ui-state.md, NFR-001, NFR-005)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (pickerTarget || historyTarget || bulkConfirm || resetConfirm) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (filteredEmployees.length === 0) return;

      const key = e.key;
      if (key === 'ArrowDown' || key.toLowerCase() === 'j') {
        e.preventDefault();
        setFocusedIndex((i) => Math.min(filteredEmployees.length - 1, i + 1));
        return;
      }
      if (key === 'ArrowUp' || key.toLowerCase() === 'k') {
        e.preventDefault();
        setFocusedIndex((i) => Math.max(0, i - 1));
        return;
      }
      if (key === 'Enter' || key === ' ') {
        e.preventDefault();
        const target = filteredEmployees[focusedIndex];
        if (target && !isEmpHoliday(target)) {
          setPickerTarget(target);
        }
        return;
      }
      if (key.toLowerCase() === 'h') {
        e.preventDefault();
        setHistoryTarget(filteredEmployees[focusedIndex]);
        return;
      }
      if (key === 'Backspace' || key === 'Delete') {
        e.preventDefault();
        const target = filteredEmployees[focusedIndex];
        if (target && !isEmpHoliday(target)) {
          void applyEdit(target, 'clear');
        }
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
            const target = filteredEmployees[focusedIndex];
            if (target && !isEmpHoliday(target)) {
              void applyEdit(target, 'set', exact.code);
              setFocusedIndex((i) => Math.min(filteredEmployees.length - 1, i + 1));
            }
            buf.text = '';
            return;
          }
          buf.timer = setTimeout(() => {
            const target = filteredEmployees[focusedIndex];
            if (target && !isEmpHoliday(target)) {
              void applyEdit(target, 'set', exact.code);
              setFocusedIndex((i) => Math.min(filteredEmployees.length - 1, i + 1));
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
      const eff = entry?.status_code ?? (isHolidayForOffice(activeHolidays, emp.office_id, selectedDate) ? 'HOLIDAY' : '');
      if (!eff) unmarked++;
      else {
        marked++;
        if (eff === 'P') present++;
      }
    }
    return { total: eligibleEmployees.length, marked, unmarked, present };
  }, [eligibleEmployees, entryMap, activeHolidays, selectedDate]);

  const getChipClass = (statusCode: string, isCarryForward: boolean): string => {
    if (!statusCode) return 'status-chip is-empty';
    if (statusCode === 'HOLIDAY') return 'status-chip is-holiday';
    // Distinct color highlight for auto-carried-forward EL, ML, UEL, MAL, D, TR, NA (no extra label per ui-state.md)
    if (isCarryForward) return 'status-chip is-carry';
    if (statusCode === 'P') return 'status-chip is-present';
    if (statusCode === 'NA') return 'status-chip is-na';
    return 'status-chip is-other';
  };

  return (
    <div>
      <div className="page-header">
        <h1 className="page-title">Attendance</h1>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn"
            onClick={handleResetClick}
            disabled={eligibleEmployees.length === 0 || isAllScopeHoliday || (!isDateCached && !isOnline)}
          >
            Reset
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleMarkAllPresentClick}
            disabled={eligibleEmployees.length === 0 || isAllScopeHoliday || (!isDateCached && !isOnline)}
          >
            Mark All Present
          </button>
        </div>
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
              <option value={0}>All offices</option>
              {offices.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="att-search">Search (Name or S.No)</label>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                id="att-search"
                type="search"
                className="input"
                placeholder="Search by name or S.No…"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setFocusedIndex(0);
                }}
                style={{ flex: 1 }}
              />
              {searchQuery && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    setSearchQuery('');
                    setFocusedIndex(0);
                  }}
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        </div>
        <div className="shortcut-hint">
          {searchQuery.trim()
            ? `Showing ${filteredEmployees.length} of ${eligibleEmployees.length} employees · Mark All Present applies to the full office.`
            : 'Keyboard: ↑/↓ or J/K move · Type status code (P, CL, EL, ML…) mark & advance · Enter open picker · Backspace Clear · H history'}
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

      {holidayOfficeNames.length > 0 && (
        <div className="banner banner-info" role="status">
          Holiday for {isAllScopeHoliday ? selectedOfficeName : holidayOfficeNames.join(', ')} on {selectedDate}. Attendance is locked — revoke the holiday in the Holidays tab to edit.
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

      {!loadingRemote && (isDateCached || isOnline) && eligibleEmployees.length > 0 && filteredEmployees.length === 0 && (
        <div className="card empty-state">No matching employees</div>
      )}

      {!loadingRemote && (isDateCached || isOnline) && filteredEmployees.length > 0 && (
        <div className="emp-list" role="list">
          {filteredEmployees.map((emp, idx) => {
            const entry = entryMap.get(emp.employee_code);
            const empIsHoliday = isEmpHoliday(emp);
            const effStatus = entry?.status_code ?? (empIsHoliday ? 'HOLIDAY' : '');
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
                    {emp.sno}. {emp.name ?? '—'}
                  </div>
                  <div className="emp-meta">
                    {selectedOfficeId === 0 ? `${officeNameMap.get(emp.office_id) ?? ''} · ` : ''}
                    {emp.designation}
                    {entry?.set_by_username ? ` · ${entry.set_by_username}` : ''}
                    {entry?.source === 'system_cutoff' ? ' · System' : ''}
                    {empIsHoliday ? ' · Locked (Holiday)' : ''}
                  </div>
                </div>
                <div className="emp-actions">
                  <button
                    type="button"
                    className={getChipClass(effStatus, isCarry)}
                    disabled={empIsHoliday}
                    title={empIsHoliday ? 'Holiday — revoke in Holidays tab to edit' : undefined}
                    onClick={() => {
                      if (empIsHoliday) return;
                      setFocusedIndex(idx);
                      setPickerTarget(emp);
                    }}
                    aria-label={`${emp.name ?? 'Employee'}: ${effStatus || 'Not Marked'}${empIsHoliday ? ' (locked on holiday)' : '. Click to change.'}`}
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
                    aria-label={`View history for ${emp.name ?? 'Employee'}`}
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
          employeeLabel={pickerTarget.name ?? 'Employee'}
          workDate={selectedDate}
          currentStatus={
            entryMap.get(pickerTarget.employee_code)?.status_code ??
            (isEmpHoliday(pickerTarget) ? 'HOLIDAY' : null)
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
          employeeName={historyTarget.name ?? 'Employee'}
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
            Existing USER entries, HOLIDAY entries, and auto-carried-forward EL/ML/UEL/MAL/D/TR/NA entries will not be changed.
          </p>
        </Modal>
      )}

      {resetConfirm && (
        <Modal
          title="Confirm Reset Attendance"
          onClose={() => setResetConfirm(null)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setResetConfirm(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => void confirmReset()}
              >
                Confirm Reset ({resetConfirm.codes.length})
              </button>
            </>
          }
        >
          <p>
            Reset <strong>{resetConfirm.codes.length}</strong> manually marked employee entry(ies) back to default?
          </p>
          <p className="muted">
            Office: <strong>{selectedOfficeName}</strong> · Date: <strong>{selectedDate}</strong>
          </p>
          <p className="muted">
            Auto-carried-forward EL/ML/UEL/MAL/D/TR/NA entries and HOLIDAY entries will not be affected. History is preserved.
          </p>
        </Modal>
      )}
    </div>
  );
}
