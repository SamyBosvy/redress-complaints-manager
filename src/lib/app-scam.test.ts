import { describe, expect, it } from 'vitest';
import { claimProblem, claimState, lateClaimFrom, reimbursable } from './app-scam';

const base = { claimed_on: '2026-12-01', last_payment_on: '2026-11-30', amount_lost: 1000, excess: 100, decision: 'pending', decided_on: '', clock_stopped: false, stop_reason: '', reject_reason: '', reject_note: '' };
const ctx = { vulnerable: false, today: '2026-12-15', due_on: '2026-12-08' };

describe('APP scam claims', () => {
  it('caps at £85,000 and takes off the excess', () => {
    expect(reimbursable(1000, 100)).toBe(900);
    expect(reimbursable(90000, 100)).toBe(84900);
    expect(reimbursable(80, 100)).toBe(0);
  });
  it('works out 13 months after the last payment, clamping month ends', () => {
    expect(lateClaimFrom('2025-11-30')).toBe('2026-12-30');
    expect(lateClaimFrom('2025-01-31')).toBe('2026-02-28');
  });
  it('mirrors the guard', () => {
    expect(claimProblem(base, ctx)).toBeNull();
    expect(claimProblem(base, { ...ctx, vulnerable: true })).toMatch(/vulnerable/);
    expect(claimProblem({ ...base, decision: 'reimbursed', decided_on: '2026-12-10' }, ctx)).toMatch(/stopped/);
    expect(claimProblem({ ...base, decision: 'rejected', decided_on: '2026-12-05', reject_reason: 'gross_negligence', reject_note: 'Ignored three clear warnings in the app.' }, { ...ctx, vulnerable: true, })).toMatch(/vulnerable/);
    expect(claimProblem({ ...base, excess: 0, decision: 'rejected', decided_on: '2026-12-05', reject_reason: 'late_claim', reject_note: 'Claim made long after the payment.' }, ctx)).toMatch(/within 13 months/);
  });
  it('labels the claim state', () => {
    const c = { decision: 'pending', decided_on: null, due_on: '2026-12-08', final_due: '2027-01-26', clock_stopped: false, contribution_due: null, contribution_received_on: null };
    expect(claimState(c, '2026-12-09')).toEqual({ label: 'Decision overdue', tone: 'destructive' });
    expect(claimState({ ...c, clock_stopped: true }, '2026-12-09').tone).toBe('warning');
    expect(claimState({ ...c, decision: 'reimbursed', decided_on: '2026-12-05', contribution_due: 450 }, '2026-12-09').label).toMatch(/half outstanding/);
    expect(claimState({ ...c, decision: 'reimbursed', decided_on: '2026-12-05', contribution_due: 450, contribution_received_on: '2026-12-07' }, '2026-12-09')).toEqual({ label: 'Reimbursed on time', tone: 'success' });
  });
});
