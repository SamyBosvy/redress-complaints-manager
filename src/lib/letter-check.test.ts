import { describe, expect, it } from 'vitest';
import { canCheckLetter, letterCheckResult, prepareLetterCheck, validateLetterCheck } from './letter-check';
import { describeResult } from './ai-activity';

const c = { complainant_name: 'Siobhán Kelly', summary: 'Charged twice; email siobhan.k@example.com', desired_outcome: 'Refund to IE29AIBK93115212345678', outcome: 'upheld', redress_amount: 12.5, redress_currency: 'EUR', goodwill_amount: null, goodwill_currency: null, country_code: 'IE' };

describe('AI letter check', () => {
  it('hides the customer name and identifiers before anything is sent', () => {
    const p = prepareLetterCheck(c, { kind: 'final_response', language: 'en', subject: 'Your complaint', body: 'Dear Siobhán Kelly, dear Siobhán, we will refund EUR 12.50.' });
    expect(p.letter).toBe('Your complaint\n\nDear [CUSTOMER], dear [CUSTOMER], we will refund EUR 12.50.');
    expect(JSON.stringify(p.context)).not.toMatch(/Siobh|example\.com|IE29/);
    expect(p.context).toMatchObject({ recorded_outcome: 'upheld', redress: 'EUR 12.50', goodwill: null });
    expect(p.redactions).toBe(2);
  });
  it('drops quotes that are not in the letter and puts fixes first', () => {
    const r = validateLetterCheck({ summary: 'Mostly clear.', findings: [
      { severity: 'consider', topic: 'jargon', quote: 'chargeback', issue: 'Explain chargeback.', suggestion: 'a card payment dispute' },
      { severity: 'fix', topic: 'outcome_mismatch', quote: 'we cannot refund', issue: 'Says no refund but the case is upheld.', suggestion: 'We will refund EUR 12.50.' },
    ] }, 'Your chargeback was reviewed.');
    expect(r.findings.map(f => [f.severity, f.quote])).toEqual([['fix', ''], ['consider', 'chargeback']]);
    expect(letterCheckResult('final_response', r)).toEqual({ letter: 'final_response', fix: 1, consider: 1, topics: { outcome_mismatch: 1, jargon: 1 } });
    expect(() => validateLetterCheck({ summary: 'x', findings: [{ severity: 'urgent', topic: 'tone', quote: '', issue: 'x', suggestion: '' }] }, '')).toThrow();
  });
  it('is offered to people who can send letters on the case', () => {
    expect([canCheckLetter('agent', 'u', 'u'), canCheckLetter('agent', 'u', null), canCheckLetter('agent', 'u', 'v'), canCheckLetter('read_only', 'u', 'u'), canCheckLetter('qa_reviewer', 'u', 'v'), canCheckLetter('complaints_manager', 'u', 'v')]).toEqual([true, true, false, false, true, true]);
  });
  it('shows in AI activity as counts', () => {
    expect(describeResult({ feature: 'letter_check', status: 'ok', result: { fix: 1, consider: 2 } })).toBe('1 to fix, 2 to consider');
    expect(describeResult({ feature: 'letter_check', status: 'ok', result: { fix: 0, consider: 0 } })).toBe('No findings');
  });
});
