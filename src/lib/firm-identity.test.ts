import { describe, expect, it } from 'vitest';
import { letterFooter, regulatoryStatement, withFooter } from './firm-identity';

const firm = { legal_name: 'Northwind Payments EMI Ltd', registered_office: '2 Example Quay\nDublin 1\nIreland', company_number: '123456', regulator: 'Central Bank of Ireland', regulator_reference: 'C12345' };

describe('firm identity footer', () => {
  it('builds the English footer with every field', () => {
    expect(letterFooter(firm, 'en')).toEqual([
      'Northwind Payments EMI Ltd. Registered office: 2 Example Quay, Dublin 1, Ireland. Company number: 123456.',
      'Regulated by Central Bank of Ireland (reference C12345).',
    ]);
  });
  it('uses the letter language', () => {
    expect(regulatoryStatement(firm, 'fr')).toBe('Établissement agréé et contrôlé par Central Bank of Ireland (référence C12345).');
    expect(letterFooter(firm, 'nl')[0]).toContain('Statutaire zetel: 2 Example Quay');
    expect(regulatoryStatement(firm, 'xx')).toBe('Regulated by Central Bank of Ireland (reference C12345).');
  });
  it('leaves out what the firm has not filled in', () => {
    expect(regulatoryStatement({ legal_name: 'X' })).toBe('');
    expect(regulatoryStatement({ legal_name: 'X', regulator: 'ACPR' })).toBe('Regulated by ACPR.');
    expect(letterFooter({ legal_name: 'X' })).toEqual([]);
    expect(letterFooter({ legal_name: 'X', company_number: '9' })).toEqual(['X. Company number: 9.']);
  });
  it('appends the footer to copied text only when there is one', () => {
    expect(withFooter('Body', { legal_name: 'X' })).toBe('Body');
    expect(withFooter('Body', firm)).toBe('Body\n\n—\nNorthwind Payments EMI Ltd. Registered office: 2 Example Quay, Dublin 1, Ireland. Company number: 123456.\nRegulated by Central Bank of Ireland (reference C12345).');
    expect(withFooter('Body', null)).toBe('Body');
  });
});
