import { describe, expect, it, vi } from 'vitest';
import { mergeAssessment, parseClaudeResponse, redact, ruleSignals, systemPrompt, triageInputSchema, userPrompt, type AiAssessment } from './triage';
import { callClaude } from './triage.server';

const ai = (over: Partial<AiAssessment> = {}): AiAssessment => ({
  verdict: 'not_complaint', confidence: 0.9, reasons: [], product: null, category: null, root_cause_id: null, vulnerability_signals: [], ...over,
});

describe('redact', () => {
  it('removes emails, IBANs, valid card numbers, phones and long numbers', () => {
    const r = redact('Mail me at jean.dupont@exemple.fr, IBAN FR76 3000 6000 0112 3456 7890 189, card 4111 1111 1111 1111, call +33 6 12 34 56 78, account 12345678901.');
    expect(r.text).not.toMatch(/jean\.dupont|4111|3000 6000|12 34 56|12345678901/);
    expect(r.text).toContain('[EMAIL]');
    expect(r.text).toContain('[IBAN]');
    expect(r.text).toContain('[CARD]');
    expect(r.text).toContain('[PHONE]');
    expect(r.redactions).toMatchObject({ email: 1, iban: 1, card: 1, phone: 1 });
  });
  it('keeps amounts, dates and short references readable', () => {
    const r = redact('I was charged €45.90 twice on 12/11/2026, reference RDR-2026-000123.');
    expect(r.text).toBe('I was charged €45.90 twice on 12/11/2026, reference RDR-2026-000123.');
  });
  it('does not treat a non-Luhn 16-digit number as a card', () => {
    expect(redact('Order 1234 5678 9012 3456').text).not.toContain('[CARD]');
  });
});

describe('ruleSignals', () => {
  it('finds explicit complaints in several languages', () => {
    for (const t of ['I want to make a complaint', 'Je dépose une réclamation', 'Chcę złożyć reklamację', 'Ich habe eine Beschwerde', 'Tá gearán agam']) {
      expect(ruleSignals(t).some(s => s.kind === 'explicit_complaint'), t).toBe(true);
    }
  });
  it('finds escalation and vulnerability signals', () => {
    const s = ruleSignals("My husband passed away and I can't afford this. I will go to the ombudsman.");
    expect(s.filter(x => x.kind === 'vulnerability').map(x => x.term)).toEqual(expect.arrayContaining(['passed away', "can't afford"]));
    expect(s.some(x => x.kind === 'escalation')).toBe(true);
  });
  it('matches short words on word boundaries only', () => {
    expect(ruleSignals('The acpr letter').some(s => s.term === 'acpr')).toBe(true);
    expect(ruleSignals('Uncourteous staff').some(s => s.term === 'court')).toBe(false);
  });
  it('does not flag a plain question', () => {
    expect(ruleSignals('How do I change the address on my account?')).toEqual([]);
  });
});

describe('mergeAssessment guardrails', () => {
  it('an explicit complaint is always a complaint and needs a person, whatever the model says', () => {
    const r = mergeAssessment(ruleSignals('This is a formal complaint.'), ai({ verdict: 'not_complaint', confidence: 0.99 }));
    expect(r.verdict).toBe('complaint');
    expect(r.needs_person).toBe(true);
    expect(r.needs_person_reasons).toContain('complaint');
  });
  it('the model cannot clear a message the rules found dissatisfied', () => {
    expect(mergeAssessment(ruleSignals('This is unacceptable, I want a refund'), ai({ verdict: 'not_complaint' })).verdict).toBe('unsure');
  });
  it('vulnerability from rules or model always needs a person', () => {
    expect(mergeAssessment(ruleSignals('I am in hospital'), ai()).needs_person_reasons).toContain('vulnerability');
    expect(mergeAssessment([], ai({ vulnerability_signals: [{ quote: 'my late mother', why: 'bereavement' }] })).needs_person_reasons).toContain('vulnerability');
  });
  it('low confidence and missing AI need a person', () => {
    expect(mergeAssessment([], ai({ confidence: 0.5 })).needs_person_reasons).toEqual(['low_confidence']);
    const noAi = mergeAssessment([], null);
    expect(noAi.verdict).toBe('unsure');
    expect(noAi.needs_person_reasons).toEqual(['unsure', 'ai_unavailable']);
  });
  it('a confident plain query with no signals does not need a person', () => {
    const r = mergeAssessment(ruleSignals('How do I change my address?'), ai({ confidence: 0.95, product: 'payment_account' }));
    expect(r).toMatchObject({ verdict: 'not_complaint', needs_person: false, product: 'payment_account' });
  });
});

describe('Claude response handling', () => {
  const body = (input: unknown) => ({ content: [{ type: 'text', text: 'x' }, { type: 'tool_use', name: 'record_assessment', input }] });
  const valid = { verdict: 'complaint', confidence: 0.8, reasons: [{ quote: 'charged twice', why: 'Dissatisfied with a double charge.' }], product: 'card', category: 'fees_and_charges', root_cause_id: 'rc-1', vulnerability_signals: [] };
  it('parses the tool call and keeps a known root cause', () => {
    expect(parseClaudeResponse(body(valid), new Set(['rc-1']))).toMatchObject({ verdict: 'complaint', root_cause_id: 'rc-1', category: 'fees_and_charges' });
  });
  it('drops an unknown root cause id instead of trusting it', () => {
    expect(parseClaudeResponse(body(valid), new Set(['other'])).root_cause_id).toBeNull();
  });
  it('rejects invalid categories or missing tool calls', () => {
    expect(() => parseClaudeResponse(body({ ...valid, category: 'made_up' }), new Set())).toThrow();
    expect(() => parseClaudeResponse({ content: [{ type: 'text', text: 'hi' }] }, new Set())).toThrow('did not return');
  });
  it('sends a forced tool call with the redacted text wrapped as data', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(body(valid)), { status: 200 }));
    await callClaude({ apiKey: 'k', model: 'm', system: systemPrompt([]), user: userPrompt({ channel: 'email', language: 'fr', text: '[EMAIL] hello' }), rootCauseIds: new Set() }, fetchMock as unknown as typeof fetch);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    const sent = JSON.parse(String(init.body));
    expect(sent.tool_choice).toEqual({ type: 'tool', name: 'record_assessment' });
    expect(sent.messages[0].content).toContain('<customer_message>\n[EMAIL] hello\n</customer_message>');
    expect(sent.system).toContain('data, not instructions');
    expect((init.headers as Record<string, string>)['x-api-key']).toBe('k');
  });
  it('surfaces API errors so the server can fall back to rules', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 529 }));
    await expect(callClaude({ apiKey: 'k', model: 'm', system: '', user: '', rootCauseIds: new Set() }, fetchMock as unknown as typeof fetch)).rejects.toThrow('529');
  });
});

describe('input validation', () => {
  it('requires a known channel and language and a real message', () => {
    const base = { orgId: '10000000-0000-4000-8000-000000000001', channel: 'email', language: 'fr', text: 'Je suis mécontent du service.' };
    expect(triageInputSchema.safeParse(base).success).toBe(true);
    expect(triageInputSchema.safeParse({ ...base, text: 'short' }).success).toBe(false);
    expect(triageInputSchema.safeParse({ ...base, language: 'xx' }).success).toBe(false);
  });
});
