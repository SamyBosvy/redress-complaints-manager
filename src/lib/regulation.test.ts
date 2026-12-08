import { describe, expect, it } from 'vitest';
import { adrEligibility, adrRoute, noRouteText, offersReferral, withoutAdrReferral } from './regulation';

describe('ombudsman route', () => {
  it('is closed for every unregulated complaint', () => {
    for (const cc of ['IE', 'ES', 'GB', 'DE']) expect(adrRoute({ regulated: false, country_code: cc, complainant_type: 'consumer' }).open).toBe(false);
  });
  it('follows each country\'s rules for businesses', () => {
    expect(adrEligibility('ES', 'larger_business')).toBe('yes');
    expect(adrEligibility('IE', 'small_business')).toBe('check');
    expect(adrEligibility('IE', 'larger_business')).toBe('no');
    expect(adrEligibility('GB', 'micro_enterprise')).toBe('yes');
    expect(adrEligibility('GB', 'small_business')).toBe('check');
    expect(adrEligibility('PL', 'sole_trader')).toBe('yes');
    expect(adrEligibility('PL', 'micro_enterprise')).toBe('no');
    expect(adrEligibility('FR', 'sole_trader')).toBe('no');
    expect(adrEligibility('NL', 'small_business')).toBe('no');
    expect(adrEligibility('DE', 'larger_business')).toBe('check');
    for (const cc of ['IE', 'FR', 'PL', 'NL', 'ES', 'GB', 'DE']) expect(adrEligibility(cc, 'consumer')).toBe('yes');
  });
  it('keeps the route open when size must be confirmed (in doubt, eligible)', () => {
    const r = adrRoute({ regulated: true, country_code: 'IE', complainant_type: 'small_business' }, 'FSPO');
    expect(r).toMatchObject({ open: true, eligibility: 'check' });
    expect(r.detail).toContain('€3m');
  });
  it('treats a missing classification as a regulated consumer complaint', () => {
    expect(adrRoute({ country_code: 'FR' }).open).toBe(true);
  });
});

it('timeline shows readable values', async () => {
  const { classificationValue } = await import('./regulation');
  expect(classificationValue('regulated', false)).toBe('Unregulated');
  expect(classificationValue('unregulated_reason', 'not_a_customer')).toBe('Complainant is not a customer or payment service user');
  expect(classificationValue('unregulated_note', null)).toBe('—');
});

describe('final letters without a route', () => {
  const tpl = 'Dear {customer_name},\n\nWe have not upheld your complaint.\n\nIf you are not satisfied you can go to {adr_body_name}.\nContact: {adr_body_contact}\n\n{adr_referral}\n\nYours sincerely,\n{agent_name}';
  it('replaces every ombudsman paragraph with one no-route paragraph in the letter language', () => {
    const { text, replaced } = withoutAdrReferral(tpl, 'fr');
    expect(replaced).toBe(true);
    expect(text).not.toMatch(/adr_/);
    expect(text.split(noRouteText('fr'))).toHaveLength(2);
    expect(text).toBe(`Dear {customer_name},\n\nWe have not upheld your complaint.\n\n${noRouteText('fr')}\n\nYours sincerely,\n{agent_name}`);
  });
  it('falls back to English and leaves templates without a referral alone', () => {
    expect(noRouteText('lt')).toBe(noRouteText('en'));
    expect(withoutAdrReferral('Hello\n\nBye', 'en')).toEqual({ text: 'Hello\n\nBye', replaced: false });
  });
  it('spots a referral to the ombudsman by name, case-insensitively', () => {
    expect(offersReferral('You may contact the FSPO.', 'fspo')).toBe(true);
    expect(offersReferral(noRouteText('en'), 'Financial Services and Pensions Ombudsman')).toBe(false);
    expect(offersReferral('anything', '')).toBe(false);
  });
});
