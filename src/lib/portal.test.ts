import { describe, expect, it } from 'vitest';
import { PORTAL_TOKEN, messageProblem, portalStatus, portalUrl, portalViewSchema } from './portal';

describe('customer portal', () => {
  it('words each status for the customer and never mentions QA', () => {
    expect(portalStatus({ status: 'investigating' })).toMatchObject({ step: 1, label: 'Looking into it' });
    expect(portalStatus({ status: 'ombudsman' }).label).toBe('With the ombudsman');
    for (const s of ['received', 'investigating', 'answered', 'closed', 'ombudsman'] as const) expect(JSON.stringify(portalStatus({ status: s }))).not.toMatch(/QA|quality/i);
  });
  it('validates tokens, messages and the view', () => {
    expect(PORTAL_TOKEN.test('a'.repeat(64))).toBe(true);
    expect(PORTAL_TOKEN.test('A'.repeat(64))).toBe(false);
    expect(messageProblem('short')).toMatch(/10/);
    expect(messageProblem('x'.repeat(3001))).toMatch(/3,000/);
    expect(messageProblem('A proper message')).toBeNull();
    expect(portalUrl('https://x.test/', 'a'.repeat(64))).toBe(`https://x.test/status/${'a'.repeat(64)}`);
    expect(() => portalViewSchema.parse({ reference: 'R', firm: 'F', firm_email: null, procedure_url: null, status: 'pending_qa', open: true, received: '2026-12-01', due: null, demo: false, letters: [], messages: [] })).toThrow();
  });
});
