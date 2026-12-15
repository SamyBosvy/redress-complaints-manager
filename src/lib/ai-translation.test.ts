import { describe, expect, it } from 'vitest';
import { prepareTranslation, validateTranslation } from './ai-insights';

describe('AI translation', () => {
  it('hides the customer name and identifiers before sending', () => {
    const p = prepareTranslation({ complainant_name: 'Claire Fontaine', summary: 'Je suis Claire Fontaine, ma carte 4111 1111 1111 1111 a été débitée deux fois.', desired_outcome: 'Remboursement', language: 'fr' });
    expect(p.input.summary).not.toContain('Fontaine');
    expect(p.input.summary).not.toContain('4111');
    expect(p.redactions).toBeGreaterThan(0);
    expect(p.input.language).toBe('fr');
  });
  it('keeps the original beside the validated translation', () => {
    const t = validateTranslation({ from_language: 'French', summary: 'My card was charged twice.', desired_outcome: 'A refund' }, { summary: 'orig', desired_outcome: 'o2' });
    expect(t).toEqual({ from_language: 'French', summary: 'My card was charged twice.', desired_outcome: 'A refund', original: { summary: 'orig', desired_outcome: 'o2' } });
    expect(() => validateTranslation({ from_language: 'French', summary: 'x', desired_outcome: '', extra: 1 }, { summary: '', desired_outcome: '' })).toThrow();
  });
});
