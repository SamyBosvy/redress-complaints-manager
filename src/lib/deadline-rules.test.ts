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

import { RULE_PRESETS, presetProduct, presetsFor, ruleProblem, unitLabel } from './deadline-rules';
import { PRODUCTS } from './complaints';
describe('several deadline regimes per country (0072)', () => {
  it('labels every unit', () => {
    expect([unitLabel(8, 'calendar_weeks'), unitLabel(30, 'calendar_days'), unitLabel(1, 'calendar_months'), unitLabel(40, 'business_days')]).toEqual(['8 weeks', '30 days', '1 month', '40 business days']);
  });
  it('checks unit ranges and that the extended deadline is not shorter', () => {
    expect(ruleProblem(8, 'calendar_weeks', 8, 'calendar_weeks')).toBeNull();
    expect(ruleProblem(30, 'calendar_days', 60, 'calendar_days')).toBeNull();
    expect(ruleProblem(15, 'business_days', 1, 'calendar_months')).toBeNull();
    expect(ruleProblem(60, 'calendar_weeks', 60, 'calendar_weeks')).toMatch(/1 and 52/);
    expect(ruleProblem(2, 'calendar_months', 15, 'business_days')).toMatch(/shorter/);
    expect(ruleProblem(30, 'calendar_days', 20, 'calendar_days')).toMatch(/shorter/);
  });
  it('has the checked national rules and invents none for the Netherlands', () => {
    const other = (cc: string) => presetsFor(cc).find(p => p.scope === 'other');
    expect(other('GB')).toMatchObject({ final_days: 8, final_unit: 'calendar_weeks' });
    expect(other('IE')).toMatchObject({ final_days: 40, final_unit: 'business_days' });
    expect(other('FR')).toMatchObject({ ack_days: 10, final_days: 2, final_unit: 'calendar_months' });
    expect(other('ES')).toMatchObject({ final_days: 1, final_unit: 'calendar_months' });
    expect(other('PL')).toMatchObject({ final_days: 30, final_unit: 'calendar_days', extended_days: 60 });
    expect(other('NL')).toBeUndefined();
    for (const p of RULE_PRESETS) {
      expect(ruleProblem(p.final_days, p.final_unit, p.extended_days, p.extended_unit)).toBeNull();
      expect(p.legal_basis.length).toBeLessThanOrEqual(200);
      expect(presetProduct(p)).toBe(p.scope === 'other' ? 'other' : null);
    }
    expect(PRODUCTS.other).toMatch(/not payments or e-money/);
  });
});
