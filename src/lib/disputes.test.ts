import { describe, expect, it } from 'vitest';
import { disputeProblem, disputeSummary, refundState } from './disputes';

describe('payment disputes', () => {
  it('words the refund against the end-of-next-business-day rule', () => {
    const d = { refund_due: '2026-12-08', refunded_on: null, withheld: false };
    expect(refundState(d, '2026-12-07').label).toBe('Refund due');
    expect(refundState(d, '2026-12-08').label).toBe('Refund due today');
    expect(refundState(d, '2026-12-09')).toMatchObject({ label: 'Refund overdue', late: true });
    expect(refundState({ ...d, refunded_on: '2026-12-08' }, '2026-12-20').label).toBe('Refunded on time');
    expect(refundState({ ...d, refunded_on: '2026-12-10' }, '2026-12-20').label).toBe('Refunded late');
    expect(refundState({ ...d, withheld: true }, '2026-12-20').label).toMatch(/withheld/);
  });
  it('mirrors the table rules', () => {
    expect(disputeProblem({ kind: 'unauthorised' })).toMatch(/noted/);
    expect(disputeProblem({ kind: 'unauthorised', notified_on: '2026-12-08', refunded_on: '2026-12-07' })).toMatch(/before/);
    expect(disputeProblem({ kind: 'unauthorised', notified_on: '2026-12-08', withheld: true, withheld_grounds: 'too short' })).toMatch(/20 characters/);
    expect(disputeProblem({ kind: 'unauthorised', notified_on: '2026-12-08', withheld: true, withheld_grounds: 'Same device and location as the customer.', reported_to: 'CBI', reported_on: '2026-12-08' })).toBeNull();
    expect(disputeProblem({ kind: 'chargeback', scheme: 'visa', raised_on: '2026-12-01', status: 'lost' })).toMatch(/outcome date/);
    expect(disputeProblem({ kind: 'chargeback', scheme: 'visa', raised_on: '2026-12-01', status: 'open' })).toBeNull();
  });
  it('summarises refunds and chargebacks', () => {
    const s = disputeSummary([
      { kind: 'unauthorised', refund_due: '2026-12-01', refunded_on: '2026-12-01', withheld: false, scheme: null, status: null },
      { kind: 'unauthorised', refund_due: '2026-12-01', refunded_on: null, withheld: false, scheme: null, status: null },
      { kind: 'chargeback', refund_due: null, refunded_on: null, withheld: false, scheme: 'visa', status: 'lost' },
    ], '2026-12-08');
    expect([s.unauthorised, s.onTime, s.overdue]).toEqual([2, 1, 1]);
    expect(s.chargebacks).toEqual([{ scheme: 'visa', label: 'Visa', open: 0, won: 0, lost: 1, withdrawn: 0 }]);
  });
});
