import { describe, expect, it } from 'vitest';
import {
  addDays,
  daysBetweenInclusive,
  formatDateDisplay,
  getLocalDateAndTime,
  isValidDateStr,
  isValidTimeStr,
  isValidTimeZone,
  isWeekend,
  listDatesInRange,
} from '../../shared/date';

describe('date utilities', () => {
  it('validates YYYY-MM-DD dates strictly', () => {
    expect(isValidDateStr('2026-01-15')).toBe(true);
    expect(isValidDateStr('2026-02-29')).toBe(false);
    expect(isValidDateStr('2026-13-01')).toBe(false);
    expect(isValidDateStr('15-01-2026')).toBe(false);
  });

  it('validates HH:MM times and IANA time zones', () => {
    expect(isValidTimeStr('11:00')).toBe(true);
    expect(isValidTimeStr('00:00')).toBe(true);
    expect(isValidTimeStr('24:00')).toBe(false);
    expect(isValidTimeZone('Asia/Kolkata')).toBe(true);
    expect(isValidTimeZone('Not/A_Zone')).toBe(false);
  });

  it('converts UTC instants to Asia/Kolkata local date and time', () => {
    // 2026-01-05 05:35 UTC = 2026-01-05 11:05 IST
    const ist = getLocalDateAndTime('2026-01-05T05:35:00.000Z', 'Asia/Kolkata');
    expect(ist.date).toBe('2026-01-05');
    expect(ist.time).toBe('11:05');

    // 2026-01-04 18:30 UTC = 2026-01-05 00:00 IST
    const midnight = getLocalDateAndTime('2026-01-04T18:30:00.000Z', 'Asia/Kolkata');
    expect(midnight.date).toBe('2026-01-05');
    expect(midnight.time).toBe('00:00');
  });

  it('performs date arithmetic, weekend checks, and DD-MMM-YYYY formatting', () => {
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01');
    expect(daysBetweenInclusive('2026-01-01', '2026-01-07')).toBe(7);
    expect(listDatesInRange('2026-01-01', '2026-01-03')).toEqual([
      '2026-01-01',
      '2026-01-02',
      '2026-01-03',
    ]);
    // 2026-01-03 Sat, 2026-01-04 Sun, 2026-01-05 Mon
    expect(isWeekend('2026-01-03')).toBe(true);
    expect(isWeekend('2026-01-04')).toBe(true);
    expect(isWeekend('2026-01-05')).toBe(false);
    expect(formatDateDisplay('2026-01-05')).toBe('05-Jan-2026');
  });
});
