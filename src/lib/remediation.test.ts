import { describe, expect, it } from 'vitest';
import { completionProblems, customerProblem, summarise } from './remediation';

const row = (status: string, o: Partial<{ complained: boolean; currency: string; amount_owed: number; amount_paid: number | null }> = {}) => ({ status, complained: false, currency: 'EUR', amount_owed: 10, amount_paid: null, ...o });

describe('remediation', () => {
  it('summarises customers, money per currency and progress', () => {
    const s = summarise([row('paid', { amount_paid: 10, complained: true }), row('identified'), row('excluded'), row('unable_to_contact', { currency: 'GBP', amount_owed: 5 })]);
    expect([s.total, s.nonComplainants, s.done, s.percentDone]).toEqual([4, 3, 3, 75]);
    expect(s.totals).toEqual([{ currency: 'EUR', owed: 20, paid: 10 }, { currency: 'GBP', owed: 5, paid: 0 }]);
  });
  it('mirrors the database rules for each customer status', () => {
    const base = { amount_paid: null, paid_at: null, note: null, contact_attempts: 0 };
    expect(customerProblem({ ...base, status: 'contacted' }, 'planning')).toMatch(/Start the programme/);
    expect(customerProblem({ ...base, status: 'paid' }, 'in_progress')).toMatch(/amount paid/);
    expect(customerProblem({ ...base, status: 'paid', amount_paid: 5, paid_at: '2026-12-01' }, 'in_progress')).toBeNull();
    expect(customerProblem({ ...base, status: 'excluded', note: 'short' }, 'in_progress')).toMatch(/why/);
    expect(customerProblem({ ...base, status: 'unable_to_contact', contact_attempts: 1, note: 'Tried email and post twice' }, 'in_progress')).toMatch(/two contact attempts/);
  });
  it('lists what blocks completion', () => {
    expect(completionProblems({ approved_at: null, regulator_notice: 'undecided' }, [{ status: 'identified' }, { status: 'paid' }])).toHaveLength(3);
    expect(completionProblems({ approved_at: '2026-12-03', regulator_notice: 'not_needed' }, [{ status: 'paid' }, { status: 'excluded' }])).toEqual([]);
  });
});
