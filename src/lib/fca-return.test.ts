import { describe, expect, it } from 'vitest';
import { addBusinessDays, buildFcaReturn, businessDays, fcaCsvRows, fcaPeriods, timelinessBucket, type FcaRow } from './fca-return';

const GB = new Set(['2027-03-26', '2027-03-29', '2027-05-03', '2027-05-31', '2027-08-30', '2027-12-27', '2027-12-28']);
const row = (p: Partial<FcaRow>): FcaRow => ({ id: 'x', reference: 'RDR', received_at: '2027-02-01T10:00:00Z', closed_at: null, status: 'under_investigation', product: 'card', category: 'fees_and_charges', outcome: null, vulnerable: false, regulated: true, redress_amount: null, redress_currency: null, goodwill_amount: null, goodwill_currency: null, ...p });

describe('FCA COM001 return', () => {
  it('half-year periods start with H1 2027 and are due 30 business days after the end', () => {
    expect(fcaPeriods('2026-12-08', GB).map(p => [p.from, p.to])).toEqual([['2027-01-01', '2027-06-30']]);
    const ps = fcaPeriods('2027-09-15', GB);
    expect(ps.map(p => p.from)).toEqual(['2027-07-01', '2027-01-01']);
    // 30 June 2027 (Wed) + 30 business days, no holidays in between → 11 Aug 2027.
    expect(ps[1]!.due).toBe('2027-08-11');
    // 31 Dec 2027 + 30 business days, skipping 3 Jan 2028 only if a holiday is listed.
    expect(addBusinessDays('2027-12-31', 30, GB)).toBe('2028-02-11');
  });
  it('timeliness buckets: 3, 15 and 35 business days, then 8 weeks', () => {
    expect(businessDays('2027-03-25', '2027-03-31', GB)).toBe(2); // Good Friday and Easter Monday skipped
    expect(timelinessBucket('2027-02-01', '2027-02-04', GB)).toBe('Within 3 business days');
    expect(timelinessBucket('2027-02-01', '2027-02-22', GB)).toBe('After 3 and within 15 business days');
    expect(timelinessBucket('2027-02-01', '2027-03-15', GB)).toBe('After 15 and within 35 business days');
    expect(timelinessBucket('2027-02-01', '2027-03-25', GB)).toBe('After 35 business days and within 8 weeks');
    expect(timelinessBucket('2027-02-01', '2027-04-30', GB)).toBe('After 8 weeks');
  });
  it('counts UK regulated complaints: opened, closed by first final response, upheld incl. partial, GBP redress, FOS', () => {
    const [h1] = fcaPeriods('2027-09-15', GB).slice(-1);
    const input = {
      rows: [
        row({ id: 'a', outcome: 'upheld', status: 'closed', closed_at: '2027-03-01T10:00:00Z', redress_amount: 25, redress_currency: 'GBP', goodwill_amount: 10, goodwill_currency: 'GBP', vulnerable: true, vulnerability_failure: true }),
        row({ id: 'b', outcome: 'partially_upheld', status: 'final_response_sent', redress_amount: 40, redress_currency: 'EUR' }),
        row({ id: 'c', outcome: 'not_upheld', status: 'closed', received_at: '2026-12-10T10:00:00Z', closed_at: '2027-01-20T10:00:00Z', product: 'direct_debit', category: 'refund_or_chargeback' }),
        row({ id: 'd', regulated: false }),
        row({ id: 'e', received_at: '2027-07-02T10:00:00Z' }),
      ],
      finals: [{ complaint_id: 'a', sent_at: '2027-02-03T09:00:00Z' }, { complaint_id: 'b', sent_at: '2027-02-15T09:00:00Z' }],
      adr: [{ complaint_id: 'c', escalated_on: '2027-03-10' }],
      holidays: [...GB],
    };
    const r = buildFcaReturn(input, h1!, 'Europe/London');
    expect([r.outstandingAtStart, r.opened, r.closed, r.upheld, r.fos]).toEqual([1, 2, 3, 2, 1]);
    expect(r.redress).toEqual({ total: 35, highest: 35, upheldTotal: 35, notUpheldTotal: 0, otherCurrencies: ['EUR'] });
    expect(r.vulnerability).toEqual({ opened: 1, closed: 1, failureOpened: 1, failureClosed: 1 });
    expect(r.excludedUnregulated).toBe(1);
    expect(r.timeliness.find(t => t.bucket === 'Within 3 business days')?.count).toBe(1);
    expect(r.services.find(s => s.label === 'Direct debits')).toEqual({ label: 'Direct debits', opened: 0, closed: 1, upheld: 0, fos: 1 });
    expect(r.nil).toBe(false);
    expect(fcaCsvRows(r, 'Firm').flat()).toContain('Redress in EUR is not included in the GBP totals.');
  });
  it('a period with nothing at all is a nil return', () => {
    const [h1] = fcaPeriods('2027-09-15', GB).slice(-1);
    expect(buildFcaReturn({ rows: [], finals: [], adr: [], holidays: [] }, h1!, 'Europe/London').nil).toBe(true);
  });
});
