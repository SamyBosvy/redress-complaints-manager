import { DateInput } from '@/components/date-input';
import { money } from '@/lib/format';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { membershipQuery, useMembership } from '@/lib/org';
import { pageHead } from '@/lib/settings';
import { formatDay } from '@/lib/dates';
import { downloadFile, toCsv } from '@/lib/csv';
import { APPROACH, CUSTOMER_STATUS, PROGRAMME_STATUS, REGULATOR_NOTICE, canManageRemediation, canSeeRemediation, completionProblems, customerProblem, programmeQuery, remediationCsvRows, paymentFileRows, remediationLetter, summarise, type CustomerStatus, type Programme, type RemediationCustomer } from '@/lib/remediation';
import { confirmAction } from '@/components/confirm-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { AccessibleField } from '@/components/accessible-field';

export const Route = createFileRoute('/_authenticated/app/remediation/$id')({
  staticData: { sitemap: false },
  head: () => pageHead('Remediation programme', 'Customers affected, contact and redress paid.'),
  loader: async ({ context, params }) => { const m = await context.queryClient.ensureQueryData(membershipQuery); if (m?.org && canSeeRemediation(m.role)) await context.queryClient.ensureQueryData(programmeQuery(m.org.id, params.id)); },
  component: ProgrammePage,
});

const errText = (e: unknown) => e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String(e.message) : 'Could not save.';

function ProgrammePage() {
  const m = useMembership();
  const { id } = Route.useParams();
  const q = useQuery({ ...programmeQuery(m?.org?.id ?? '', id), enabled: !!m?.org && canSeeRemediation(m.role) });
  if (!m?.org || !canSeeRemediation(m.role)) return <p>Remediation is available to Team Leads, Org Admins and Compliance.</p>;
  if (q.isPending) return <p role="status">Loading…</p>;
  if (!q.data) return <p>Programme not found. <Link to="/app/remediation" className="underline">All programmes</Link></p>;
  return <Detail orgId={m.org.id} firm={m.org.legal_name} currency={m.org.base_currency} manage={canManageRemediation(m.role)} programme={q.data.programme} customers={q.data.customers} />;
}

function Detail({ orgId, firm, currency, manage, programme: p, customers }: { orgId: string; firm: string; currency: string; manage: boolean; programme: Programme; customers: RemediationCustomer[] }) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ['remediation', orgId] });
  const s = summarise(customers);
  const editable = manage && p.status !== 'complete';
  const [approval, setApproval] = useState('');
  const [regNote, setRegNote] = useState(p.regulator_note ?? '');
  const [editing, setEditing] = useState<RemediationCustomer | 'new' | null>(null);
  async function update(patch: Partial<Programme>, ok: string) {
    const { error } = await supabase.from('remediation_programmes').update(patch).eq('id', p.id).eq('org_id', orgId);
    if (error) { toast.error(error.message); return; }
    await refresh(); toast.success(ok);
  }
  const blockers = completionProblems(p, customers);
  return <div className="mx-auto max-w-6xl space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><Link to="/app/remediation" className="text-sm text-muted-foreground underline-offset-2 hover:underline">Remediation</Link><h1 className="text-2xl font-semibold">{p.title}</h1></div>
      <div className="flex flex-wrap items-center gap-2"><Badge variant="outline">{PROGRAMME_STATUS[p.status as keyof typeof PROGRAMME_STATUS] ?? p.status}</Badge>
        <Button variant="outline" onClick={() => downloadFile(`remediation-${p.title.replace(/[^\w-]+/g, '-').slice(0, 40)}.csv`, toCsv(remediationCsvRows(p, customers, firm)))}><Download aria-hidden="true" className="h-4 w-4" />Export CSV</Button>
        <Button variant="outline" disabled={paymentFileRows(p, customers).length < 2} onClick={() => downloadFile(`payment-file-${p.title.replace(/[^\w-]+/g, '-').slice(0, 40)}.csv`, toCsv(paymentFileRows(p, customers)))}><Download aria-hidden="true" className="h-4 w-4" />Payment file</Button>
        <Button variant="outline" disabled={!customers.some(c => c.status === 'identified')} onClick={() => downloadFile(`letters-${p.title.replace(/[^\w-]+/g, '-').slice(0, 40)}.txt`, customers.filter(c => c.status === 'identified').map(c => remediationLetter(p, c, firm)).join('\n\n' + '-'.repeat(60) + '\n\n'), 'text/plain;charset=utf-8')}><Download aria-hidden="true" className="h-4 w-4" />Letters to send</Button></div>
    </div>

    <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">{([['Customers', s.total], ['Did not complain', s.nonComplainants], ['Paid', s.byStatus.paid], ['Excluded', s.byStatus.excluded], ['Unable to contact', s.byStatus.unable_to_contact], ['Dealt with', `${s.percentDone}%`]] as const).map(([k, v]) => <div key={k} className="rounded-md border p-3"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="mt-1 text-lg font-semibold tabular">{v}</dd></div>)}</dl>
    {s.totals.length > 0 && <p className="text-sm tabular">{s.totals.map(t => `${money(t.currency,t.paid)} paid of ${money(t.currency,t.owed)} owed`).join(' · ')} <span className="text-muted-foreground">(excluded customers not counted as owed)</span></p>}

    <section className="grid gap-4 lg:grid-cols-2">
      <div className="space-y-3 rounded-lg border bg-card p-4 text-sm">
        <h2 className="font-semibold">The programme</h2>
        <div><p className="text-xs text-muted-foreground">What went wrong</p><p className="whitespace-pre-wrap">{p.cause}</p></div>
        <div><p className="text-xs text-muted-foreground">Who is in scope</p><p className="whitespace-pre-wrap">{p.scope || 'Not written yet.'}</p></div>
        <div><p className="text-xs text-muted-foreground">How customers get redress</p><p>{APPROACH[p.approach as keyof typeof APPROACH] ?? p.approach}</p></div>
        {p.systemic_alert_id && <p className="text-xs text-muted-foreground">Started from a systemic-issue alert (Reports → Possible systemic issues).</p>}
      </div>
      <div className="space-y-4 rounded-lg border bg-card p-4 text-sm">
        <h2 className="font-semibold">Oversight</h2>
        {p.approved_at ? <div><p className="text-xs text-muted-foreground">Approval of scope, approach and customer communications · {formatDay(p.approved_at)}</p><p>{p.approval_note}</p></div>
          : editable ? <div className="space-y-2"><AccessibleField label="Who approved the scope, approach and customer communications, and when"><Textarea maxLength={2000} value={approval} onChange={e => setApproval(e.target.value)} placeholder="For example: Risk Committee, 3 December" /></AccessibleField>
            <Button size="sm" disabled={approval.trim().length < 10} onClick={() => void update({ approval_note: approval.trim(), approved_at: new Date().toISOString() }, 'Approval recorded.')}>Record approval</Button><p className="text-xs text-muted-foreground">Needed before customers are contacted or paid. Cannot be changed afterwards.</p></div>
          : <p>Not approved yet.</p>}
        <div className="space-y-2">
          <AccessibleField label="Telling the regulator"><Select value={p.regulator_notice} disabled={!editable} onValueChange={x => void update({ regulator_notice: x }, 'Saved.')}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{Object.entries(REGULATOR_NOTICE).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></AccessibleField>
          {editable ? <><AccessibleField label="Reason or reference"><Input maxLength={2000} value={regNote} onChange={e => setRegNote(e.target.value)} /></AccessibleField><Button size="sm" variant="outline" onClick={() => void update({ regulator_note: regNote.trim() || null }, 'Saved.')}>Save note</Button></> : p.regulator_note && <p>{p.regulator_note}</p>}
        </div>
        {editable && p.status === 'planning' && <Button disabled={!p.approved_at} onClick={() => void update({ status: 'in_progress' }, 'Programme started.')}>Start programme</Button>}
        {editable && p.status === 'in_progress' && <div className="space-y-1">{blockers.length > 0 && <ul className="list-disc pl-5 text-xs text-muted-foreground">{blockers.map(b => <li key={b}>{b}</li>)}</ul>}
          <Button disabled={blockers.length > 0} onClick={async () => { if (await confirmAction({ title: 'Complete this programme?', description: 'It will be locked as the record of what was done.', confirmLabel: 'Complete' })) await update({ status: 'complete' }, 'Programme completed.'); }}>Complete programme</Button></div>}
        {p.completed_at && <p className="text-xs text-muted-foreground">Completed {formatDay(p.completed_at)}.</p>}
      </div>
    </section>

    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2"><h2 className="font-semibold">Customers</h2>{editable && <Button size="sm" onClick={() => setEditing('new')}>Add a customer</Button>}</div>
      {customers.length === 0 ? <p className="text-sm text-muted-foreground">No customers yet. Add everyone in scope, including those who did not complain.</p> :
        <div className="table-scroll max-w-full overflow-x-auto rounded-md border"><table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground"><tr><th scope="col" className="px-3 py-2 font-medium">Customer</th><th scope="col" className="px-3 py-2 font-medium">Complained</th><th scope="col" className="px-3 py-2 text-right font-medium">Owed</th><th scope="col" className="px-3 py-2 font-medium">Status</th><th scope="col" className="px-3 py-2 text-right font-medium">Attempts</th><th scope="col" className="px-3 py-2 text-right font-medium">Paid</th><th scope="col" className="px-3 py-2 font-medium">Note</th>{editable && <th scope="col" className="px-3 py-2"><span className="sr-only">Actions</span></th>}</tr></thead>
          <tbody>{customers.map(c => <tr key={c.id} className="border-t align-top">
            <th scope="row" className="px-3 py-2 text-left font-normal">{c.complaint_id ? <Link to="/app/c/$id" params={{ id: c.complaint_id }} className="underline underline-offset-2">{c.customer_name}</Link> : c.customer_name}{c.customer_ref && <span className="block text-xs text-muted-foreground">{c.customer_ref}</span>}</th>
            <td className="px-3 py-2">{c.complained ? 'Yes' : 'No'}</td>
            <td className="whitespace-nowrap px-3 py-2 text-right">{money(c.currency, Number(c.amount_owed))}</td>
            <td className="px-3 py-2">{CUSTOMER_STATUS[c.status as CustomerStatus] ?? c.status}</td>
            <td className="px-3 py-2 text-right">{c.contact_attempts}</td>
            <td className="px-3 py-2 text-right">{c.amount_paid == null ? '–' : <><span className="block whitespace-nowrap">{money(c.currency, Number(c.amount_paid))}</span>{c.paid_at && <span className="block whitespace-nowrap text-xs text-muted-foreground">{formatDay(c.paid_at)}</span>}</>}</td>
            <td className="max-w-xs px-3 py-2 text-xs">{c.note}</td>
            {editable && <td className="px-3 py-2"><Button size="sm" variant="outline" onClick={() => setEditing(c)} aria-label={`Update ${c.customer_name}`}>Update</Button></td>}
          </tr>)}</tbody></table></div>}
    </section>
    {editing && <CustomerDialog orgId={orgId} programme={p} currency={currency} customer={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={refresh} />}
  </div>;
}

function CustomerDialog({ orgId, programme, currency, customer, onClose, onSaved }: { orgId: string; programme: Programme; currency: string; customer: RemediationCustomer | null; onClose: () => void; onSaved: () => Promise<unknown> }) {
  const [v, setV] = useState({ customer_name: customer?.customer_name ?? '', customer_ref: customer?.customer_ref ?? '', currency: customer?.currency ?? currency, amount_owed: String(customer?.amount_owed ?? ''), status: customer?.status ?? 'identified', contact_attempts: String(customer?.contact_attempts ?? 0), amount_paid: customer?.amount_paid == null ? '' : String(customer.amount_paid), paid_at: customer?.paid_at ?? '', note: customer?.note ?? '' });
  const [busy, setBusy] = useState(false);
  const row = { status: v.status, amount_paid: v.amount_paid === '' ? null : Number(v.amount_paid), paid_at: v.paid_at || null, note: v.note.trim() || null, contact_attempts: Number(v.contact_attempts) || 0 };
  const problem = customerProblem(row, programme.status) ?? (v.customer_name.trim() ? null : 'Enter the customer name.') ?? (/^[A-Z]{3}$/.test(v.currency) ? null : 'Use a three-letter currency code.');
  async function save() {
    if (problem) { toast.error(problem); return; }
    setBusy(true);
    const values = { customer_name: v.customer_name.trim(), customer_ref: v.customer_ref.trim() || null, currency: v.currency, amount_owed: Number(v.amount_owed) || 0, ...row };
    const { error } = customer ? await supabase.from('remediation_customers').update(values).eq('id', customer.id).eq('org_id', orgId) : await supabase.from('remediation_customers').insert({ ...values, org_id: orgId, programme_id: programme.id });
    setBusy(false);
    if (error) { toast.error(errText(error)); return; }
    await onSaved(); onClose();
  }
  const set = (k: keyof typeof v) => (x: string) => setV({ ...v, [k]: x });
  return <Dialog open onOpenChange={o => { if (!o && !busy) onClose(); }}><DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-xl">
    <DialogHeader><DialogTitle>{customer ? `Update ${customer.customer_name}` : 'Add a customer'}</DialogTitle></DialogHeader>
    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1"><div className="grid gap-3 sm:grid-cols-2">
      <AccessibleField label="Customer name"><Input value={v.customer_name} disabled={!!customer?.complaint_id} onChange={e => set('customer_name')(e.target.value)} /></AccessibleField>
      <AccessibleField label="Customer ID"><Input value={v.customer_ref} onChange={e => set('customer_ref')(e.target.value)} /></AccessibleField>
      <AccessibleField label="Currency"><Input maxLength={3} value={v.currency} onChange={e => set('currency')(e.target.value.toUpperCase())} /></AccessibleField>
      <AccessibleField label="Amount owed"><Input type="number" min={0} step="0.01" value={v.amount_owed} onChange={e => set('amount_owed')(e.target.value)} /></AccessibleField>
      <AccessibleField label="Status"><Select value={v.status} onValueChange={set('status')}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{Object.entries(CUSTOMER_STATUS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></AccessibleField>
      <AccessibleField label="Contact attempts"><Input type="number" min={0} max={50} value={v.contact_attempts} onChange={e => set('contact_attempts')(e.target.value)} /></AccessibleField>
      {v.status === 'paid' && <><AccessibleField label="Amount paid"><Input type="number" min={0} step="0.01" value={v.amount_paid} onChange={e => set('amount_paid')(e.target.value)} /></AccessibleField><AccessibleField label="Paid on"><DateInput value={v.paid_at} onChange={e => set('paid_at')(e.target.value)} /></AccessibleField></>}
      <div className="sm:col-span-2"><AccessibleField label={v.status === 'excluded' ? 'Why this customer is excluded' : v.status === 'unable_to_contact' ? 'What you tried (channels and dates)' : 'Note'}><Textarea maxLength={2000} value={v.note} onChange={e => set('note')(e.target.value)} /></AccessibleField></div>
    </div>
    {problem && <p role="status" className="text-sm text-warning">{problem}</p>}
    </div>
    <DialogFooter><Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button><Button onClick={() => void save()} disabled={busy || !!problem}>Save</Button></DialogFooter>
  </DialogContent></Dialog>;
}
