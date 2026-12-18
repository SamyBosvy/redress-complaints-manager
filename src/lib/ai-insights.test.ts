import { describe, expect, it } from 'vitest';
import { caseSummaryResult, prepareCaseSummary, prepareThemes, themesResult, validateCaseSummary, validateThemes } from './ai-insights';
import { describeResult } from './ai-activity';

const c = { reference: 'RDR-2026-000007', complainant_name: 'Oliver Bennett', status: 'under_investigation', category: 'fees_and_charges', product: 'card', country_code: 'GB', received_at: '2026-12-01T09:00:00Z', final_due: '2026-12-22', extended_due: '2027-01-26', holding_sent_at: null, summary: 'Oliver was charged twice, call 07700 900123', desired_outcome: 'Refund', outcome: null, vulnerable: true, redress_amount: null, redress_currency: null };

describe('AI case summary', () => {
  it('hides the customer and identifiers and keeps only text, dates and status moves', () => {
    const p = prepareCaseSummary(c, [
      { kind: 'note', created_at: '2026-12-02T10:00:00Z', detail: { text: 'Spoke to Mr Bennett, email o.b@example.com' } },
      { kind: 'status', created_at: '2026-12-03T10:00:00Z', detail: { before: 'acknowledged', after: 'under_investigation' } },
    ], [{ kind: 'acknowledgement', status: 'sent', sent_at: '2026-12-01T12:00:00Z', subject: 'Your complaint', body: 'Dear Oliver Bennett' }, { kind: 'final_response', status: 'superseded', sent_at: null, subject: null, body: 'x' }]);
    const json = JSON.stringify(p.input);
    expect(json).not.toMatch(/Oliver|Bennett|example\.com|07700/);
    expect(p.input.timeline).toEqual(['2026-12-02 note: Spoke to Mr [CUSTOMER], email [EMAIL]', '2026-12-03 status acknowledged → under_investigation']);
    expect(p.input.letters).toHaveLength(1);
    expect(p.input.case).toMatchObject({ vulnerable_customer: true, final_response_due: '2026-12-22', complaint: '[CUSTOMER] was charged twice, call [PHONE]' });
    expect(p.redactions).toBe(2);
  });
  it('validates the answer and logs counts only', () => {
    const s = validateCaseSummary({ about: 'Double charge.', done: ['Acknowledged 01 Dec'], outstanding: ['Decide refund', 'Final response'], watch: [] });
    expect(caseSummaryResult(s)).toEqual({ done: 1, outstanding: 2, watch: 0 });
    expect(() => validateCaseSummary({ about: 'x', done: [], outstanding: [] })).toThrow();
  });
  it('trims an over-long summary instead of failing (long ombudsman cases)', () => {
    const lines = (n: number) => Array.from({ length: n }, (_, i) => `step ${i + 1}`);
    const r = validateCaseSummary({ about: 'a'.repeat(900), done: lines(14), outstanding: [...lines(9), ''], watch: lines(6) });
    expect(r.about.length).toBe(500);
    expect([r.done.length, r.outstanding.length, r.watch.length]).toEqual([8, 6, 4]);
    expect(describeResult({ feature: 'case_summary', status: 'ok', result: { done: 1, outstanding: 2, watch: 0 } })).toBe('1 done, 2 outstanding, 0 to watch');
  });
});

describe('AI complaint themes', () => {
  const rows = ['A', 'B', 'C', 'D'].map((x, i) => ({ id: `id-${x}`, reference: `R-${x}`, complainant_name: `Ann ${x}nderson`, category: 'fees_and_charges', product: 'card', outcome: null, root_cause_id: i ? null : 'rc', summary: `Ann ${x}nderson charged a fee` }));
  it('sends redacted summaries, with root cause names', () => {
    const p = prepareThemes(rows, id => (id === 'rc' ? 'Pricing error' : null));
    expect(p.items[0]).toEqual({ ref: 'R-A', category: 'fees_and_charges', product: 'card', root_cause: 'Pricing error', outcome: null, text: '[CUSTOMER] charged a fee' });
    expect(p.capped).toBe(false);
  });
  it('keeps only references that were sent, drops themes under 2, largest first', () => {
    const sent = prepareThemes(rows, () => null).items;
    const r = validateThemes({ overview: 'Fees.', themes: [
      { title: 'One-off', description: 'x', references: ['R-A', 'R-ZZ'], suggested_action: '' },
      { title: 'Card fee', description: 'Same fee', references: ['R-B', 'R-C', 'R-B'], suggested_action: 'Check the fee table' },
      { title: 'Wider', description: 'All', references: ['R-A', 'R-B', 'R-C', 'R-D'], suggested_action: '' },
    ] }, sent, ref => rows.find(x => x.reference === ref)?.id, false);
    expect(r.themes.map(t => [t.title, t.references, t.ids.length])).toEqual([['Wider', ['R-A', 'R-B', 'R-C', 'R-D'], 4], ['Card fee', ['R-B', 'R-C'], 2]]);
    expect(themesResult(r)).toEqual({ complaints: 4, themes: 2, sizes: [4, 2] });
    expect(describeResult({ feature: 'themes', status: 'ok', result: { themes: 2, complaints: 4 } })).toBe('2 themes in 4 complaints');
  });
});
describe('AI case summary input', () => {
  it('leaves AI events out and labels the extended deadline by whether it applies', () => {
    const base = { reference: 'R', complainant_name: 'A B', status: 'acknowledged', category: null, product: null, country_code: 'IE', received_at: null, final_due: '2026-12-18', extended_due: '2027-01-20', holding_sent_at: null, summary: '', desired_outcome: '', outcome: null, vulnerable: false, redress_amount: null, redress_currency: null };
    const p = prepareCaseSummary(base, [{ kind: 'ai_letter_check', created_at: '2026-12-08T00:00:00Z', detail: {} }, { kind: 'created', created_at: '2026-12-01T00:00:00Z', detail: {} }], []);
    expect(p.input.timeline).toEqual(['2026-12-01 created']);
    expect(p.input.case).toMatchObject({ extended_deadline_only_if_a_holding_letter_is_sent: '2027-01-20' });
    expect(prepareCaseSummary({ ...base, holding_sent_at: '2026-12-10T00:00:00Z' }, [], []).input.case).toMatchObject({ extended_deadline_in_force: '2027-01-20' });
  });
});
