import { describe, expect, it } from 'vitest';
import { formatDateTime, formatDay, formatRelative } from '@/lib/dates';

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

describe('formatRelative', () => {
  const now = new Date('2026-12-03T10:00:00Z');
  it('describes recent activity in plain words', () => {
    expect(formatRelative('2026-12-03T09:59:30Z', now)).toBe('Just now');
    expect(formatRelative('2026-12-03T09:55:00Z', now)).toBe('5 min ago');
    expect(formatRelative('2026-12-03T09:00:00Z', now)).toBe('1 hour ago');
    expect(formatRelative('2026-12-03T07:00:00Z', now)).toBe('3 hours ago');
    expect(formatRelative('2026-12-02T09:00:00Z', now)).toBe('Yesterday');
    expect(formatRelative('2026-11-29T10:00:00Z', now)).toBe('4 days ago');
  });
  it('falls back to the date after 30 days and treats future clock skew as now', () => {
    expect(formatRelative('2026-10-01T10:00:00Z', now)).toBe(formatDay(new Date('2026-10-01T10:00:00Z')));
    expect(formatRelative('2026-12-03T10:00:20Z', now)).toBe('Just now');
  });
  it('shows a dash for missing or invalid values', () => {
    expect(formatRelative(null, now)).toBe('—');
    expect(formatRelative('nope', now)).toBe('—');
  });
});
