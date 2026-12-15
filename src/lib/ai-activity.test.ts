import { describe, expect, it } from 'vitest';
import { assessmentResult, describeResult, draftResult, redactionCount, summariseActivity, activityCsv } from './ai-activity';

const row = (feature: string, status: string, result: Record<string, unknown> = {}, duration_ms: number | null = null) => ({ feature, status, result: result as never, duration_ms });

describe('AI activity helpers', () => {
  it('logs codes and counts only, never reasons or quotes', () => {
    const r = assessmentResult({ verdict: 'complaint', confidence: 0.876, suggested_category: 'fees_and_charges', suggested_product: null, suggested_root_cause_id: 'x', vulnerability_signals: ['bereavement'], needs_person: true });
    expect(r).toEqual({ verdict: 'complaint', confidence: 0.88, category: 'fees_and_charges', root_cause_suggested: true, vulnerability_signals: 1, needs_person: true });
    expect(draftResult('Hello [CHECK: date] and [CHECK: fee]')).toEqual({ chars: 36, checks: 2 });
    expect(redactionCount({ EMAIL: 2, IBAN: 1 })).toBe(3);
  });
  it('describes rows for people', () => {
    expect(describeResult(row('triage_assessment', 'ok', { verdict: 'complaint', confidence: 0.9, category: 'fees_and_charges', vulnerability_signals: 1, needs_person: true }))).toBe('Complaint (90%) · Fees and charges · 1 vulnerability signal · needs a person');
    expect(describeResult(row('triage_assessment', 'demo_cap'))).toBe('Not run (demo allowance used)');
    expect(describeResult(row('reply_draft', 'ok', { chars: 420, checks: 1 }))).toBe('420 characters, 1 [CHECK] gap');
    expect(describeResult(row('human_review', 'recorded', { decision: 'logged', ai_verdict: 'complaint', agreed: true, category_kept: false }))).toBe('Staff logged as a complaint; AI said complaint (agreed) · category changed');
    expect(describeResult(row('human_review', 'recorded', { decision: 'not_complaint', ai_verdict: 'complaint', agreed: false }))).toBe('Staff marked not a complaint; AI said complaint (overruled)');
  });
  it('summarises calls, decisions and agreement (dismissals excluded)', () => {
    const s = summariseActivity([
      row('triage_assessment', 'ok', {}, 2000), row('triage_assessment', 'ok', {}, 3000), row('reply_draft', 'error'), row('triage_assessment', 'demo_cap'),
      row('human_review', 'recorded', { agreed: true }), row('human_review', 'recorded', { agreed: true }), row('human_review', 'recorded', { agreed: false }), row('human_review', 'recorded', { decision: 'dismissed' }),
    ]);
    expect(s).toEqual({ calls: 4, completed: 2, failed: 1, notRun: 1, decisions: 4, agreed: 2, overruled: 1, agreementRate: 66.7, avgMs: 2500 });
    expect(summariseActivity([]).agreementRate).toBeNull();
  });
  it('CSV is formula-safe and has a header', () => {
    const csv = activityCsv([{ id: 'l1', org_id: 'o', occurred_at: '2026-12-08T10:00:00Z', user_id: 'u', feature: 'reply_draft', triage_id: 't', complaint_id: null, model: 'm', prompt_sha256: null, input_sha256: null, input_chars: 10, redactions: 0, status: 'ok', duration_ms: 900, result: { chars: 10, checks: 0 } }], () => '=Evil');
    expect(csv.split('\n')[0]).toContain('Prompt SHA-256');
    expect(csv).not.toMatch(/,=Evil/);
  });
});
