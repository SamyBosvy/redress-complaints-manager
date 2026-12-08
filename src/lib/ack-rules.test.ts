import { describe, expect, it } from 'vitest';
import { ACK_RULES, ackIssues, ackRegime, ackTemplateIssues } from './ack-rules';
import { MERGE_FIELDS, unknownPlaceholders } from './letters';
import { withoutAdrReferral } from './regulation';

const URL = 'https://firm.example/complaints';
const ctx = (country: string, extra: Partial<Parameters<typeof ackIssues>[1]> = {}) => ({ country, reference: 'RDR-2026-000041', dateReceived: '02 Dec 2026', finalDeadline: '23 Dec 2026', procedureUrl: URL, adrName: 'Financial Services and Pensions Ombudsman', adrContact: 'Lincoln House, Dublin 2', routeOpen: true, ...extra });
const full = `We received your complaint on 02 Dec 2026, reference RDR-2026-000041. Final response by 23 Dec 2026. Read our procedure at ${URL}. You can refer it to the Financial Services and Pensions Ombudsman at Lincoln House, Dublin 2.`;

describe('acknowledgement content by country', () => {
  it('covers the UK, Ireland, France and Spain; nothing invented elsewhere', () => {
    expect(Object.keys(ACK_RULES).sort()).toEqual(['ES', 'FR', 'GB', 'IE']);
    for (const cc of ['PL', 'NL', 'DE', null]) expect(ackRegime(cc)).toBeNull();
    expect(ackIssues('anything', ctx('PL'))).toEqual([]);
  });
  it('passes a complete letter everywhere', () => {
    for (const cc of ['GB', 'IE', 'FR', 'ES']) expect(ackIssues(full, ctx(cc))).toEqual([]);
  });
  it('UK: reassurance, final response date and procedure', () => {
    expect(ackIssues('Hello.', ctx('GB')).map(i => i.check)).toEqual(['received', 'deadline', 'procedure']);
    expect(ackIssues(full, ctx('GB', { procedureUrl: null }))[0]!.fix).toMatch(/Settings → Organisation/);
  });
  it('Ireland: procedure and ombudsman details, only while the route is open', () => {
    const noOmbudsman = full.replace(/You can refer.*$/, '');
    expect(ackIssues(noOmbudsman, ctx('IE')).map(i => i.check)).toEqual(['ombudsman']);
    expect(ackIssues(noOmbudsman, ctx('IE', { routeOpen: false }))).toEqual([]);
  });
  it('Spain: reference and deadline; France: procedure only', () => {
    expect(ackIssues('Hola.', ctx('ES')).map(i => i.check)).toEqual(['reference', 'filed', 'deadline']);
    expect(ackIssues('Bonjour.', ctx('FR')).map(i => i.check)).toEqual(['procedure']);
  });
  it('template editor reads placeholders', () => {
    const tpl = 'We received it on {date_received} ({reference}). By {final_deadline}. {complaints_procedure_url}. {adr_body_name} {adr_body_contact}';
    expect(ackTemplateIssues(tpl, ['GB', 'IE', 'FR', 'ES', 'PL'])).toEqual([]);
    expect(ackTemplateIssues('Dear {customer_name}', ['IE']).map(g => g.check)).toEqual(['procedure', 'ombudsman']);
    expect(MERGE_FIELDS).toContain('complaints_procedure_url');
    expect(unknownPlaceholders(tpl)).toEqual([]);
  });
  it('removes the ombudsman paragraph from a no-route acknowledgement without the final-response wording', () => {
    const t = 'Dear X,\n\nWe got it.\n\nYou can refer it to the {adr_body_name} at {adr_body_contact}.\n\nYours';
    expect(withoutAdrReferral(t, 'en', false).text).toBe('Dear X,\n\nWe got it.\n\nYours');
  });
});
