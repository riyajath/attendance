import Dexie, { type Table } from 'dexie';
import type {
  AppSettings,
  AttendanceEntry,
  AuthUser,
  BootstrapResponse,
  Employee,
  EmployeeListedPeriod,
  Holiday,
  Office,
  StatusType,
  SyncDelta,
} from '../../shared/types';

export interface MetaRecord {
  key: string;
  value: unknown;
}

export interface PendingMutationRecord {
  client_mutation_id: string;
  user_id: number;
  employee_code: string;
  work_date: string;
  kind: 'set' | 'bulk_mark' | 'clear';
  status_code?: string;
  reason?: string;
  client_edit_at: string;
  clock_offset_ms: number;
  queued_at: string;
}

export interface RejectedMutationRecord {
  client_mutation_id: string;
  user_id: number;
  employee_code: string;
  work_date: string;
  kind: 'set' | 'bulk_mark' | 'clear';
  status_code?: string;
  code: string;
  message: string;
  rejected_at: string;
}

export class AttendanceDB extends Dexie {
  meta!: Table<MetaRecord, string>;
  offices!: Table<Office, number>;
  statusTypes!: Table<StatusType, string>;
  employees!: Table<Employee, string>;
  listedPeriods!: Table<EmployeeListedPeriod, number>;
  holidays!: Table<Holiday, [string, number]>;
  attendance!: Table<AttendanceEntry, [string, string]>;
  pendingQueue!: Table<PendingMutationRecord, string>;
  rejectedQueue!: Table<RejectedMutationRecord, string>;

  constructor() {
    super('employee-attendance-db');
    this.version(1).stores({
      meta: 'key',
      offices: 'id, name',
      statusTypes: 'code, is_selectable, is_hidden, sort_order',
      employees: 'employee_code, office_id, sno, status, designation',
      listedPeriods: '++id, employee_code, start_date',
      holidays: '[holiday_date+office_id], holiday_date, office_id',
      attendance: '[employee_code+work_date], work_date, employee_code, source',
      pendingQueue: 'client_mutation_id, user_id, employee_code, work_date, queued_at, kind',
      rejectedQueue: 'client_mutation_id, user_id, employee_code, work_date, rejected_at',
    });
  }
}

export const db = new AttendanceDB();

export async function getMeta<T>(key: string, fallback: T): Promise<T> {
  const row = await db.meta.get(key);
  return row ? (row.value as T) : fallback;
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  await db.meta.put({ key, value });
}

export async function getClockOffsetMs(): Promise<number> {
  return getMeta<number>('clockOffsetMs', 0);
}

export async function getCachedSettings(): Promise<AppSettings | null> {
  return getMeta<AppSettings | null>('settings', null);
}

export async function getCachedUser(): Promise<AuthUser | null> {
  return getMeta<AuthUser | null>('cachedUser', null);
}

export async function getUserNamesCache(): Promise<Record<number, string>> {
  return getMeta<Record<number, string>>('userNames', {});
}

export async function applyBootstrapToDb(
  data: BootstrapResponse,
  cacheFrom: string,
  cacheTo: string,
): Promise<void> {
  await db.transaction(
    'rw',
    [db.offices, db.statusTypes, db.employees, db.listedPeriods, db.holidays, db.attendance, db.pendingQueue, db.meta],
    async () => {
      await db.offices.clear();
      await db.offices.bulkPut(data.offices);

      await db.statusTypes.clear();
      await db.statusTypes.bulkPut(data.statusTypes);

      await db.employees.clear();
      await db.employees.bulkPut(data.employees);

      await db.listedPeriods.clear();
      await db.listedPeriods.bulkPut(data.listedPeriods);

      await db.holidays.clear();
      await db.holidays.bulkPut(data.holidays);

      // Preserve any locally pending entries so bootstrap never visually reverts unsent edits
      const pending = await db.pendingQueue.toArray();
      const pendingKeys = new Set(pending.map((p) => `${p.employee_code}||${p.work_date}`));
      const serverEntries = data.attendance.filter(
        (a) => !pendingKeys.has(`${a.employee_code}||${a.work_date}`),
      );

      // Keep local entries only for pending keys + newly fetched attendance
      const existingPendingRows = pending.length > 0
        ? (await db.attendance.bulkGet(pending.map((p) => [p.employee_code, p.work_date] as [string, string]))).filter(
            Boolean,
          ) as AttendanceEntry[]
        : [];
      await db.attendance.clear();
      await db.attendance.bulkPut([...serverEntries, ...existingPendingRows]);

      await setMeta('settings', data.settings);
      await setMeta('userNames', data.userNames);
      await setMeta('lastSyncAt', data.serverNow);
      await setMeta('cacheFrom', cacheFrom);
      await setMeta('cacheTo', cacheTo);
    },
  );
}

export async function applySyncDeltaToDb(
  delta: SyncDelta,
  serverNow: string,
  protectedKeys: Set<string>,
): Promise<void> {
  await db.transaction(
    'rw',
    [db.offices, db.statusTypes, db.employees, db.listedPeriods, db.holidays, db.attendance, db.meta],
    async () => {
      await db.offices.clear();
      await db.offices.bulkPut(delta.offices);

      await db.statusTypes.clear();
      await db.statusTypes.bulkPut(delta.statusTypes);

      await db.employees.clear();
      await db.employees.bulkPut(delta.employees);

      await db.listedPeriods.clear();
      await db.listedPeriods.bulkPut(delta.listedPeriods);

      await db.holidays.clear();
      await db.holidays.bulkPut(delta.holidays);

      const toPut = delta.attendance.filter(
        (a) => !protectedKeys.has(`${a.employee_code}||${a.work_date}`),
      );
      if (toPut.length > 0) {
        await db.attendance.bulkPut(toPut);
      }

      await setMeta('settings', delta.settings);
      await setMeta('userNames', delta.userNames);
      await setMeta('lastSyncAt', serverNow);
    },
  );
}
