import { describe, expect, it } from 'vitest';
import { actionState, beforeAfter, causeTrend } from './root-cause-actions';

describe('root cause actions', () => {
  it('derives the state from status, due and check dates', () => {
    expect(actionState({ status: 'open', due_on: '2026-12-20', check_on: null, reviewed_at: null }, '2026-12-15')).toBe('open');
    expect(actionState({ status: 'open', due_on: '2026-12-10', check_on: null, reviewed_at: null }, '2026-12-15')).toBe('overdue');
    expect(actionState({ status: 'done', due_on: '2026-12-10', check_on: '2027-03-01', reviewed_at: null }, '2026-12-15')).toBe('awaiting_check');
    expect(actionState({ status: 'done', due_on: '2026-12-10', check_on: '2026-12-15', reviewed_at: null }, '2026-12-15')).toBe('check_due');
    expect(actionState({ status: 'done', due_on: '2026-12-10', check_on: '2026-12-15', reviewed_at: '2026-12-15T10:00:00Z' }, '2026-12-15')).toBe('reviewed');
    expect(actionState({ status: 'cancelled', due_on: '2026-12-10', check_on: null, reviewed_at: null }, '2026-12-15')).toBe('cancelled');
  });
  it('compares equal windows before and after completion, per 30 days', () => {
    const c = (d: string, cause = 'a') => ({ root_cause_id: cause, received_at: `${d}T10:00:00Z` });
    const r = beforeAfter([c('2026-10-20'), c('2026-10-25'), c('2026-11-05'), c('2026-11-20'), c('2026-11-21', 'b')], 'a', '2026-11-01', '2026-11-30');
    expect(r.days).toBe(30);
    expect([r.before, r.after]).toEqual([2, 2]);
    expect(r.afterRate).toBe(2);
  });
  it('counts the last 90 days against the 90 before', () => {
    const t = causeTrend([{ root_cause_id: 'a', received_at: '2026-12-01T00:00:00Z' }, { root_cause_id: 'a', received_at: '2026-08-01T00:00:00Z' }, { root_cause_id: null, received_at: '2026-12-01T00:00:00Z' }], '2026-12-15');
    expect(t.get('a')).toEqual({ recent: 1, prior: 1 });
  });
});
