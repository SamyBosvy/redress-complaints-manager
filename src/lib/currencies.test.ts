import { describe, expect, it } from 'vitest';
import { caseCurrency } from './currencies';
describe('caseCurrency', () => {
  it("offers the customer's country's currency first, otherwise the firm's base currency", () => {
    expect(caseCurrency('GB', 'EUR')).toBe('GBP');
    expect(caseCurrency('PL', 'EUR')).toBe('PLN');
    expect(caseCurrency('IE', 'EUR')).toBe('EUR');
    expect(caseCurrency('FR', 'GBP')).toBe('GBP');
    expect(caseCurrency(null, 'EUR')).toBe('EUR');
  });
});
