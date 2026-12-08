// Payment disputes linked to complaints (upgrade 26, migration 0081).
//   Unauthorised payments: PSD2 art. 73(1) / UK PSRs 2017 reg. 76(2) — refund immediately and at the latest by
//   the end of the next business day after noting or being notified; the only exception is reasonable grounds
//   to suspect the payer's fraud, reported in writing to the national authority (UK: under POCA s.333A(2)).
//   CJEU C-70/25 (Oct 2026): gross negligence is no reason to delay the refund. The database computes refund_due.
//   Chargebacks: card-scheme disputes; scheme deadlines are entered as the scheme gives them.
import { queryOptions } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';

export type PaymentDispute = Database['public']['Tables']['payment_disputes']['Row'];
export const SCHEMES = { visa: 'Visa', mastercard: 'Mastercard', amex: 'American Express', other: 'Other scheme' } as const;
export const CHARGEBACK_STATUS = { open: 'Open', won: 'Won', lost: 'Lost', withdrawn: 'Withdrawn' } as const;

export type RefundState = { label: string; tone: 'success' | 'warning' | 'destructive' | 'muted'; late: boolean };
/** Where an unauthorised-payment refund stands against the end-of-next-business-day rule. Dates are YYYY-MM-DD. */
export function refundState(d: Pick<PaymentDispute, 'refund_due' | 'refunded_on' | 'withheld'>, today: string): RefundState {
  if (d.withheld) return { label: 'Refund withheld: suspected fraud reported', tone: 'warning', late: false };
  if (d.refunded_on) return d.refund_due && d.refunded_on > d.refund_due ? { label: 'Refunded late', tone: 'destructive', late: true } : { label: 'Refunded on time', tone: 'success', late: false };
  if (!d.refund_due) return { label: 'Refund due', tone: 'muted', late: false };
  if (d.refund_due < today) return { label: 'Refund overdue', tone: 'destructive', late: true };
  if (d.refund_due === today) return { label: 'Refund due today', tone: 'warning', late: false };
  return { label: 'Refund due', tone: 'warning', late: false };
}

/** Form check mirroring the table rules. */
export function disputeProblem(d: Partial<PaymentDispute> & { kind: string }): string | null {
  if (d.kind === 'unauthorised') {
    if (!d.notified_on) return 'Enter the date you noted or were told about the transaction.';
    if (d.refunded_on && d.refunded_on < d.notified_on) return 'The refund date cannot be before the notification date.';
    if (d.withheld) {
      if (d.refunded_on) return 'A refund that was paid cannot also be withheld.';
      if ((d.withheld_grounds ?? '').trim().length < 20) return 'Write the reasonable grounds for suspecting fraud (at least 20 characters).';
      if ((d.reported_to ?? '').trim().length < 2 || !d.reported_on) return 'Record who you reported the grounds to, in writing, and when.';
    }
    return null;
  }
  if (!d.scheme || !d.raised_on || !d.status) return 'Enter the scheme, the date raised and the status.';
  if (d.status !== 'open' && !d.outcome_on) return 'Enter the outcome date.';
  if (d.status === 'open' && d.outcome_on) return 'Clear the outcome date while the dispute is open.';
  return null;
}

export const disputesQuery = (orgId: string, caseId: string) => queryOptions({
  queryKey: ['disputes', orgId, caseId],
  queryFn: async () => {
    const { data, error } = await supabase.from('payment_disputes').select('*').eq('org_id', orgId).eq('complaint_id', caseId).order('created_at');
    if (error) throw error;
    return data;
  },
});

/** Firm-wide figures for Reports: refunds against the deadline and chargeback outcomes. */
export function disputeSummary(rows: Pick<PaymentDispute, 'kind' | 'refund_due' | 'refunded_on' | 'withheld' | 'scheme' | 'status'>[], today: string) {
  const unauth = rows.filter(r => r.kind === 'unauthorised');
  const states = unauth.map(r => refundState(r, today));
  const refunded = unauth.filter(r => r.refunded_on);
  const cb = rows.filter(r => r.kind === 'chargeback');
  return {
    unauthorised: unauth.length, refunded: refunded.length, onTime: states.filter(s => s.label === 'Refunded on time').length,
    late: states.filter(s => s.label === 'Refunded late').length, overdue: states.filter(s => s.label === 'Refund overdue').length,
    withheld: unauth.filter(r => r.withheld).length, pending: states.filter(s => s.label === 'Refund due' || s.label === 'Refund due today').length,
    chargebacks: Object.keys(SCHEMES).map(s => ({ scheme: s, label: SCHEMES[s as keyof typeof SCHEMES], ...Object.fromEntries(Object.keys(CHARGEBACK_STATUS).map(k => [k, cb.filter(r => r.scheme === s && r.status === k).length])) as Record<keyof typeof CHARGEBACK_STATUS, number> })).filter(r => r.open + r.won + r.lost + r.withdrawn > 0),
  };
}
