import { describe, expect, it } from 'vitest';
import { clockView, hoursLeftToday } from './clock-label';

const at = (iso: string) => new Date(iso);
describe('queue clock', () => {
  it('counts hours to the end of the firm day', () => {
    expect(hoursLeftToday(at('2026-12-08T14:30:00Z'), 'Europe/Dublin')).toBe(9);
    expect(hoursLeftToday(at('2026-12-08T14:30:00Z'), 'Europe/Paris')).toBe(8);
  });
  it('shows a real countdown, due today and overdue', () => {
    const now = at('2026-12-08T14:30:00Z');
    expect(clockView(2, 'under_investigation', { now }).label).toBe('2d 9h left');
    expect(clockView(0, 'under_investigation', { now }).label).toBe('Due today · 9h left');
    expect(clockView(-1, 'under_investigation', { now })).toMatchObject({ tone: 'overdue', label: '1 day overdue' });
    expect(clockView(-3, 'under_investigation', { now }).label).toBe('3 days overdue');
    expect(clockView(4, 'closed', { now })).toMatchObject({ tone: 'stopped', label: '—' });
  });
  it('drops a zero hour count', () => {
    const late = at('2026-12-08T23:30:00Z');
    expect(clockView(2, 'under_investigation', { now: late }).label).toBe('2d left');
    expect(clockView(0, 'under_investigation', { now: late }).label).toBe('Due today · under 1h left');
  });
  it('keeps the internal target separate from the regulatory deadline', () => {
    const now = at('2026-12-08T10:00:00Z');
    expect(clockView(9, 'under_investigation', { now, targetDays: 3 })).toMatchObject({ tone: 'ok', target: 'Target in 6d' });
    expect(clockView(4, 'under_investigation', { now, targetDays: 3 })).toMatchObject({ tone: 'risk', target: 'Target in 1d' });
    expect(clockView(3, 'under_investigation', { now, targetDays: 3 }).target).toBe('Target today');
    expect(clockView(2, 'under_investigation', { now, targetDays: 3 })).toMatchObject({ tone: 'risk', target: 'Target missed', targetMissed: true });
    // Without a target, the usual 5-day warning applies.
    expect(clockView(9, 'under_investigation', { now })).toMatchObject({ tone: 'ok', target: null });
    expect(clockView(4, 'under_investigation', { now }).tone).toBe('risk');
  });
});
