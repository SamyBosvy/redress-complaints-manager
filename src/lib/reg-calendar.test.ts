import { describe, expect, it } from 'vitest';
import { REG_DATES, upcoming } from './reg-calendar';
describe('regulatory calendar', () => {
  it('shows only future dates for the firm\'s countries, soonest first', () => {
    const u = upcoming(['IE', 'GB'], '2026-12-15');
    expect(u.map(d => d.date)).toEqual([...u.map(d => d.date)].sort());
    expect(u.some(d => d.title.startsWith('Spain'))).toBe(false);
    expect(u[0]).toMatchObject({ date: '2026-12-31', days: 16 });
    expect(u[1]).toMatchObject({ date: '2027-01-01', days: 17 });
    expect(upcoming(['ES'], '2026-12-15')[0]?.title).toMatch(/Spain/);
  });
  it('every entry has an ISO date and a source-style detail', () => {
    for (const d of REG_DATES) { expect(d.date).toMatch(/^\d{4}-\d{2}-\d{2}$/); expect(d.detail.length).toBeGreaterThan(20); }
  });
});
