import { describe, expect, it } from 'vitest';
import { mediatorIssues, mediatorTemplateIssues, sentDateCounts, sentOnProblem } from './france';
import { adrReferralText } from './letters';

const ctx = { adrName: "Médiateur de l'ASF", adrContact: "75854 Paris Cedex 17", routeOpen: true };
const french = "Vous pouvez saisir gratuitement Médiateur de l'ASF dès à présent, dans un délai d’un an. Coordonnées : 75854 Paris Cedex 17.";

describe('France pack', () => {
  it('a French final response must give the mediator, how and when', () => {
    expect(mediatorIssues(french, ctx)).toEqual([]);
    expect(mediatorIssues('Nous ne pouvons pas y faire droit.', ctx).map(i => i.label)).toHaveLength(3);
    expect(mediatorIssues("Vous pouvez saisir Médiateur de l'ASF : 75854 Paris Cedex 17.", ctx).map(i => i.label)).toEqual(['Says when the customer can refer it (now, or two months after the first written complaint)']);
    expect(mediatorIssues('Anything', { ...ctx, routeOpen: false })).toEqual([]);
  });
  it('the English referral for France says when, and passes the check', () => {
    const text = adrReferralText(ctx.adrName, ctx.adrContact, 'FR');
    expect(text).toContain('now that you have our answer');
    expect(text).toContain('within one year');
    expect(mediatorIssues(text, ctx)).toEqual([]);
    expect(adrReferralText(ctx.adrName, ctx.adrContact)).not.toContain('one year');
  });
  it('template editor: French final templates need name, contact and timing', () => {
    expect(mediatorTemplateIssues('Saisir {adr_body_name} dès à présent : {adr_body_contact}.')).toEqual([]);
    expect(mediatorTemplateIssues('{adr_referral}')).toEqual([]);
    expect(mediatorTemplateIssues('Saisir {adr_body_name}.')).toHaveLength(2);
  });
  it('the sending date only moves French two-month deadlines, and must be on or before receipt', () => {
    expect(sentDateCounts('FR', 'calendar_months')).toBe(true);
    expect(sentDateCounts('FR', 'business_days')).toBe(false);
    expect(sentDateCounts('ES', 'calendar_months')).toBe(false);
    expect(sentOnProblem('', '2026-12-08')).toBeNull();
    expect(sentOnProblem('2026-12-03', '2026-12-08')).toBeNull();
    expect(sentOnProblem('2026-12-09', '2026-12-08')).toMatch(/after/);
    expect(sentOnProblem('2025-12-01', '2026-12-08')).toMatch(/year/);
  });
});
