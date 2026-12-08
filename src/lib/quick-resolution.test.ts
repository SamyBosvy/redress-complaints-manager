import { describe, expect, it } from 'vitest';
import { acceptanceIssue, quickClose, quickLane, utcDay } from './quick-resolution';
import { composerGroups, needsAdrBlock, statusAfterLetter } from './letters';

describe('fast resolution lane', () => {
  it('exists only for the UK (3 business days, letter) and Ireland (5 working days, no letter)', () => {
    expect(quickLane('GB')).toMatchObject({ days: 3, letter: true });
    expect(quickLane('IE')).toMatchObject({ days: 5, letter: false });
    for (const cc of ['FR', 'ES', 'PL', 'NL', 'DE', null, undefined]) expect(quickLane(cc)).toBeNull();
  });
  it('checks the acceptance against receipt, now and the window, and needs a note', () => {
    const now = new Date('2026-12-10T12:00:00Z');
    const rcv = '2026-12-07T09:00:00Z';
    const note = 'Accepted the refund on the phone.';
    expect(acceptanceIssue('2026-12-08T10:00:00Z', note, rcv, '2026-12-10', now)).toBeNull();
    expect(acceptanceIssue('2026-12-10T23:30:00Z', note, rcv, '2026-12-10', now)).toMatch(/between receipt and now/);
    expect(acceptanceIssue('2026-12-06T10:00:00Z', note, rcv, '2026-12-10', now)).toMatch(/between receipt and now/);
    expect(acceptanceIssue('2026-12-09T10:00:00Z', note, rcv, '2026-12-08', now)).toMatch(/after the fast resolution window/);
    expect(acceptanceIssue('2026-12-08T10:00:00Z', 'ok', rcv, '2026-12-10', now)).toMatch(/at least 10/);
    expect(acceptanceIssue('2026-12-08T10:00:00Z', note, rcv, null, now)).toMatch(/UK and Irish/);
    expect(acceptanceIssue('nope', note, rcv, '2026-12-10', now)).toMatch(/Enter when/);
    expect(utcDay('2026-12-08T23:59:59Z')).toBe('2026-12-08');
  });
  it('tells the close checklist what replaces the final response', () => {
    expect(quickClose({ country_code: 'GB', quick_resolution: false }, [])).toBeNull();
    expect(quickClose({ country_code: 'FR', quick_resolution: true }, [])).toBeNull();
    expect(quickClose({ country_code: 'GB', quick_resolution: true }, [])).toMatchObject({ evidenceSent: false, adrRequired: undefined });
    expect(quickClose({ country_code: 'GB', quick_resolution: true }, [{ kind: 'summary_resolution', status: 'sent' }])).toMatchObject({ evidenceSent: true });
    expect(quickClose({ country_code: 'IE', quick_resolution: true }, [])).toMatchObject({ evidenceSent: true, adrRequired: false });
  });
  it('offers the summary resolution letter only on UK cases, with the ombudsman block, and no status change', () => {
    const kinds = (cc?: string | null) => composerGroups([], cc)[0]!.options.map(o => o.value);
    expect(kinds('GB')).toContain('summary_resolution');
    expect(kinds('IE')).not.toContain('summary_resolution');
    expect(kinds(null)).not.toContain('summary_resolution');
    expect(kinds()).toContain('summary_resolution');
    expect(needsAdrBlock('summary_resolution')).toBe(true);
    expect(statusAfterLetter('summary_resolution', 'received')).toBeNull();
  });
});

import { buildFcaReturn, fcaPeriods } from './fca-return';
import { workflowError } from './workflow';
describe('fast resolution in the UK return and error messages', () => {
  it('counts a complaint closed by a summary resolution as closed within 3 business days', () => {
    const [h1] = fcaPeriods('2027-09-15', new Set()).slice(-1);
    const base = { reference: 'RDR', status: 'closed', product: 'card', category: 'fees_and_charges', outcome: 'upheld', vulnerable: false, regulated: true, redress_amount: 5, redress_currency: 'GBP', goodwill_amount: null, goodwill_currency: null };
    const r = buildFcaReturn({ rows: [{ ...base, id: 'q', received_at: '2027-02-01T10:00:00Z', closed_at: '2027-02-02T10:00:00Z', quick_resolution: true }], finals: [], adr: [], holidays: [] }, h1!, 'Europe/London');
    expect([r.closed, r.closedBySrc, r.timeliness[0]!.count, r.redress.total]).toEqual([1, 1, 1, 5]);
  });
  it('explains the fast-lane refusals in plain words', () => {
    expect(workflowError("A summary resolution communication needs a UK complaint with the customer's acceptance recorded")).toMatch(/Resolved quickly/);
    expect(workflowError('Send the summary resolution communication before closing')).toMatch(/summary resolution communication before closing/);
    expect(workflowError("Record the customer's acceptance inside the fast resolution window before closing")).toMatch(/fast resolution window/);
  });
});
