// Remediation programmes (upgrade 25, migration 0080). Put things right for every customer a root cause
// affected, complainant or not (DISP 1.3.3R; FCA "Good and poor practice on identifying and rectifying harm",
// 16 Mar 2026). The database enforces the rules (approval before starting, reasons for exclusions, at least
// two contact attempts before "unable to contact", nothing open at completion); this file mirrors and words them.
import { queryOptions } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';

export type Programme = Database['public']['Tables']['remediation_programmes']['Row'];
export type RemediationCustomer = Database['public']['Tables']['remediation_customers']['Row'];

export const PROGRAMME_STATUS = { planning: 'Planning', in_progress: 'In progress', complete: 'Complete' } as const;
export const CUSTOMER_STATUS = { identified: 'Identified', contacted: 'Contacted', paid: 'Paid', excluded: 'Excluded', unable_to_contact: 'Unable to contact' } as const;
export type CustomerStatus = keyof typeof CUSTOMER_STATUS;
export const APPROACH = { opt_out: 'We pay everyone in scope (opt-out)', opt_in: 'Customers must reply to claim (opt-in)' } as const;
export const REGULATOR_NOTICE = { undecided: 'Not decided yet', not_needed: 'Decided not to notify', notified: 'Regulator notified' } as const;

export const canManageRemediation = (role: string | null | undefined) => role === 'org_admin' || role === 'complaints_manager';
export const canSeeRemediation = (role: string | null | undefined) => canManageRemediation(role) || role === 'read_only';

/** What a customer row is missing for its status (mirrors the table checks). */
export function customerProblem(c: Pick<RemediationCustomer, 'status' | 'amount_paid' | 'paid_at' | 'note' | 'contact_attempts'>, programmeStatus: string): string | null {
  if ((c.status === 'contacted' || c.status === 'paid') && programmeStatus === 'planning') return 'Start the programme (after approval) before contacting or paying customers.';
  if (c.status === 'paid' && (c.amount_paid == null || !c.paid_at)) return 'Record the amount paid and the date.';
  if (c.status === 'excluded' && (c.note ?? '').trim().length < 10) return 'Say why this customer is excluded (at least 10 characters).';
  if (c.status === 'unable_to_contact' && (c.contact_attempts < 2 || (c.note ?? '').trim().length < 10)) return 'Record at least two contact attempts and what you tried.';
  return null;
}

export type Totals = { currency: string; owed: number; paid: number }[];
export type ProgrammeSummary = { total: number; byStatus: Record<CustomerStatus, number>; nonComplainants: number; totals: Totals; done: number; percentDone: number };
const cents = (n: number) => Math.round(n * 100) / 100;
export function summarise(rows: Pick<RemediationCustomer, 'status' | 'complained' | 'currency' | 'amount_owed' | 'amount_paid'>[]): ProgrammeSummary {
  const byStatus = Object.fromEntries(Object.keys(CUSTOMER_STATUS).map(k => [k, 0])) as Record<CustomerStatus, number>;
  const money = new Map<string, { owed: number; paid: number }>();
  for (const r of rows) {
    byStatus[r.status as CustomerStatus] = (byStatus[r.status as CustomerStatus] ?? 0) + 1;
    const m = money.get(r.currency) ?? { owed: 0, paid: 0 };
    if (r.status !== 'excluded') m.owed += Number(r.amount_owed);
    if (r.status === 'paid') m.paid += Number(r.amount_paid ?? 0);
    money.set(r.currency, m);
  }
  const done = byStatus.paid + byStatus.excluded + byStatus.unable_to_contact;
  return {
    total: rows.length, byStatus, nonComplainants: rows.filter(r => !r.complained).length, done,
    percentDone: rows.length ? Math.round((done / rows.length) * 100) : 0,
    totals: [...money.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([currency, m]) => ({ currency, owed: cents(m.owed), paid: cents(m.paid) })),
  };
}

/** What still blocks completion (mirrors remediation_programme_guard). */
export function completionProblems(p: Pick<Programme, 'approved_at' | 'regulator_notice'>, rows: Pick<RemediationCustomer, 'status'>[]): string[] {
  const out: string[] = [];
  if (!p.approved_at) out.push('Record the approval of the scope and approach.');
  if (p.regulator_notice === 'undecided') out.push('Record whether the regulator was told.');
  const open = rows.filter(r => r.status === 'identified' || r.status === 'contacted').length;
  if (open) out.push(`${open} ${open === 1 ? 'customer is' : 'customers are'} still identified or contacted.`);
  return out;
}

export function remediationCsvRows(p: Programme, rows: RemediationCustomer[], firm: string): (string | number)[][] {
  const s = summarise(rows);
  return [
    ['Remediation programme'], ['Firm', firm], ['Title', p.title], ['Status', PROGRAMME_STATUS[p.status as keyof typeof PROGRAMME_STATUS] ?? p.status], ['Cause', p.cause], ['Scope', p.scope ?? ''],
    ['Approach', APPROACH[p.approach as keyof typeof APPROACH] ?? p.approach], ['Approval', p.approval_note ?? 'Not approved yet', p.approved_at ?? ''],
    ['Regulator', REGULATOR_NOTICE[p.regulator_notice as keyof typeof REGULATOR_NOTICE] ?? p.regulator_notice, p.regulator_note ?? ''], [],
    ['Customers', s.total], ['Did not complain', s.nonComplainants], ...Object.entries(CUSTOMER_STATUS).map(([k, l]) => [l, s.byStatus[k as CustomerStatus]]),
    ...s.totals.map(t => [`Owed (${t.currency})`, t.owed, `Paid (${t.currency})`, t.paid]), [],
    ['Customer', 'Customer ID', 'Complained', 'Currency', 'Owed', 'Status', 'Contact attempts', 'Paid', 'Paid on', 'Note'],
    ...rows.map(r => [r.customer_name, r.customer_ref ?? '', r.complained ? 'Yes' : 'No', r.currency, Number(r.amount_owed), CUSTOMER_STATUS[r.status as CustomerStatus] ?? r.status, r.contact_attempts, r.amount_paid == null ? '' : Number(r.amount_paid), r.paid_at ?? '', r.note ?? '']),
  ];
}

export const programmesQuery = (orgId: string) => queryOptions({
  queryKey: ['remediation', orgId],
  queryFn: async () => {
    const [p, c] = await Promise.all([
      supabase.from('remediation_programmes').select('*').eq('org_id', orgId).order('created_at', { ascending: false }),
      supabase.from('remediation_customers').select('programme_id,status,complained,currency,amount_owed,amount_paid').eq('org_id', orgId).limit(10000),
    ]);
    if (p.error) throw p.error;
    if (c.error) throw c.error;
    return p.data.map(prog => ({ ...prog, summary: summarise(c.data.filter(r => r.programme_id === prog.id)) }));
  },
});
export const programmeQuery = (orgId: string, id: string) => queryOptions({
  queryKey: ['remediation', orgId, id],
  queryFn: async () => {
    const [p, c] = await Promise.all([
      supabase.from('remediation_programmes').select('*').eq('org_id', orgId).eq('id', id).maybeSingle(),
      supabase.from('remediation_customers').select('*').eq('org_id', orgId).eq('programme_id', id).order('customer_name'),
    ]);
    if (p.error) throw p.error;
    if (c.error) throw c.error;
    return p.data ? { programme: p.data, customers: c.data } : null;
  },
});

/** Payment instruction file for finance: customers still owed money (identified or contacted, not excluded or paid). */
export function paymentFileRows(p: Pick<Programme, 'title'>, rows: Pick<RemediationCustomer, 'customer_name' | 'customer_ref' | 'currency' | 'amount_owed' | 'amount_paid' | 'status'>[]): (string | number)[][] {
  const due = rows.filter(r => (r.status === 'identified' || r.status === 'contacted') && Number(r.amount_owed) - Number(r.amount_paid ?? 0) > 0);
  return [['Programme', 'Customer', 'Customer reference', 'Currency', 'Amount to pay', 'Status'],
    ...due.map(r => [p.title, r.customer_name, r.customer_ref ?? '', r.currency, Math.round((Number(r.amount_owed) - Number(r.amount_paid ?? 0)) * 100) / 100, r.status === 'contacted' ? 'Contacted' : 'Identified'])];
}

/** Plain-English letter text for one customer, for a mail-merge or the firm's letter system. */
export function remediationLetter(p: Pick<Programme, 'title' | 'cause'>, r: Pick<RemediationCustomer, 'customer_name' | 'currency' | 'amount_owed'>, firm: string) {
  const amount = `${r.currency} ${Number(r.amount_owed).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return `Dear ${r.customer_name},\n\nWe have found a problem that affected your account: ${p.cause}\n\nWe are sorry. We owe you ${amount}, and we will pay it to you without you needing to do anything. If you would rather we paid it another way, or if you think we have the amount wrong, please contact us.\n\nYou do not need to make a complaint to receive this payment.\n\nYours sincerely,\n${firm}`;
}
