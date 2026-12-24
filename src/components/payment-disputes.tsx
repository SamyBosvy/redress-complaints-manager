import { DateInput } from '@/components/date-input';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { formatDay } from '@/lib/dates';
import { CHARGEBACK_STATUS, SCHEMES, disputeProblem, disputesQuery, refundState, type PaymentDispute } from '@/lib/disputes';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Textarea } from './ui/textarea';
import { Checkbox } from './ui/checkbox';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { AccessibleField } from './accessible-field';

const TONE = { success: 'text-success', warning: 'text-warning', destructive: 'text-destructive', muted: 'text-muted-foreground' } as const;
// "EUR 2,300.00": thousands separators so large amounts read at a glance.
const money = (d: Pick<PaymentDispute, 'amount' | 'currency'>) => d.amount == null ? '' : `${d.currency ?? ''} ${Number(d.amount).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`.trim();

/** Case page: the unauthorised-payment refund (end of next business day) and any chargebacks. */
export function PaymentDisputes({ orgId, caseId, today, currency, canEdit, suggestUnauthorised }: { orgId: string; caseId: string; today: string; currency: string; canEdit: boolean; suggestUnauthorised: boolean }) {
  const q = useQuery(disputesQuery(orgId, caseId));
  const [editing, setEditing] = useState<PaymentDispute | { kind: 'unauthorised' | 'chargeback' } | null>(null);
  const rows = q.data ?? [];
  const unauth = rows.find(r => r.kind === 'unauthorised');
  return <div className="space-y-3 text-sm">
    {unauth ? (() => { const s = refundState(unauth, today); return <div className="rounded-md border p-3">
      <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-medium">Unauthorised payment {money(unauth)}</p><p className={`font-medium ${TONE[s.tone]}`}>{s.label}</p></div>{canEdit && <Button size="sm" variant="outline" onClick={() => setEditing(unauth)}>Update</Button>}</div>
      <dl className="mt-2 grid grid-cols-2 gap-1 tabular">
        <dt className="text-muted-foreground">Noted or told on</dt><dd>{formatDay(unauth.notified_on!)}</dd>
        <dt className="text-muted-foreground">Refund due by</dt><dd>{unauth.refund_due ? formatDay(unauth.refund_due) : '–'}</dd>
        {unauth.refunded_on && <><dt className="text-muted-foreground">Refunded</dt><dd>{formatDay(unauth.refunded_on)}{unauth.refund_amount != null ? ` · ${Number(unauth.refund_amount).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : ''}</dd></>}
        {unauth.withheld && <><dt className="text-muted-foreground">Reported to</dt><dd>{unauth.reported_to} · {unauth.reported_on ? formatDay(unauth.reported_on) : ''}</dd></>}
      </dl>
      {unauth.withheld && <p className="mt-1 text-xs">Grounds: {unauth.withheld_grounds}</p>}
      <p className="mt-2 text-xs text-muted-foreground">PSD2 art. 73 / PSRs reg. 76: refund by the end of the next business day; only reasonable grounds to suspect the customer's fraud, reported in writing, allow waiting.</p>
    </div>; })() : canEdit && <div className="flex flex-wrap items-center gap-2"><Button size="sm" variant={suggestUnauthorised ? 'default' : 'outline'} onClick={() => setEditing({ kind: 'unauthorised' })}>Record unauthorised payment</Button>{suggestUnauthorised && <span className="text-xs text-muted-foreground">Starts the end-of-next-business-day refund clock.</span>}</div>}
    {rows.filter(r => r.kind === 'chargeback').map(r => <div key={r.id} className="rounded-md border p-3">
      <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-medium">{SCHEMES[r.scheme as keyof typeof SCHEMES] ?? r.scheme} chargeback {r.dispute_ref ?? ''} {money(r)}</p><p>{CHARGEBACK_STATUS[r.status as keyof typeof CHARGEBACK_STATUS] ?? r.status}{r.reason_code ? ` · reason ${r.reason_code}` : ''}</p></div>{canEdit && <Button size="sm" variant="outline" onClick={() => setEditing(r)}>Update</Button>}</div>
      <p className="mt-1 text-xs tabular text-muted-foreground">Raised {formatDay(r.raised_on!)}{r.scheme_deadline ? ` · scheme deadline ${formatDay(r.scheme_deadline)}` : ''}{r.outcome_on ? ` · decided ${formatDay(r.outcome_on)}` : ''}</p>
      {r.status === 'open' && r.scheme_deadline && r.scheme_deadline <= today && <p className="text-xs font-medium text-destructive">The scheme deadline is today or has passed.</p>}
      {r.note && <p className="mt-1 text-xs">{r.note}</p>}
    </div>)}
    {canEdit && <Button size="sm" variant="outline" onClick={() => setEditing({ kind: 'chargeback' })}>Add chargeback</Button>}
    {rows.length === 0 && <p className={`text-muted-foreground ${canEdit ? 'hidden print:block' : ''}`}>None recorded.</p>}
    {editing && <DisputeDialog orgId={orgId} caseId={caseId} currency={currency} dispute={editing} onClose={() => setEditing(null)} />}
  </div>;
}

function DisputeDialog({ orgId, caseId, currency, dispute, onClose }: { orgId: string; caseId: string; currency: string; dispute: PaymentDispute | { kind: 'unauthorised' | 'chargeback' }; onClose: () => void }) {
  const qc = useQueryClient();
  const existing = 'id' in dispute ? dispute : null;
  const [v, setV] = useState({ currency: existing?.currency ?? currency, amount: existing?.amount == null ? '' : String(existing.amount), transaction_date: existing?.transaction_date ?? '', notified_on: existing?.notified_on ?? '', refunded_on: existing?.refunded_on ?? '', refund_amount: existing?.refund_amount == null ? '' : String(existing.refund_amount), withheld: existing?.withheld ?? false, withheld_grounds: existing?.withheld_grounds ?? '', reported_to: existing?.reported_to ?? '', reported_on: existing?.reported_on ?? '', scheme: existing?.scheme ?? 'visa', dispute_ref: existing?.dispute_ref ?? '', reason_code: existing?.reason_code ?? '', raised_on: existing?.raised_on ?? '', scheme_deadline: existing?.scheme_deadline ?? '', status: existing?.status ?? 'open', outcome_on: existing?.outcome_on ?? '', note: existing?.note ?? '' });
  const [busy, setBusy] = useState(false);
  const unauth = dispute.kind === 'unauthorised';
  const n = (x: string) => x === '' ? null : Number(x);
  const d = (x: string) => x || null;
  const values = unauth
    ? { kind: 'unauthorised', currency: v.currency || null, amount: n(v.amount), transaction_date: d(v.transaction_date), notified_on: d(v.notified_on), refunded_on: v.withheld ? null : d(v.refunded_on), refund_amount: v.withheld ? null : n(v.refund_amount), withheld: v.withheld, withheld_grounds: v.withheld ? v.withheld_grounds.trim() : null, reported_to: v.withheld ? v.reported_to.trim() : null, reported_on: v.withheld ? d(v.reported_on) : null, note: v.note.trim() || null }
    : { kind: 'chargeback', currency: v.currency || null, amount: n(v.amount), transaction_date: d(v.transaction_date), scheme: v.scheme, dispute_ref: v.dispute_ref.trim() || null, reason_code: v.reason_code.trim() || null, raised_on: d(v.raised_on), scheme_deadline: d(v.scheme_deadline), status: v.status, outcome_on: v.status === 'open' ? null : d(v.outcome_on), note: v.note.trim() || null };
  const problem = disputeProblem(values);
  async function save() {
    if (problem) { toast.error(problem); return; }
    setBusy(true);
    const { error } = existing ? await supabase.from('payment_disputes').update(values).eq('id', existing.id).eq('org_id', orgId) : await supabase.from('payment_disputes').insert({ ...values, org_id: orgId, complaint_id: caseId });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    await qc.invalidateQueries({ queryKey: ['disputes', orgId, caseId] }); await qc.invalidateQueries({ queryKey: ['timeline'] });
    onClose();
  }
  const set = (k: keyof typeof v) => (x: string) => setV({ ...v, [k]: x });
  const date = (k: keyof typeof v, label: string) => <AccessibleField label={label}><DateInput value={String(v[k])} onChange={e => set(k)(e.target.value)} /></AccessibleField>;
  return <Dialog open onOpenChange={o => { if (!o && !busy) onClose(); }}><DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-xl">
    <DialogHeader><DialogTitle>{unauth ? 'Unauthorised payment' : 'Chargeback'}</DialogTitle></DialogHeader>
    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1"><div className="grid gap-3 sm:grid-cols-2">
      <AccessibleField label="Currency"><Input maxLength={3} value={v.currency} onChange={e => set('currency')(e.target.value.toUpperCase())} /></AccessibleField>
      <AccessibleField label="Amount"><Input type="number" min={0} step="0.01" value={v.amount} onChange={e => set('amount')(e.target.value)} /></AccessibleField>
      {date('transaction_date', 'Transaction date')}
      {unauth ? <>
        {date('notified_on', 'Date you noted it or were told')}
        <label className="flex items-center gap-2 sm:col-span-2"><Checkbox checked={v.withheld} onCheckedChange={x => setV({ ...v, withheld: !!x })} />Refund withheld: reasonable grounds to suspect the customer's fraud, reported in writing</label>
        {v.withheld ? <>
          <div className="sm:col-span-2"><AccessibleField label="Grounds for suspecting fraud"><Textarea maxLength={2000} value={v.withheld_grounds} onChange={e => set('withheld_grounds')(e.target.value)} /></AccessibleField></div>
          <AccessibleField label="Reported to (authority)"><Input maxLength={200} placeholder="e.g. Central Bank of Ireland; UK: NCA" value={v.reported_to} onChange={e => set('reported_to')(e.target.value)} /></AccessibleField>
          {date('reported_on', 'Reported on')}
        </> : <>{date('refunded_on', 'Refunded on')}<AccessibleField label="Amount refunded"><Input type="number" min={0} step="0.01" value={v.refund_amount} onChange={e => set('refund_amount')(e.target.value)} /></AccessibleField></>}
      </> : <>
        <AccessibleField label="Scheme"><Select value={v.scheme} onValueChange={set('scheme')}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{Object.entries(SCHEMES).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></AccessibleField>
        <AccessibleField label="Dispute reference"><Input maxLength={100} value={v.dispute_ref} onChange={e => set('dispute_ref')(e.target.value)} /></AccessibleField>
        <AccessibleField label="Reason code"><Input maxLength={50} value={v.reason_code} onChange={e => set('reason_code')(e.target.value)} /></AccessibleField>
        {date('raised_on', 'Raised on')}
        {date('scheme_deadline', 'Scheme deadline (from the scheme)')}
        <AccessibleField label="Status"><Select value={v.status} onValueChange={set('status')}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{Object.entries(CHARGEBACK_STATUS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></AccessibleField>
        {v.status !== 'open' && date('outcome_on', 'Decided on')}
      </>}
      <div className="sm:col-span-2"><AccessibleField label="Note"><Textarea maxLength={2000} value={v.note} onChange={e => set('note')(e.target.value)} /></AccessibleField></div>
    </div>
    {problem && <p role="status" className="text-sm text-warning">{problem}</p>}</div>
    <DialogFooter><Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button><Button onClick={() => void save()} disabled={busy || !!problem}>Save</Button></DialogFooter>
  </DialogContent></Dialog>;
}
