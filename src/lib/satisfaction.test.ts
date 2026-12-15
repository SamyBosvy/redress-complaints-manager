import { describe, expect, it } from 'vitest';
import { satisfactionSummary } from './satisfaction';
describe('satisfactionSummary', () => {
  it('averages, counts satisfied and keeps comments', () => {
    expect(satisfactionSummary([{ rating: 5, comment: 'Quick' }, { rating: 4, comment: null }, { rating: 2, comment: 'Slow' }])).toEqual({ count: 3, average: 3.7, satisfiedPct: 67, byRating: { 5: 1, 4: 1, 2: 1 }, comments: ['Quick', 'Slow'] });
    expect(satisfactionSummary([]).average).toBeNull();
  });
});
