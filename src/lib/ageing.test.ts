import { describe, expect, it } from 'vitest';
import { ageingByCountry } from './ageing';

describe('ageingByCountry', () => {
  it('counts open complaints by country and age band, skipping closed ones', () => {
    const asOf = new Date('2026-12-15T12:00:00Z');
    const r = ageingByCountry([
      { status: 'received', country_code: 'IE', received_at: '2026-12-14T09:00:00Z' },
      { status: 'under_investigation', country_code: 'IE', received_at: '2026-11-01T09:00:00Z' },
      { status: 'closed', country_code: 'IE', received_at: '2026-12-01T09:00:00Z' },
      { status: 'acknowledged', country_code: 'FR', received_at: '2026-12-01T09:00:00Z' },
    ] as never, asOf);
    expect(r.rows.map(x => x.name)).toEqual(['France', 'Ireland']);
    expect(r.rows[1]!.counts).toEqual([1, 0, 0, 1, 0]);
    expect(r.rows[0]!.counts).toEqual([0, 1, 0, 0, 0]);
    expect(r.max).toBe(1);
  });
});
