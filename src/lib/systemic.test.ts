import { describe, expect, it } from 'vitest';
import { alertFigures, alertQueueSearch, alertSubject, canRunSystemic, canSeeSystemic, type SystemicAlert } from './systemic';

const base: SystemicAlert = { id: 'a', org_id: 'o', signal: 'category', category: 'fees_and_charges', product: 'card', root_cause: null, window_days: 14, complaints: 4, baseline: 0.5, window_from: '2026-11-25', window_to: '2026-12-08', first_detected: '', last_detected: '', decision: null, review_note: null, reviewed_by: null, reviewed_at: null };

describe('systemic-issue alerts', () => {
  it('words the alert', () => {
    expect(alertSubject(base)).toMatch(/^Fees and charges · /);
    expect(alertFigures(base)).toBe('4 complaints received in 14 days (usually 0.5)');
    expect(alertFigures({ ...base, baseline: 0 })).toBe('4 complaints received in 14 days (usually none)');
    expect(alertSubject({ ...base, signal: 'root_cause', category: null, product: null, root_cause: 'Incorrect fees applied' })).toBe('Root cause: Incorrect fees applied');
  });
  it('links to the complaints behind it', () => {
    expect(alertQueueSearch(base, {})).toEqual({ tab: 'all', category: 'fees_and_charges', product: 'card', received_from: '2026-11-25', received_to: '2026-12-08' });
    const rc = { ...base, signal: 'root_cause', category: null, product: null, root_cause: 'Other' };
    expect(alertQueueSearch(rc, { Other: 'rc-1' })).toEqual({ tab: 'all', root_cause: 'rc-1' });
    expect(alertQueueSearch(rc, {})).toBeNull();
  });
  it('Team Leads and Org Admins run and review; Compliance only reads', () => {
    expect(['org_admin', 'complaints_manager', 'agent', 'qa_reviewer', 'read_only'].map(r => [canRunSystemic(r), canSeeSystemic(r)])).toEqual([[true, true], [true, true], [false, false], [false, false], [false, true]]);
  });
});
