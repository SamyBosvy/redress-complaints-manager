import { describe, expect, it } from 'vitest';
import { parseTime } from './date-time-input';
import { firmLocalToIso, firmToday, setFirmTimeZone, toFirmLocal } from '@/lib/dates';

describe('date and time entry', () => {
  it('reads common ways of typing a 24-hour time and refuses the rest', () => {
    expect(['09:05', '9:5', '0905', '9.30', '14', '23:59'].map(parseTime)).toEqual(['09:05', '09:05', '09:05', '09:30', '14:00', '23:59']);
    expect(['24:00', '12:60', 'noon', ''].map(parseTime)).toEqual([null, null, null, null]);
  });
  it('converts between the firm wall clock and UTC, also around a clock change', () => {
    expect(firmLocalToIso('2026-07-01T00:30', 'Europe/Madrid')).toBe('2026-06-30T22:30:00.000Z');
    expect(firmLocalToIso('2026-12-24T09:00', 'Europe/Dublin')).toBe('2026-12-24T09:00:00.000Z');
    for (const [iso, zone] of [['2026-03-29T02:30:00.000Z', 'Europe/Madrid'], ['2026-10-25T03:15:00.000Z', 'Europe/Madrid'], ['2026-07-01T23:45:00.000Z', 'Europe/Dublin']] as const)
      expect(firmLocalToIso(toFirmLocal(iso, zone), zone)).toBe(iso);
  });
  it("uses the firm's calendar date for today", () => {
    setFirmTimeZone('Europe/Madrid');
    expect(firmToday(new Date('2026-06-30T22:30:00Z'))).toBe('2026-07-01');
    setFirmTimeZone(null);
  });
});
