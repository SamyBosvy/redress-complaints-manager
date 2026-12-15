import { describe, expect, it } from 'vitest';
import { complaintsPolicy } from './complaints-policy';
describe('complaints policy draft', () => {
  it('describes the configured rules per country, alphabetically, with the ombudsman', () => {
    const rules = [
      { id: 'd', name: 'PSD2', ack_days: 1, final_days: 15, final_unit: 'business_days', extended_days: 35, extended_unit: 'business_days', legal_basis: 'PSD2 art. 101', is_default: true, update_days: null },
      { id: 'o', name: 'IE other', ack_days: 5, final_days: 40, final_unit: 'business_days', extended_days: 40, extended_unit: 'business_days', legal_basis: 'CPC 2025 Reg 105', is_default: false, update_days: 20 },
    ];
    const t = complaintsPolicy({ legal_name: 'Northwind Payments EMI DAC', qa_required: true, retention_years: 6 },
      [{ country_code: 'IE', adr_name: 'Financial Services and Pensions Ombudsman', adr_website: 'https://www.fspo.ie', adr_contact: null }, { country_code: 'FR', adr_name: null, adr_website: null, adr_contact: null }],
      rules, [{ rule_set_id: 'o', country_code: 'IE', product: 'other' }], '2026-12-15');
    expect(t.indexOf('**France**')).toBeLessThan(t.indexOf('**Ireland**'));
    expect(t).toContain('final response within 15 business days, or 35 business days after a holding letter');
    expect(t).toContain('Other services: acknowledge within 5 business days; final response within 40 business days');
    expect(t).toContain('written updates at least every 20 business days');
    expect(t).toContain('Financial Services and Pensions Ombudsman (https://www.fspo.ie)');
    expect(t).toContain('ADR body not yet set');
    expect(t).toContain('four-eyes');
  });
});
