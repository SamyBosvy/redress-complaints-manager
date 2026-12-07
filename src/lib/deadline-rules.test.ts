import { describe, expect, it } from 'vitest';
import { asExtendedUnit, extendedLabel, extendedRuleProblem } from './deadline-rules';
describe('extended deadline rules', () => {
  it('labels business days and months', () => {
    expect(extendedLabel(35, 'business_days')).toBe('35 business days');
    expect(extendedLabel(1, 'calendar_months')).toBe('1 month');
    expect(extendedLabel(2, 'calendar_months')).toBe('2 months');
    expect(asExtendedUnit(null)).toBe('business_days');
  });
  it('checks the form', () => {
    expect(extendedRuleProblem(15, 35, 'business_days')).toBeNull();
    expect(extendedRuleProblem(15, 10, 'business_days')).toMatch(/shorter/);
    expect(extendedRuleProblem(15, 1, 'calendar_months')).toBeNull();
    expect(extendedRuleProblem(15, 13, 'calendar_months')).toMatch(/1 and 12/);
  });
});
