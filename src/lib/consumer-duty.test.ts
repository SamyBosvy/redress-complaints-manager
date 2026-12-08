import { describe, expect, it } from 'vitest';
import { buildDutyReport, dutyCsvRows, dutyDefault, dutyPeriods, type DutyRow } from './consumer-duty';

const row = (id: string, o: Partial<DutyRow>): DutyRow => ({ id, reference: id, received_at: '2026-03-02T10:00:00Z', closed_at: null, status: 'under_investigation', product: 'card', category: 'fees_and_charges', outcome: null, vulnerable: false, regulated: true, redress_amount: null, redress_currency: null, goodwill_amount: null, goodwill_currency: null, final_due: '2026-03-23', extended_due: '2026-04-21', holding_sent_at: null, ...o });
const period = { label: '2026', from: '2026-01-01', to: '2026-12-31' };

describe('Consumer Duty dashboard', () => {
  it('maps categories to outcomes like the database default', () => {
    expect(dutyDefault('fees_and_charges')).toBe('price_value');
    expect(dutyDefault('payment_delay_or_failure')).toBe('products_services');
    expect(dutyDefault('fraud_or_scam')).toBe('support');
    expect(dutyDefault('other')).toBeNull();
  });
  it('offers last 12 months, this year so far and last year', () => {
    expect(dutyPeriods('2026-12-08').map(p => [p.from, p.to])).toEqual([['2025-12-09', '2026-12-08'], ['2026-01-01', '2026-12-08'], ['2025-01-01', '2025-12-31']]);
  });
  it('splits by outcome and compares vulnerable customers with others', () => {
    const rows = [
      row('a', { duty_outcome: 'price_value', status: 'closed', outcome: 'upheld', closed_at: '2026-03-20T10:00:00Z', redress_amount: 25, redress_currency: 'GBP' }),
      row('b', { duty_outcome: 'support', vulnerable: true, status: 'closed', outcome: 'upheld', closed_at: '2026-04-20T10:00:00Z' }),
      row('c', { duty_outcome: 'support', status: 'closed', outcome: 'not_upheld', closed_at: '2026-03-10T10:00:00Z' }),
      row('d', { duty_outcome: null }),
      row('e', { duty_outcome: 'understanding', regulated: false }),
    ];
    const finals = [{ complaint_id: 'a', sent_at: '2026-03-16T10:00:00Z' }, { complaint_id: 'b', sent_at: '2026-04-10T10:00:00Z' }, { complaint_id: 'c', sent_at: '2026-03-09T10:00:00Z' }];
    const r = buildDutyReport({ rows, finals, adr: [{ complaint_id: 'b', escalated_on: '2026-05-01' }], holidays: [], qa: [{ complaint_id: 'b', status: 'failed' }] }, period, 'Europe/London');
    expect(r.outcomes.map(o => [o.key, o.opened, o.closed])).toEqual([['products_services', 0, 0], ['price_value', 1, 1], ['understanding', 0, 0], ['support', 2, 2], ['unset', 1, 0]]);
    expect(r.excludedUnregulated).toBe(1);
    const support = r.outcomes.find(o => o.key === 'support')!;
    expect([support.upheldRate, support.onTimeRate, support.fos, support.qaFailed, support.vulnerable]).toEqual([50, 50, 1, 1, 1]);
    expect(r.outcomes.find(o => o.key === 'price_value')!.redress).toBe(25);
    expect([r.vulnerable.upheldRate, r.vulnerable.onTimeRate, r.others.onTimeRate]).toEqual([100, 0, 100]);
    expect(r.gaps).toEqual([{ label: 'Upheld', text: '+50 points', worse: true }, { label: 'Answered on time', text: '-100 points', worse: true }, { label: 'Business days to answer', text: '+21.5 days', worse: true }]);
    const csv = dutyCsvRows(r, 'Firm');
    expect(csv.some(l => l[0] === 'Price and value (PRIN 2A.4)')).toBe(true);
  });
});
