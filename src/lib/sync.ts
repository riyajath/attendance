import { CACHE_DAYS, MAX_SYNC_BATCH, SYNC_BACKOFF_MS } from '../../shared/constants';
import { addDays, getLocalDateAndTime, timeToMinutes } from '../../shared/date';
import {
  computeCarryForwardStatus,
  computeSystemDefault,
  getCarryForwardCodeSet,
  isEmployeeListedOnDate,
  isHolidayForOffice,
} from '../../shared/eligibility';
import type {
  AttendanceEntry,
  BootstrapResponse,
  Employee,
  EmployeeListedPeriod,
  SyncMutation,
  SyncResponse,
} from '../../shared/types';
import { ApiError, apiFetch, isNetworkError } from './api';
import {
  applyBootstrapToDb,
  applySyncDeltaToDb,
  db,
  getClockOffsetMs,
  getMeta,
  type PendingMutationRecord,
} from './db';

function makeMutationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `mut-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

let inFlightSync: Promise<SyncFlushResult> | null = null;
let backoffIndex = 0;
let retryTimer: ReturnType<typeof setTimeout> | null = null;

export interface SyncFlushResult {
  sent: number;
  accepted: number;
  dropped: number;
  rejected: number;
  needsReauth: boolean;
  offline: boolean;
}

export async function downloadBootstrap(): Promise<BootstrapResponse> {
  const data = await apiFetch<BootstrapResponse>(`/api/bootstrap?days=${CACHE_DAYS}`, {
    method: 'GET',
    trackClockOffset: true,
  });
  const today = getLocalDateAndTime(data.serverNow, data.settings.timezone).date;
  const rawFrom = addDays(today, -(CACHE_DAYS - 1));
  const cacheFrom = rawFrom < data.settings.go_live_date ? data.settings.go_live_date : rawFrom;
  await applyBootstrapToDb(data, cacheFrom, today);
  await ensureLocalCarryForward(today);
  return data;
}

/**
 * Queues a single individual attendance edit (`set` or `clear`) and immediately saves locally
 * to Dexie `attendance` and `pendingQueue` for instant < 1s feedback (FR-002, FR-004).
 */
export async function queueAttendanceEdit(params: {
  userId: number;
  username: string;
  employeeCode: string;
  workDate: string;
  action: 'set' | 'clear';
  statusCode?: string;
  reason?: string;
}): Promise<AttendanceEntry | null> {
  const clockOffsetMs = await getClockOffsetMs();
  const nowIso = new Date().toISOString();
  const mutationId = makeMutationId();

  const record: PendingMutationRecord = {
    client_mutation_id: mutationId,
    user_id: params.userId,
    employee_code: params.employeeCode,
    work_date: params.workDate,
    kind: params.action,
    status_code: params.statusCode,
    reason: params.reason?.trim() || undefined,
    client_edit_at: nowIso,
    clock_offset_ms: clockOffsetMs,
    queued_at: nowIso,
  };

  let resultingEntry: AttendanceEntry | null = null;

  await db.transaction(
    'rw',
    [db.attendance, db.pendingQueue, db.employees, db.listedPeriods, db.holidays, db.statusTypes, db.meta],
    async () => {
      await db.pendingQueue.put(record);

      if (params.action === 'set' && params.statusCode) {
        resultingEntry = {
          employee_code: params.employeeCode,
          work_date: params.workDate,
          status_code: params.statusCode,
          source: 'user',
          set_by: params.userId,
          set_by_username: params.username,
          client_edit_at: nowIso,
          server_updated_at: nowIso,
          reason: record.reason ?? null,
        };
        await db.attendance.put(resultingEntry);
      } else {
        const emp = await db.employees.get(params.employeeCode);
        const periods = await db.listedPeriods.where('employee_code').equals(params.employeeCode).toArray();
        const holidays = await db.holidays.toArray();
        const statusTypes = await db.statusTypes.toArray();
        const settings = await getMeta<{ timezone: string; cutoff_time: string; go_live_date: string } | null>(
          'settings',
          null,
        );
        if (emp && settings) {
          const { date: today, time: localTime } = getLocalDateAndTime(new Date(Date.now() + clockOffsetMs), settings.timezone);
          const isAfterCutoff = timeToMinutes(localTime) >= timeToMinutes(settings.cutoff_time);
          const empRows = await db.attendance.where('employee_code').equals(params.employeeCode).toArray();
          const byDate = new Map(empRows.map((r) => [r.work_date, r]));
          const fallback = computeSystemDefault({
            employee: emp,
            periods,
            workDate: params.workDate,
            today,
            isAfterCutoff,
            goLiveDate: settings.go_live_date,
            holidays,
            entriesByDate: byDate,
            carryForwardCodes: getCarryForwardCodeSet(statusTypes),
          });
          if (fallback) {
            resultingEntry = {
              employee_code: params.employeeCode,
              work_date: params.workDate,
              status_code: fallback.statusCode,
              source: fallback.source,
              set_by: null,
              client_edit_at: null,
              server_updated_at: nowIso,
              reason: null,
            };
            await db.attendance.put(resultingEntry);
          } else {
            await db.attendance.delete([params.employeeCode, params.workDate]);
            resultingEntry = null;
          }
        } else {
          await db.attendance.delete([params.employeeCode, params.workDate]);
          resultingEntry = null;
        }
      }
    },
  );

  // Best-effort instant sync when online
  if (typeof navigator !== 'undefined' && navigator.onLine) {
    void flushPendingQueue(params.userId);
  }

  return resultingEntry;
}

/**
 * Queues Mark All Present for eligible employees in an office/date (FR-003).
 * Skips USER entries, HOLIDAY, and auto-carried-forward EL/ML/UEL/MAL/D/TR/NA.
 */
export async function queueMarkAllPresent(params: {
  userId: number;
  username: string;
  employeeCodes: string[];
  workDate: string;
}): Promise<number> {
  if (params.employeeCodes.length === 0) return 0;
  const clockOffsetMs = await getClockOffsetMs();
  const nowIso = new Date().toISOString();

  const records: PendingMutationRecord[] = [];
  const entries: AttendanceEntry[] = [];

  for (const code of params.employeeCodes) {
    records.push({
      client_mutation_id: makeMutationId(),
      user_id: params.userId,
      employee_code: code,
      work_date: params.workDate,
      kind: 'bulk_mark',
      status_code: 'P',
      client_edit_at: nowIso,
      clock_offset_ms: clockOffsetMs,
      queued_at: nowIso,
    });
    entries.push({
      employee_code: code,
      work_date: params.workDate,
      status_code: 'P',
      source: 'user',
      set_by: params.userId,
      set_by_username: params.username,
      client_edit_at: nowIso,
      server_updated_at: nowIso,
      reason: null,
    });
  }

  await db.transaction('rw', [db.pendingQueue, db.attendance], async () => {
    await db.pendingQueue.bulkPut(records);
    await db.attendance.bulkPut(entries);
  });

  if (typeof navigator !== 'undefined' && navigator.onLine) {
    void flushPendingQueue(params.userId);
  }

  return records.length;
}

export function clearSyncRetryTimer(): void {
  if (retryTimer !== null) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

export function resetSyncBackoff(): void {
  backoffIndex = 0;
  clearSyncRetryTimer();
}

function scheduleRetry(userId: number): void {
  clearSyncRetryTimer();
  const base = SYNC_BACKOFF_MS[Math.min(backoffIndex, SYNC_BACKOFF_MS.length - 1)];
  const jitter = base * (0.8 + Math.random() * 0.4);
  backoffIndex = Math.min(backoffIndex + 1, SYNC_BACKOFF_MS.length - 1);
  retryTimer = setTimeout(() => {
    if (typeof navigator !== 'undefined' && navigator.onLine) {
      void flushPendingQueue(userId);
    }
  }, Math.round(jitter));
}

export async function flushPendingQueue(userId: number): Promise<SyncFlushResult> {
  if (inFlightSync) return inFlightSync;

  const task = (async (): Promise<SyncFlushResult> => {
    const result: SyncFlushResult = {
      sent: 0,
      accepted: 0,
      dropped: 0,
      rejected: 0,
      needsReauth: false,
      offline: false,
    };

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      result.offline = true;
      return result;
    }

    try {
      // Only send mutations owned by the currently signed-in USER (FR-004 queue isolation)
      const userPending = await db.pendingQueue
        .where('user_id')
        .equals(userId)
        .sortBy('queued_at');

      let lastSyncAt = await getMeta<string | null>('lastSyncAt', null);

      if (userPending.length === 0) {
        // Pull latest delta even when queue is empty
        const resp = await apiFetch<SyncResponse>('/api/sync', {
          method: 'POST',
          body: JSON.stringify({ mutations: [], since: lastSyncAt ?? undefined }),
          trackClockOffset: true,
        });
        const allPending = await db.pendingQueue.toArray();
        const protectedKeys = new Set(allPending.map((p) => `${p.employee_code}||${p.work_date}`));
        await applySyncDeltaToDb(resp.delta, resp.serverNow, protectedKeys);
        resetSyncBackoff();
        return result;
      }

      for (let i = 0; i < userPending.length; i += MAX_SYNC_BATCH) {
        const chunk = userPending.slice(i, i + MAX_SYNC_BATCH);
        const mutations: SyncMutation[] = chunk.map((p) => ({
          clientMutationId: p.client_mutation_id,
          employeeCode: p.employee_code,
          workDate: p.work_date,
          action: p.kind,
          statusCode: p.status_code,
          reason: p.reason,
          clientEditAt: p.client_edit_at,
          clockOffsetMs: p.clock_offset_ms,
        }));

        const isLastChunk = i + MAX_SYNC_BATCH >= userPending.length;
        const resp = await apiFetch<SyncResponse>('/api/sync', {
          method: 'POST',
          body: JSON.stringify({
            mutations,
            since: isLastChunk ? (lastSyncAt ?? undefined) : undefined,
          }),
          trackClockOffset: true,
        });
        result.sent += chunk.length;
        lastSyncAt = resp.serverNow;

        const byId = new Map(chunk.map((p) => [p.client_mutation_id, p]));
        const nowIso = new Date().toISOString();

        await db.transaction(
          'rw',
          [db.pendingQueue, db.rejectedQueue, db.attendance],
          async () => {
            for (const r of resp.results) {
              const orig = byId.get(r.clientMutationId);
              if (!orig) continue;

              await db.pendingQueue.delete(r.clientMutationId);

              if (r.status === 'accepted') {
                result.accepted++;
                // Only overwrite local attendance if no newer pending mutation exists for same cell
                const stillPending = await db.pendingQueue
                  .where('employee_code')
                  .equals(orig.employee_code)
                  .and((x) => x.work_date === orig.work_date)
                  .count();
                if (stillPending === 0) {
                  if (r.entry) {
                    await db.attendance.put(r.entry);
                  } else {
                    await db.attendance.delete([orig.employee_code, orig.work_date]);
                  }
                }
              } else if (r.status === 'dropped') {
                result.dropped++;
                const stillPending = await db.pendingQueue
                  .where('employee_code')
                  .equals(orig.employee_code)
                  .and((x) => x.work_date === orig.work_date)
                  .count();
                if (stillPending === 0 && r.entry) {
                  await db.attendance.put(r.entry);
                }
              } else {
                result.rejected++;
                await db.rejectedQueue.put({
                  client_mutation_id: orig.client_mutation_id,
                  user_id: orig.user_id,
                  employee_code: orig.employee_code,
                  work_date: orig.work_date,
                  kind: orig.kind,
                  status_code: orig.status_code,
                  code: r.code ?? 'REJECTED',
                  message: r.message ?? 'Change was rejected by the server.',
                  rejected_at: nowIso,
                });
              }
            }
          },
        );

        if (isLastChunk) {
          const remaining = await db.pendingQueue.toArray();
          const protectedKeys = new Set(remaining.map((p) => `${p.employee_code}||${p.work_date}`));
          await applySyncDeltaToDb(resp.delta, resp.serverNow, protectedKeys);
        }
      }

      resetSyncBackoff();
      return result;
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        result.needsReauth = true;
        return result;
      }
      if (isNetworkError(err)) {
        result.offline = true;
      }
      scheduleRetry(userId);
      return result;
    } finally {
      inFlightSync = null;
    }
  })();

  inFlightSync = task;
  return task;
}

/**
 * Ensures auto-carried-forward EL, ML, UEL, MAL, D, TR, NA rows are pre-filled locally on offline
 * day rollover before the device's first sync of the day (FR-002, data-model.md).
 */
export async function ensureLocalCarryForward(workDate: string): Promise<void> {
  const settings = await getMeta<{ timezone: string; cutoff_time: string; go_live_date: string } | null>(
    'settings',
    null,
  );
  if (!settings || workDate < settings.go_live_date) return;

  const [employees, listedPeriods, holidays, statusTypes, attendance] = await Promise.all([
    db.employees.toArray(),
    db.listedPeriods.toArray(),
    db.holidays.toArray(),
    db.statusTypes.toArray(),
    db.attendance.toArray(),
  ]);

  const carryCodes = getCarryForwardCodeSet(statusTypes);
  const periodsByEmp = new Map<string, EmployeeListedPeriod[]>();
  for (const p of listedPeriods) {
    const arr = periodsByEmp.get(p.employee_code) ?? [];
    arr.push(p);
    periodsByEmp.set(p.employee_code, arr);
  }
  const entriesByEmp = new Map<string, Map<string, AttendanceEntry>>();
  for (const a of attendance) {
    const m = entriesByEmp.get(a.employee_code) ?? new Map<string, AttendanceEntry>();
    m.set(a.work_date, a);
    entriesByEmp.set(a.employee_code, m);
  }

  const toAdd: AttendanceEntry[] = [];
  const nowIso = new Date().toISOString();

  for (const emp of employees as Employee[]) {
    const periods = periodsByEmp.get(emp.employee_code) ?? [];
    if (!isEmployeeListedOnDate(emp, periods, workDate)) continue;
    if (isHolidayForOffice(holidays, emp.office_id, workDate)) continue;

    const empEntries = entriesByEmp.get(emp.employee_code) ?? new Map<string, AttendanceEntry>();
    if (empEntries.has(workDate)) continue;

    const cf = computeCarryForwardStatus({
      employee: emp,
      periods,
      workDate,
      goLiveDate: settings.go_live_date,
      holidays,
      entriesByDate: empEntries,
      carryForwardCodes: carryCodes,
    });
    if (!cf) continue;

    toAdd.push({
      employee_code: emp.employee_code,
      work_date: workDate,
      status_code: cf,
      source: 'system_carry_forward',
      set_by: null,
      client_edit_at: null,
      server_updated_at: nowIso,
      reason: null,
    });
  }

  if (toAdd.length > 0) {
    await db.attendance.bulkPut(toAdd);
  }
}
