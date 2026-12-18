import { FOS_FEES, fosFeeEstimate } from '@/lib/fos-fees';
import { DateInput } from '@/components/date-input';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { membershipQuery, useMembership } from '@/lib/org';
import { pageHead } from '@/lib/settings';
import { formatDay } from '@/lib/dates';
import { firmDate } from '@/lib/reopening';
import { REFERRALS, STAGES, canSeeOmbudsman, fileState, ombudsmanCasesQuery, settlementWindow, suggestReferral, type Stage } from '@/lib/ombudsman';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AccessibleField } from '@/components/accessible-field';
import { EmptyState } from '@/components/empty-state';
import { Scale } from 'lucide-react';

export const Route = createFileRoute('/_authenticated/app/ombudsman')({
  staticData: { sitemap: false },
  head: () => pageHead('Ombudsman cases', 'Complaints referred to the ombudsman: intake, triage, deadlines and case files.'),
  loader: async ({ context }) => { const m = await context.queryClient.ensureQueryData(membershipQuery); if (m?.org && canSeeOmbudsman(m.role)) await context.queryClient.ensureQueryData(ombudsmanCasesQuery(m.org.id)); },
  component: OmbudsmanPage,
});

const TONE = { success: 'text-success', warning: 'text-warning', destructive: 'text-destructive', muted: 'text-muted-foreground' } as const;

function OmbudsmanPage() {
  const m = useMembership();
  if (!m?.org || !canSeeOmbudsman(m.role)) return <p>Ombudsman cases are available to Complaints Managers, Team Leads, Org Admins and Compliance.</p>;
  const today = firmDate(new Date(), m.org.time_zone ?? 'Europe/Dublin');
  return <Cases orgId={m.org.id} today={today} canRegister={m.role === 'org_admin' || m.role === 'complaints_manager' || m.role === 'agent'} />;
}

function Cases({ orgId, today, canRegister }: { orgId: string; today: string; canRegister: boolean }) {
  const { data = [], isPending } = useQuery(ombudsmanCasesQuery(orgId));
  const [show, setShow] = useState<'open' | 'closed'>('open');
  const [adding, setAdding] = useState(false);
  const open = data.filter(o => o.stage !== 'closed').sort((a, b) => (a.file_sent_on ? 1 : 0) - (b.file_sent_on ? 1 : 0) || (a.file_due ?? '9999').localeCompare(b.file_due ?? '9999'));
  const rows = show === 'open' ? open : data.filter(o => o.stage === 'closed');
  const states = open.map(o => fileState(o, today));
  return <div className="mx-auto max-w-6xl space-y-6">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><h1 className="text-2xl font-semibold">Ombudsman cases</h1><p className="mt-1 max-w-3xl text-sm text-muted-foreground">Complaints the ombudsman (FOS, FSPO, Banco de España or your country's ADR body) has sent you. Register each one, check whether the firm has had its chance to answer, track the date the ombudsman wants your file, and build the case file from the complaint record.</p></div>
      {canRegister && <Button onClick={() => setAdding(true)}>Register ombudsman case</Button>}
    </div>
    <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {[['Open', open.length], ['File overdue', states.filter(s => s.label.startsWith('File overdue') || s.label === 'File due today').length], ['File due in 3 days', states.filter(s => s.tone === 'warning').length], ['Firm to answer first', open.filter(o => o.referral_type === 'premature').length]].map(([k, v]) => <div key={k} className="rounded-lg border bg-card p-3"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="tabular text-2xl font-semibold">{v}</dd></div>)}
    </dl>
    {(() => { const f = fosFeeEstimate(data); return f.cases > 0 && <p className="rounded-md border bg-card px-3 py-2 text-sm tabular"><span className="font-medium">FOS case fees {FOS_FEES.year} (estimate):</span> {f.cases} {f.cases === 1 ? 'case' : 'cases'} × £{FOS_FEES.fee} = £{f.gross.toLocaleString('en-GB')}, less the £{FOS_FEES.allowance.toLocaleString('en-GB')} annual allowance = <span className="font-medium">£{f.net.toLocaleString('en-GB')}</span>{f.allowanceLeft ? ` (£${f.allowanceLeft.toLocaleString('en-GB')} of the allowance left)` : ''}. The fee is charged whatever the outcome; £{FOS_FEES.repFirmWins} when a professional representative brings the case and the FOS finds for the firm.</p>; })()}
    <div className="flex gap-2"><Button size="sm" variant={show === 'open' ? 'default' : 'outline'} onClick={() => setShow('open')}>Open</Button><Button size="sm" variant={show === 'closed' ? 'default' : 'outline'} onClick={() => setShow('closed')}>Closed</Button></div>
    {isPending ? <p className="text-sm text-muted-foreground">Loading…</p> : rows.length === 0 ? <EmptyState icon={Scale} title={show === 'open' ? 'No open ombudsman cases' : 'No closed ombudsman cases'} description="Register a case when the ombudsman contacts you about a complaint." /> :
      <div className="table-scroll overflow-x-auto rounded-lg border"><table className="w-full text-sm">
        <thead className="bg-muted/50 text-left text-xs uppercase text-muted-foreground"><tr><th className="px-3 py-2">Ombudsman</th><th className="px-3 py-2">Complaint</th><th className="px-3 py-2">Stage</th><th className="px-3 py-2">Case file</th><th className="px-3 py-2">Arrived</th></tr></thead>
        <tbody>{rows.map(o => { const fs = fileState(o, today); const sw = settlementWindow(o.body_name, o.investigation_on, today); return <tr key={o.id} className="border-t align-top">
          <td className="px-3 py-2"><span className="font-medium">{o.body_name}</span><span className="block font-mono text-xs">{o.reference}</span></td>
          <td className="px-3 py-2">{o.complaint ? <Link to="/app/c/$id" params={{ id: o.complaint.id }} className="text-primary hover:underline">{o.complaint.reference}</Link> : '—'}<span className="block text-xs">{o.complaint?.complainant_name}</span></td>
          <td className="px-3 py-2">{STAGES[o.stage as Stage]}{o.referral_type === 'premature' && <span className="block text-xs text-warning">{REFERRALS.premature}</span>}{sw?.open && <span className="block text-xs text-warning">Settle early by {formatDay(sw.ends)}</span>}</td>
          <td className={`px-3 py-2 ${TONE[fs.tone]}`}>{fs.label}{o.file_due && <span className="block text-xs text-muted-foreground">{formatDay(o.file_due)}</span>}</td>
          <td className="whitespace-nowrap px-3 py-2">{formatDay(o.received_on)}</td>
        </tr>; })}</tbody>
      </table></div>}
    {adding && <RegisterDialog orgId={orgId} today={today} onClose={() => setAdding(false)} />}
  </div>;
}

type Found = { id: string; reference: string; complainant_name: string | null; status: string | null; country_code: string | null; final_due: string | null; extended_due: string | null; holding_sent_at: string | null };
function RegisterDialog({ orgId, today, onClose }: { orgId: string; today: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [term, setTerm] = useState('');
  const [found, setFound] = useState<Found[]>([]);
  const [picked, setPicked] = useState<Found | null>(null);
  const [v, setV] = useState({ reference: '', received_on: today, referral_type: '', stage: 'referred', file_due: '', investigation_on: '' });
  const [busy, setBusy] = useState(false);
  const suggestion = picked ? suggestReferral(picked, today) : null;
  async function search() {
    const t = term.trim().replace(/[%,()]/g, ' ');
    if (t.length < 2) return;
    const { data, error } = await supabase.from('complaint_queue').select('id,reference,complainant_name,status,country_code,final_due,extended_due,holding_sent_at').eq('org_id', orgId).or(`reference.ilike.%${t}%,complainant_name.ilike.%${t}%`).limit(8);
    if (error) { toast.error(error.message); return; }
    setFound((data ?? []) as Found[]);
  }
  async function save() {
    if (!picked) return;
    setBusy(true);
    try {
      const referral = v.referral_type || suggestion!.type;
      const { error } = await supabase.from('ombudsman_cases').insert({ org_id: orgId, complaint_id: picked.id, body_name: '', reference: v.reference.trim(), received_on: v.received_on, referral_type: referral, stage: v.stage, file_due: v.file_due || null, investigation_on: v.investigation_on || null });
      if (error) throw error;
      toast.success('Ombudsman case registered. Open the complaint to record the escalation and build the case file.');
      await qc.invalidateQueries({ queryKey: ['ombudsman-cases'] });
      onClose();
    } catch (e) { toast.error(e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : 'Could not register the case.'); }
    finally { setBusy(false); }
  }
  return <Dialog open onOpenChange={o => { if (!o) onClose(); }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto">
      <DialogHeader><DialogTitle>Register an ombudsman case</DialogTitle><DialogDescription>Find the complaint it is about. If the firm never logged it, log it as a new complaint first, then come back here.</DialogDescription></DialogHeader>
      {!picked ? <div className="space-y-2">
        <div className="flex gap-2"><Input aria-label="Complaint reference or customer name" placeholder="Reference or customer name" value={term} onChange={e => setTerm(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void search(); } }} /><Button variant="outline" onClick={search}>Find</Button></div>
        <ul className="space-y-1">{found.map(f => <li key={f.id}><button type="button" className="w-full rounded border px-2 py-1 text-left text-sm hover:bg-muted" onClick={() => setPicked(f)}><span className="font-mono">{f.reference}</span> · {f.complainant_name} · {f.country_code}</button></li>)}</ul>
        <Link to="/app/new" className="text-sm text-primary hover:underline">Log a new complaint</Link>
      </div> : <div className="space-y-3 text-sm">
        <p><span className="font-mono">{picked.reference}</span> · {picked.complainant_name} · {picked.country_code} <button type="button" className="ml-2 text-primary hover:underline" onClick={() => setPicked(null)}>Change</button></p>
        {suggestion && <p className={`border-l-4 p-2 ${suggestion.type === 'premature' ? 'border-warning bg-muted' : 'border-success bg-success/10'}`}><span className="font-medium">{REFERRALS[suggestion.type]}.</span> {suggestion.why}</p>}
        <div className="grid gap-2 sm:grid-cols-2">
          <AccessibleField label="Ombudsman's reference"><Input value={v.reference} maxLength={100} onChange={e => setV(x => ({ ...x, reference: e.target.value }))} /></AccessibleField>
          <AccessibleField label="Date it arrived"><DateInput value={v.received_on} max={today} onChange={e => setV(x => ({ ...x, received_on: e.target.value }))} /></AccessibleField>
          <AccessibleField label="Triage"><Select value={v.referral_type || suggestion?.type || "ready"} onValueChange={t => setV(x => ({ ...x, referral_type: t }))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{Object.entries(REFERRALS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></AccessibleField>
          <AccessibleField label="Stage"><Select value={v.stage} onValueChange={s => setV(x => ({ ...x, stage: s }))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{Object.entries(STAGES).filter(([k]) => k !== 'closed').map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></AccessibleField>
          <AccessibleField label="File requested by (date from the ombudsman, if given)"><DateInput value={v.file_due} onChange={e => setV(x => ({ ...x, file_due: e.target.value }))} /></AccessibleField>
          <AccessibleField label="Moved to investigation on (FOS)"><DateInput value={v.investigation_on} max={today} onChange={e => setV(x => ({ ...x, investigation_on: e.target.value }))} /></AccessibleField>
        </div>
      </div>}
      <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={busy || !picked || !v.reference.trim()} onClick={save}>Register</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}
