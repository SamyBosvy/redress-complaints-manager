import { describe, expect, it } from 'vitest';
import { fosFeeEstimate, isFos } from './fos-fees';
describe('FOS fee estimate', () => {
  it('counts FOS cases received in the FOS year and applies the allowance', () => {
    const c = (b: string, d: string) => ({ body_name: b, received_on: d });
    const r = fosFeeEstimate([c('Financial Ombudsman Service', '2026-05-01'), c('FOS', '2026-12-01'), c('FOS', '2026-03-31'), c('FSPO', '2026-06-01'), c('Financial Ombudsman Service', '2027-01-10'), c('Financial Ombudsman Service', '2027-02-01')]);
    expect(r).toEqual({ cases: 4, gross: 2720, net: 720, allowanceLeft: 0 });
    expect(fosFeeEstimate([c('FOS', '2026-05-01')]).allowanceLeft).toBe(1320);
  });
  it('recognises the FOS by name only', () => {
    expect(isFos('Financial Ombudsman Service')).toBe(true);
    expect(isFos('Financial Services and Pensions Ombudsman')).toBe(false);
  });
});
