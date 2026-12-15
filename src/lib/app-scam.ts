// UK APP scam reimbursement claims (0094). The database guard is authoritative; this mirrors it for the UI.
import { queryOptions } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';

export type AppScamClaim = Database['public']['Tables']['app_scam_claims']['Row'];
export const APP_CAP = 85000;
export const APP_MAX_EXCESS = 100;
export const REJECT_REASONS = {
  gross_negligence: 'Consumer standard of caution not met (gross negligence)',
  first_party_fraud: 'The customer was party to the fraud',
  out_of_scope: 'Out of scope (e.g. own account, crypto, not a Faster Payment or CHAPS)',
  late_claim: 'Claim made more than 13 months after the last payment',
  other: 'Other reason',
} as const;
export type RejectReason = keyof typeof REJECT_REASONS;

export const appClaimQuery = (org: string, complaint: string) => queryOptions({
  queryKey: ['app-scam-claim', org, complaint],
  queryFn: async () => {
    const { data, error } = await supabase.from('app_scam_claims').select('*').eq('org_id', org).eq('complaint_id', complaint).maybeSingle();
    if (error) throw error;
    return data;
  },
});

/** 13 months after the last scam payment (same calendar arithmetic as SQL's interval '13 months'). */
export function lateClaimFrom(lastPaymentOn: string) {
  const [y, m, d] = lastPaymentOn.split('-').map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1 + 13, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, last));
  return t.toISOString().slice(0, 10);
}

export function reimbursable(amountLost: number, excess: number) {
  return Math.max(0, Math.min(amountLost, APP_CAP) - excess);
}

export type ClaimState = { label: string; tone: 'success' | 'warning' | 'destructive' | 'muted' };
export function claimState(c: Pick<AppScamClaim, 'decision' | 'decided_on' | 'due_on' | 'final_due' | 'clock_stopped' | 'contribution_due' | 'contribution_received_on'>, today: string): ClaimState {
  const limit = c.clock_stopped ? c.final_due : c.due_on;
  if (c.decision === 'pending') {
    if (limit && today > limit) return { label: 'Decision overdue', tone: 'destructive' };
    if (limit && today === limit) return { label: 'Decision due today', tone: 'warning' };
    return { label: c.clock_stopped ? 'Clock stopped: gathering information' : 'Decision pending', tone: 'warning' };
  }
  const late = !!(c.decided_on && limit && c.decided_on > limit);
  if (c.decision === 'rejected') return { label: late ? 'Refused (late decision)' : 'Refused', tone: late ? 'destructive' : 'muted' };
  if (c.contribution_due && !c.contribution_received_on) return { label: late ? 'Reimbursed late · receiving firm\'s half outstanding' : 'Reimbursed · receiving firm\'s half outstanding', tone: late ? 'destructive' : 'warning' };
  return { label: late ? 'Reimbursed late' : 'Reimbursed on time', tone: late ? 'destructive' : 'success' };
}

/** Mirrors the guard's checks so the form can say what's missing before saving. */
export function claimProblem(v: { claimed_on: string; last_payment_on: string; amount_lost: number; excess: number; decision: string; decided_on: string; clock_stopped: boolean; stop_reason: string; reject_reason: string; reject_note: string }, ctx: { vulnerable: boolean; today: string; due_on?: string | null }): string | null {
  if (!v.claimed_on || !v.last_payment_on) return 'Enter the claim date and the date of the last scam payment.';
  if (v.claimed_on > ctx.today) return 'The claim date cannot be in the future.';
  if (v.last_payment_on > v.claimed_on) return 'The last scam payment must be on or before the claim date.';
  if (!(v.amount_lost > 0)) return 'Enter the amount lost.';
  if (v.excess < 0 || v.excess > APP_MAX_EXCESS) return 'The excess must be between £0 and £100.';
  if (ctx.vulnerable && v.excess > 0) return 'No excess can be deducted for a vulnerable customer.';
  if (v.clock_stopped && v.stop_reason.trim().length < 10) return 'Say why the clock was stopped.';
  if (v.decision !== 'pending') {
    if (!v.decided_on || v.decided_on < v.claimed_on || v.decided_on > ctx.today) return 'The decision date must be between the claim date and today.';
    if (ctx.due_on && v.decided_on > ctx.due_on && !v.clock_stopped) return 'A decision after 5 business days needs the clock to have been stopped.';
  }
  if (v.decision === 'rejected') {
    if (!v.reject_reason || v.reject_note.trim().length < 20) return 'Give the reason for refusing and explain it (at least 20 characters).';
    if (v.reject_reason === 'gross_negligence' && ctx.vulnerable) return 'The gross negligence exception does not apply to vulnerable customers.';
    if (v.reject_reason === 'late_claim' && v.claimed_on <= lateClaimFrom(v.last_payment_on)) return 'The claim was made within 13 months of the last scam payment.';
  }
  return null;
}
