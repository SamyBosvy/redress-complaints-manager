import { describe, expect, it } from 'vitest';
import { miSummary, monthStart } from './mi';

describe('miSummary', () => {
  const uphold = [
    { month: '2026-10-01', decided: 4, upheld: 1, partially_upheld: 1, not_upheld: 2 },
    { month: '2026-11-01', decided: 1, upheld: 1, partially_upheld: 0, not_upheld: 0 },
  ];
  const deadline = [
    { month: '2026-10-01', falling_due: 5, on_time: 3, late: 1, breached_open: 0, not_yet_due: 1 },
    { month: '2026-11-01', falling_due: 3, on_time: 1, late: 0, breached_open: 1, not_yet_due: 1 },
  ];
  const causes = [
    { month: '2026-10-01', root_cause_id: 'a', root_cause: 'Card disputes', complaints: 3, upheld_or_partly: 2 },
    { month: '2026-11-01', root_cause_id: 'a', root_cause: 'Card disputes', complaints: 1, upheld_or_partly: 1 },
    { month: '2026-10-01', root_cause_id: 'b', root_cause: 'Fee disclosure', complaints: 1, upheld_or_partly: 0 },
  ];
  it('recomputes rates from summed counts, not averaged monthly rates', () => {
    const s = miSummary(uphold, deadline, causes);
    expect(s.upholdRatePct).toBe(60); // 3 of 5, not the 75% average of 50% and 100%
    expect(s.breaches).toBe(2);
    expect(s.assessed).toBe(6); // not-yet-due cases are left out
    expect(s.breachRatePct).toBe(33.3);
  });
  it('ranks root causes with share and running total', () => {
    expect(miSummary(uphold, deadline, causes).rootCauses).toEqual([
      { name: 'Card disputes', complaints: 4, upheldOrPartly: 3, pctOfTotal: 80, cumulativePct: 80 },
      { name: 'Fee disclosure', complaints: 1, upheldOrPartly: 0, pctOfTotal: 20, cumulativePct: 100 },
    ]);
  });
  it('builds one row per month and handles empty periods', () => {
    expect(miSummary(uphold, deadline, causes).rows).toEqual([
      { month: '2026-10-01', decided: 4, upholdRatePct: 50, fallingDue: 5, assessed: 4, breaches: 1, breachRatePct: 25 },
      { month: '2026-11-01', decided: 1, upholdRatePct: 100, fallingDue: 3, assessed: 2, breaches: 1, breachRatePct: 50 },
    ]);
    expect(miSummary([], [], [])).toMatchObject({ decided: 0, upholdRatePct: null, breachRatePct: null, rootCauses: [], rows: [] });
  });
  it('finds the start of a month', () => { expect(monthStart('2026-12-07')).toBe('2026-12-01'); });
});
