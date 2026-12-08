import { describe, expect, it } from 'vitest';
import { letterDate } from './letters';
import { letterFooter } from './firm-identity';
describe('letter dates in the letter language', () => {
  it('keeps English as before', () => expect(letterDate('2026-11-29', 'en')).toBe(letterDate('2026-11-29', null)));
  it('writes French and German dates in full', () => {
    expect(letterDate('2026-11-29', 'fr')).toBe('29 novembre 2026');
    expect(letterDate('2026-12-08', 'de')).toBe('8. Dezember 2026');
  });
  it('never shifts a date-only value', () => expect(letterDate('2026-01-01', 'es')).toBe('1 de enero de 2026'));
  it('French footer uses a space before the colon', () => {
    const f = letterFooter({ legal_name: 'Firme', registered_office: 'Dublin', company_number: '1', regulator: null, regulator_reference: null } as never, 'fr');
    expect(f[0]).toBe("Firme. Siège social : Dublin. Numéro d'immatriculation : 1.");
  });
});
import { fileSize } from './ombudsman-file';
describe('case file sizes', () => {
  it('never shows 0 KB', () => expect([fileSize(312), fileSize(49_152), fileSize(2_516_582)]).toEqual(['312 bytes', '48 KB', '2.4 MB']));
});
