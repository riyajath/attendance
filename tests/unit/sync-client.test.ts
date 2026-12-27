import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../src/lib/db';
import { queueMarkAllPresent, queueAttendanceEdit } from '../../src/lib/sync';

describe('Dexie offline queue durability (FR-004, NFR-004)', () => {
  beforeEach(async () => {
    await db.attendance.clear();
    await db.pendingQueue.clear();
    await db.rejectedQueue.clear();
    await db.employees.clear();
    await db.listedPeriods.clear();
    await db.holidays.clear();
    await db.meta.clear();
  });

  it('persists 500 offline edits and scopes queue per USER', async () => {
    const codes = Array.from({ length: 500 }, (_, i) => `EMP-${String(i + 1).padStart(3, '0')}`);
    const count = await queueMarkAllPresent({
      userId: 1,
      username: 'user1',
      employeeCodes: codes,
      workDate: '2026-01-05',
    });
    expect(count).toBe(500);
    expect(await db.pendingQueue.where('user_id').equals(1).count()).toBe(500);
    expect(await db.pendingQueue.where('user_id').equals(2).count()).toBe(0);
    expect(await db.attendance.count()).toBe(500);

    await queueAttendanceEdit({
      userId: 2,
      username: 'user2',
      employeeCode: 'EMP-001',
      workDate: '2026-01-05',
      action: 'set',
      statusCode: 'CL',
    });
    expect(await db.pendingQueue.where('user_id').equals(2).count()).toBe(1);
    expect((await db.attendance.get(['EMP-001', '2026-01-05']))?.status_code).toBe('CL');
  });
});
