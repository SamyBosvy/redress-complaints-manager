import { describe, expect, it } from 'vitest';
import { PORTAL_TEXT, fill, portalDate, portalLanguage, portalLetterName } from './portal-i18n';
import { PUBLIC_FORM_LANGUAGES } from './public-form-i18n';
import { portalStatus } from './portal';

const keysOf = (o: unknown, p = ''): string[] => typeof o === 'object' && o ? Object.entries(o).flatMap(([k, v]) => keysOf(v, `${p}${k}.`)) : [p];
describe('customer portal languages', () => {
  it('every public-form language has every portal string, none empty, placeholders kept', () => {
    const want = keysOf(PORTAL_TEXT.en).sort();
    for (const l of PUBLIC_FORM_LANGUAGES) {
      const t = PORTAL_TEXT[l];
      expect(keysOf(t).sort(), l).toEqual(want);
      for (const k of want) { const v = k.split('.').filter(Boolean).reduce<unknown>((o, x) => (o as Record<string, unknown>)[x], t); expect(String(v).trim().length, `${l} ${k}`).toBeGreaterThan(0); }
      expect(t.yourComplaint, l).toContain('{reference}');
      expect(t.whereStands, l).toContain('{label}');
      expect(t.procedure, l).toContain('{firm}');
    }
  });
  it('opens in ?lang=, else the complaint language, else English', () => {
    expect(portalLanguage('fr', 'es')).toBe('fr');
    expect(portalLanguage(undefined, 'pl')).toBe('pl');
    expect(portalLanguage('xx', 'yy')).toBe('en');
  });
  it('words status, letters and dates in the chosen language and never mentions QA', () => {
    expect(PORTAL_TEXT.fr.status[portalStatus({ status: 'answered' }).key].label).toBe('Réponse envoyée');
    expect(portalLetterName(PORTAL_TEXT.de, 'final_not_upheld')).toBe('Abschließende Antwort');
    expect(portalLetterName(PORTAL_TEXT.es, 'custom')).toBe('Carta');
    expect(fill(PORTAL_TEXT.nl.yourComplaint, { reference: 'RDR-1' })).toBe('Uw klacht RDR-1');
    expect(portalDate('2026-12-03', 'fr')).toBe('3 décembre 2026');
    expect(portalDate('2026-12-03', 'en')).toBe('3 December 2026');
    for (const l of PUBLIC_FORM_LANGUAGES) expect(JSON.stringify(PORTAL_TEXT[l].status)).not.toMatch(/\bQA\b/);
  });
});
