import { describe, expect, it } from 'vitest';
import { formatDateTime, formatDay } from '@/lib/dates';

describe('formatDay', () => {
  it('formats calendar dates without shifting them in any time zone', () => {
    expect(formatDay('2026-12-25')).toBe('25 Dec 2026');
    expect(formatDay('2027-01-01')).toBe('01 Jan 2027');
  });
  it('formats timestamps in the requested zone', () => {
    expect(formatDay('2026-12-03T20:30:00Z', 'Europe/Dublin')).toBe('03 Dec 2026');
    expect(formatDay('2026-12-03T20:30:00Z', 'Australia/Sydney')).toBe('04 Dec 2026');
  });
  it('shows a dash for missing or invalid values', () => {
    expect(formatDay(null)).toBe('—');
    expect(formatDay(undefined)).toBe('—');
    expect(formatDay('not a date')).toBe('—');
  });
});

describe('formatDateTime', () => {
  it('uses day month year and a 24-hour time without seconds', () => {
    expect(formatDateTime('2026-12-03T08:59:30Z', 'Australia/Sydney')).toBe('03 Dec 2026, 19:59');
    expect(formatDateTime('2026-12-03T00:05:00Z', 'Europe/Dublin')).toBe('03 Dec 2026, 00:05');
  });
  it('shows a dash for missing or invalid values', () => {
    expect(formatDateTime(null)).toBe('—');
    expect(formatDateTime('nope')).toBe('—');
  });
});
