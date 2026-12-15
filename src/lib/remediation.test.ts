import { describe, expect, it } from 'vitest';
import { completionProblems, customerProblem, paymentFileRows, remediationLetter, summarise } from './remediation';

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

describe('bulk redress outputs', () => {
  it('lists only customers still owed money', () => {
    const rows = paymentFileRows({ title: 'DD' }, [
      { customer_name: 'A', customer_ref: 'C1', currency: 'EUR', amount_owed: 40, amount_paid: null, status: 'contacted' },
      { customer_name: 'B', customer_ref: null, currency: 'EUR', amount_owed: 20, amount_paid: 20, status: 'paid' },
      { customer_name: 'C', customer_ref: null, currency: 'EUR', amount_owed: 15, amount_paid: null, status: 'excluded' },
      { customer_name: 'D', customer_ref: 'C4', currency: 'EUR', amount_owed: 12.5, amount_paid: 2.5, status: 'identified' },
    ] as never);
    expect(rows.slice(1).map(r => [r[1], r[4]])).toEqual([['A', 40], ['D', 10]]);
  });
  it('writes the letter with the amount and no need to complain', () => {
    const t = remediationLetter({ title: 'DD', cause: 'Some direct debits were taken twice.' }, { customer_name: 'Gráinne Murphy', currency: 'EUR', amount_owed: 24.5 }, 'Northwind Payments');
    expect(t).toContain('EUR 24.50');
    expect(t).toContain('You do not need to make a complaint');
  });
});
