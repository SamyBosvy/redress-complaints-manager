import { DateInput } from '@/components/date-input';
import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileArchive, Scale } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { CATEGORIES, CHANNELS, PRODUCTS, STATUSES, membersQuery } from '@/lib/complaints';
import { COUNTRIES } from '@/lib/countries';
import { letterTypeLabel } from '@/lib/letters';
import { ATTACHMENT_CATEGORIES } from '@/lib/attachments';
import { formatDay, formatDateTime } from '@/lib/dates';
import { REFERRALS, STAGES, caseOmbudsmanQuery, canManageOmbudsman, canSeeOmbudsman, fileBlockers, fileChecklist, fileState, settlementWindow, sha256Hex, type OmbudsmanCase, type Stage } from '@/lib/ombudsman';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Textarea } from './ui/textarea';
import { Checkbox } from './ui/checkbox';
import { Label } from './ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { AccessibleField } from './accessible-field';

const TONE = { success: 'text-success', warning: 'text-warning', destructive: 'text-destructive', muted: 'text-muted-foreground' } as const;
const errMsg = (e: unknown) => (e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : 'Something went wrong.');
type Case = { id: string; org_id: string; status: string | null; assigned_to: string | null; anonymised_at: string | null; privacy_processing?: boolean | null };

/** Case page: the ombudsman cases on this complaint, with the editor and the case-file builder. */
export function CaseOmbudsman({ c, role, userId, today, firm, onSaved }: { c: Case; role: string | null | undefined; userId: string; today: string; firm: string; onSaved: () => Promise<unknown> }) {
  const q = useQuery({ ...caseOmbudsmanQuery(c.org_id, c.id), enabled: canSeeOmbudsman(role) });
  const manage = canManageOmbudsman(role, userId, c.assigned_to) && !c.anonymised_at && !c.privacy_processing;
  const rows = q.data ?? [];
  if (!canSeeOmbudsman(role)) return <p className="text-sm text-muted-foreground">Ombudsman cases are available to Complaints Managers, Team Leads, Org Admins and Compliance.</p>;
  if (q.isPending) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (!rows.length) return <p className="text-sm text-muted-foreground">No ombudsman case.{canSeeOmbudsman(role) && role !== 'read_only' ? <> Register one from the <Link to="/app/ombudsman" className="text-primary hover:underline">Ombudsman cases</Link> page when the ombudsman contacts you about this complaint.</> : null}</p>;
  return <div className="space-y-4">{rows.map(o => <OmbudsmanEditor key={o.id} o={o} c={c} manage={manage} today={today} firm={firm} onSaved={onSaved} />)}</div>;
}

function OmbudsmanEditor({ o, c, manage, today, firm, onSaved }: { o: OmbudsmanCase; c: Case; manage: boolean; today: string; firm: string; onSaved: () => Promise<unknown> }) {
  const qc = useQueryClient();
  const [v, setV] = useState({ stage: o.stage, investigation_on: o.investigation_on ?? '', file_due: o.file_due ?? '', position_summary: o.position_summary ?? '', closed_on: o.closed_on ?? '' });
  const [busy, setBusy] = useState(false);
  const [building, setBuilding] = useState(false);
  const [sentOn, setSentOn] = useState(today);
  const closed = o.stage === 'closed';
  const fs = fileState(o, today);
  const sw = settlementWindow(o.body_name, o.investigation_on, today);
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['ombudsman-cases'] }), qc.invalidateQueries({ queryKey: ['adr'] }), onSaved()]);
  async function save(patch: Partial<OmbudsmanCase>, done: string) {
    setBusy(true);
    try { const { error } = await supabase.from('ombudsman_cases').update(patch).eq('org_id', o.org_id).eq('id', o.id); if (error) throw error; toast.success(done); await refresh(); }
    catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  }
  const dirty = v.stage !== o.stage || v.investigation_on !== (o.investigation_on ?? '') || v.file_due !== (o.file_due ?? '') || v.position_summary !== (o.position_summary ?? '') || v.closed_on !== (o.closed_on ?? '');
  return <div className="space-y-3 rounded-md border p-3 text-sm">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><p className="font-medium"><Scale aria-hidden="true" className="mr-1 inline h-4 w-4" />{o.body_name} · {o.reference}</p>
        <p className="text-xs text-muted-foreground">Arrived {formatDay(o.received_on)} · {REFERRALS[o.referral_type as keyof typeof REFERRALS]} · {STAGES[o.stage as Stage]}{o.adr_case_id ? ' · escalation recorded' : ''}</p></div>
      <p className={`font-medium ${TONE[fs.tone]}`}>{fs.label}</p>
    </div>
    {o.referral_type === 'premature' && !closed && <p className="border-l-4 border-warning bg-muted p-2">The ombudsman sent this before the firm's own deadline. Answer it as a complaint now and tell the ombudsman the date of your final response.</p>}
    {sw && <p className={sw.open ? 'text-warning' : 'text-muted-foreground'}>{sw.open ? `FOS proactive settlement window: an offer made by ${formatDay(sw.ends)} (${sw.daysLeft} day${sw.daysLeft === 1 ? '' : 's'} left) counts as settled early.` : `FOS proactive settlement window ended ${formatDay(sw.ends)}.`}</p>}
    {o.file_sha256 && <p className="text-xs text-muted-foreground">Case file built {o.file_built_at ? formatDateTime(o.file_built_at) : ''} · {o.file_items} item{o.file_items === 1 ? '' : 's'} · SHA-256 <span className="font-mono" title={o.file_sha256}>{o.file_sha256.slice(0, 16)}…</span>{o.file_sent_on ? ` · sent ${formatDay(o.file_sent_on)}` : ''}</p>}
    {manage && !closed ? <>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <AccessibleField label="Stage"><Select value={v.stage} onValueChange={s => setV(x => ({ ...x, stage: s, closed_on: s === 'closed' ? (x.closed_on || today) : '' }))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{Object.entries(STAGES).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></AccessibleField>
        <AccessibleField label="File requested by (from the ombudsman)"><DateInput value={v.file_due} onChange={e => setV(x => ({ ...x, file_due: e.target.value }))} /></AccessibleField>
        <AccessibleField label="Moved to investigation on"><DateInput value={v.investigation_on} max={today} onChange={e => setV(x => ({ ...x, investigation_on: e.target.value }))} /></AccessibleField>
        {v.stage === 'closed' && <AccessibleField label="Closed on"><DateInput value={v.closed_on} max={today} onChange={e => setV(x => ({ ...x, closed_on: e.target.value }))} /></AccessibleField>}
      </div>
      <AccessibleField label="Firm's position summary (goes first in the case file)"><Textarea rows={6} maxLength={8000} value={v.position_summary} onChange={e => setV(x => ({ ...x, position_summary: e.target.value }))} placeholder="What happened, what we decided and why, what we offered, and anything the ombudsman should know." /></AccessibleField>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={busy || !dirty} onClick={() => save({ stage: v.stage, investigation_on: v.investigation_on || null, file_due: v.file_due || null, position_summary: v.position_summary.trim() || null, closed_on: v.stage === 'closed' ? v.closed_on || today : null }, 'Ombudsman case saved')}>Save</Button>
        <Button size="sm" variant="outline" disabled={busy || dirty} onClick={() => setBuilding(true)}><FileArchive aria-hidden="true" className="h-4 w-4" />Build case file</Button>
        {!o.adr_case_id && o.referral_type === 'ready' && <Button size="sm" variant="outline" disabled={busy} onClick={async () => { setBusy(true); try { const { error } = await supabase.rpc('ombudsman_record_escalation', { _org: o.org_id, _case: o.id }); if (error) throw error; toast.success('Escalation recorded'); await refresh(); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); } }}>Record the escalation</Button>}
        {o.file_sha256 && !o.file_sent_on && <span className="flex items-center gap-2"><DateInput aria-label="Date the file was sent" className="w-40" value={sentOn} max={today} onChange={e => setSentOn(e.target.value)} /><Button size="sm" variant="outline" disabled={busy} onClick={() => save({ file_sent_on: sentOn }, 'Sending date recorded')}>Mark file as sent</Button></span>}
      </div>
      {dirty && <p className="text-xs text-muted-foreground">Save before building the case file.</p>}
    </> : <>
      {o.position_summary && <p className="whitespace-pre-wrap rounded bg-muted p-2">{o.position_summary}</p>}
      {o.file_due && <p className="text-xs">File requested by {formatDay(o.file_due)}</p>}
    </>}
    {building && <CaseFileDialog o={o} c={c} firm={firm} onClose={() => setBuilding(false)} onBuilt={refresh} />}
  </div>;
}

function CaseFileDialog({ o, c, firm, onClose, onBuilt }: { o: OmbudsmanCase; c: Case; firm: string; onClose: () => void; onBuilt: () => Promise<unknown> }) {
  const [opts, setOpts] = useState({ notes: true, attachments: true, support: false });
  const [busy, setBusy] = useState(false);
  const { data: members = [] } = useQuery(membersQuery(c.org_id));
  const facts = useQuery({ queryKey: ['ombudsman-file-facts', o.id], queryFn: async () => {
    const [letters, atts, cx] = await Promise.all([
      supabase.from('letters').select('kind,status').eq('org_id', c.org_id).eq('complaint_id', c.id),
      supabase.from('complaint_attachments').select('category').eq('org_id', c.org_id).eq('complaint_id', c.id).is('removed_at', null),
      supabase.from('complaints').select('outcome,redress_amount,goodwill_amount,redress_none,goodwill_none').eq('id', c.id).single(),
    ]);
    if (letters.error || atts.error || cx.error) throw new Error('Could not read the case.');
    return { letters: letters.data, atts: atts.data, cx: cx.data };
  } });
  const f = facts.data;
  const checklist = f ? fileChecklist({
    positionSummary: o.position_summary ?? '', finalSent: f.letters.some(l => l.status === 'sent' && l.kind.startsWith('final_')), ackSent: f.letters.some(l => l.status === 'sent' && l.kind === 'acknowledgement'),
    correspondence: f.atts.filter(a => a.category === 'correspondence' || a.category === 'customer_evidence').length, firmDocuments: f.atts.filter(a => a.category === 'firm_document').length,
    outcome: f.cx.outcome, redressRecorded: f.cx.redress_amount != null || f.cx.goodwill_amount != null || !!f.cx.redress_none || !!f.cx.goodwill_none, notesIncluded: opts.notes,
  }) : [];
  const blockers = fileBlockers(checklist);
  const nameOf = (u: string | null) => (u ? members.find(m => m.user_id === u)?.name ?? 'Former member' : 'System');

  async function build() {
    setBusy(true);
    try {
      const [cq, events, letters, atts, disputes, support] = await Promise.all([
        supabase.from('complaints').select('*').eq('id', c.id).single(),
        supabase.from('complaint_events').select('kind,created_at,detail,actor').eq('org_id', c.org_id).eq('complaint_id', c.id).order('created_at').limit(2000),
        supabase.from('letters').select('kind,status,sent_at,subject,body').eq('org_id', c.org_id).eq('complaint_id', c.id).order('sent_at'),
        supabase.from('complaint_attachments').select('file_name,category,uploaded_at,sha256,size_bytes,storage_path').eq('org_id', c.org_id).eq('complaint_id', c.id).is('removed_at', null).order('uploaded_at'),
        supabase.from('payment_disputes').select('*').eq('org_id', c.org_id).eq('complaint_id', c.id),
        opts.support ? supabase.from('complaint_vulnerability').select('*').eq('org_id', c.org_id).eq('complaint_id', c.id) : Promise.resolve({ data: null, error: null }),
      ]);
      for (const r of [cq, events, letters, atts, disputes, support]) if (r.error) throw r.error;
      const x = cq.data!;
      const files: { name: string; bytes: Uint8Array }[] = [];
      if (opts.attachments) for (const a of atts.data ?? []) {
        const { data, error } = await supabase.storage.from('attachments').download(a.storage_path);
        if (error || !data) throw new Error(`Could not download ${a.file_name}.`);
        files.push({ name: a.file_name, bytes: new Uint8Array(await data.arrayBuffer()) });
      }
      const money = (amt: number | null, cur: string | null) => (amt == null ? null : `${cur ?? ''} ${Number(amt).toFixed(2)}`.trim());
      const detailText = (kind: string, d: Record<string, unknown>) => kind === 'note' ? String(d['text'] ?? '') : kind === 'status' ? `Status ${STATUSES[d['before'] as keyof typeof STATUSES] ?? d['before']} → ${STATUSES[d['after'] as keyof typeof STATUSES] ?? d['after']}` : `${kind.replaceAll('_', ' ')}${typeof d['text'] === 'string' ? `: ${d['text']}` : ''}`;
      const { caseFilePdf, caseFileZip } = await import('@/lib/ombudsman-file');
      const { loadPdfFont } = await import('@/lib/pdf-font');
      const data = {
        firm, generatedAt: formatDateTime(new Date().toISOString()), generatedBy: nameOf((await supabase.auth.getUser()).data.user?.id ?? null),
        ombudsman: { body: o.body_name, reference: o.reference, receivedOn: o.received_on, fileDue: o.file_due, stage: STAGES[o.stage as Stage] },
        complaint: { reference: x.reference, customer: x.complainant_name ?? '', country: COUNTRIES[x.country_code as keyof typeof COUNTRIES] ?? x.country_code ?? '', product: PRODUCTS[x.product as keyof typeof PRODUCTS] ?? '', category: CATEGORIES[x.category as keyof typeof CATEGORIES] ?? '', channel: CHANNELS[x.channel as keyof typeof CHANNELS] ?? '', received: formatDateTime(x.received_at), status: STATUSES[x.status as keyof typeof STATUSES] ?? x.status, outcome: x.outcome ? x.outcome.replaceAll('_', ' ') : 'Not decided', redress: [money(x.redress_amount, x.redress_currency), money(x.goodwill_amount, x.goodwill_currency)].filter(Boolean).join(' + ') || 'None recorded', summary: x.summary ?? '', wanted: x.desired_outcome ?? '', handler: nameOf(x.assigned_to) },
        positionSummary: o.position_summary ?? '',
        chronology: (events.data ?? []).filter(e => opts.notes || e.kind !== 'note').filter(e => !e.kind.startsWith('ai_')).map(e => ({ at: formatDateTime(e.created_at), who: nameOf(e.actor), what: detailText(e.kind, (e.detail ?? {}) as Record<string, unknown>) })),
        letters: (letters.data ?? []).filter(l => l.status === 'sent').map(l => ({ kind: letterTypeLabel(l.kind, null), status: 'Sent', sentAt: l.sent_at, subject: l.subject ?? '', body: l.body })),
        disputes: (disputes.data ?? []).map(d => d.kind === 'chargeback' ? `Chargeback ${d.scheme ?? ''} ${d.dispute_ref ?? ''}: ${d.status}, raised ${d.raised_on}${d.outcome_on ? `, decided ${d.outcome_on}` : ''}` : `Unauthorised payment ${money(d.amount, d.currency) ?? ''}: notified ${d.notified_on}, refund due ${d.refund_due}${d.refunded_on ? `, refunded ${d.refunded_on}` : d.withheld ? `, refund withheld (reported to ${d.reported_to} on ${d.reported_on})` : ''}`),
        support: opts.support ? ((support.data ?? []) as Record<string, unknown>[]).map(s => Object.entries(s).filter(([k, val]) => !['id', 'org_id', 'complaint_id', 'created_by', 'updated_by'].includes(k) && val != null && val !== '').map(([k, val]) => `${k.replaceAll('_', ' ')}: ${typeof val === 'object' ? JSON.stringify(val) : String(val)}`).join(' · ')) : null,
        attachments: opts.attachments ? (atts.data ?? []).map(a => ({ name: a.file_name, category: ATTACHMENT_CATEGORIES[a.category as keyof typeof ATTACHMENT_CATEGORIES] ?? a.category, uploadedAt: a.uploaded_at, sha256: a.sha256, bytes: a.size_bytes })) : [],
      };
      const pdf = new Uint8Array(caseFilePdf(data, await loadPdfFont()).output('arraybuffer'));
      const zip = caseFileZip(pdf, data, files);
      const sha = await sha256Hex(zip);
      const { error } = await supabase.from('ombudsman_cases').update({ file_sha256: sha, file_items: 1 + files.length }).eq('org_id', o.org_id).eq('id', o.id);
      if (error) throw error;
      const url = URL.createObjectURL(new Blob([zip as BlobPart], { type: 'application/zip' }));
      const a = document.createElement('a'); a.href = url; a.download = `${o.reference.replace(/[^\p{L}\p{N}-]+/gu, '_')}-${x.reference}-business-file.zip`; a.click(); URL.revokeObjectURL(url);
      toast.success('Case file built and downloaded. Upload it to the ombudsman, then mark it as sent.');
      await onBuilt(); onClose();
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  }

  return <Dialog open onOpenChange={x => { if (!x) onClose(); }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto">
      <DialogHeader><DialogTitle>Build the case file for {o.body_name}</DialogTitle><DialogDescription>A PDF (position summary, complaint, chronology, letters, payment disputes, document list with fingerprints) and the original attachments, in one zip. Nothing is sent: upload it to the ombudsman yourself.</DialogDescription></DialogHeader>
      {facts.isPending ? <p className="text-sm text-muted-foreground">Checking the case…</p> : <ul className="space-y-1 text-sm">{checklist.map(i => <li key={i.label} className={i.ok ? 'text-success' : i.required ? 'text-destructive' : 'text-warning'}>{i.ok ? '✓' : '✗'} {i.label}{!i.ok && <span className="block text-xs text-muted-foreground">{i.fix}</span>}</li>)}</ul>}
      <div className="space-y-2 text-sm">
        {([['notes', 'Include internal notes in the chronology'], ['attachments', 'Include the attachments (original files)'], ['support', 'Include support needs (sensitive: only if relevant to the complaint)']] as const).map(([k, l]) => <div key={k} className="flex items-center gap-2"><Checkbox id={`of-${k}`} checked={opts[k]} onCheckedChange={v => setOpts(x => ({ ...x, [k]: v === true }))} /><Label htmlFor={`of-${k}`}>{l}</Label></div>)}
      </div>
      {blockers.length > 0 && <p className="text-sm text-destructive">Fix the items marked ✗ in red before building.</p>}
      <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={busy || facts.isPending || blockers.length > 0} onClick={build}>{busy ? 'Building…' : 'Build and download'}</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}
