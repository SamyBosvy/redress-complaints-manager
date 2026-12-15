import { useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { supabase } from '@/integrations/supabase/client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { rootCausesQuery } from '@/lib/root-causes';
import { formatDay, formatDateTime } from '@/lib/dates';
import { DECISIONS, alertFigures, alertQueueSearch, alertSubject, canRunSystemic, canSeeSystemic, reviewAlert, systemicAlertsQuery, type Decision, type SystemicAlert } from '@/lib/systemic';
import { Button } from './ui/button';
import { Textarea } from './ui/textarea';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { AccessibleField } from './accessible-field';

/** One-line queue banner for Team Leads, Org Admins and Compliance when an alert is open. */
export function SystemicBanner({ orgId, role }: { orgId: string; role: string | null | undefined }) {
  const q = useQuery({ ...systemicAlertsQuery(orgId, canRunSystemic(role)), enabled: canSeeSystemic(role) });
  const open = (q.data ?? []).filter(a => !a.reviewed_at);
  if (!open.length) return null;
  return <div role="status" className="mb-4 flex flex-wrap items-center gap-3 rounded-md border border-warning/50 bg-warning/10 px-3 py-2 text-sm">
    <AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0 text-warning" />
    <span><span className="font-medium">{open.length === 1 ? '1 possible systemic issue' : `${open.length} possible systemic issues`}:</span> {alertSubject(open[0]!)}{open.length > 1 ? ' and more' : ''}.</span>
    <Link to="/app/reports" hash="systemic" className="ml-auto font-medium underline underline-offset-2">{canRunSystemic(role) ? 'Review' : 'View'}</Link>
  </div>;
}

/** Reports panel: open alerts with Review, then the reviewed history (the DISP 1.3.3R evidence). */
export function SystemicIssues({ orgId, role, currency }: { orgId: string; role: string | null | undefined; currency: string }) {
  const navigate = useNavigate();
  async function startRemediation(a: SystemicAlert) {
    const { data, error } = await supabase.rpc('remediation_from_alert', { _org: orgId, _alert: a.id, _title: `Remediation: ${alertSubject(a)}`.slice(0, 200), _cause: a.review_note ?? alertSubject(a), _currency: currency });
    if (error) { toast.error(error.message); return; }
    void navigate({ to: '/app/remediation/$id', params: { id: data } });
  }
  const q = useQuery(systemicAlertsQuery(orgId, canRunSystemic(role)));
  const { data: causes = [] } = useQuery(rootCausesQuery(orgId));
  const [reviewing, setReviewing] = useState<SystemicAlert | null>(null);
  if (q.isPending) return <p role="status" className="text-sm text-muted-foreground">Checking for systemic issues…</p>;
  if (q.isError) return <p role="alert" className="text-sm text-destructive">Could not check for systemic issues.</p>;
  const ids = Object.fromEntries(causes.map(c => [c.name, c.id]));
  const open = q.data.filter(a => !a.reviewed_at), done = q.data.filter(a => a.reviewed_at);
  const link = (a: SystemicAlert) => { const s = alertQueueSearch(a, ids); return s ? <Link to="/app" search={s} className="underline underline-offset-2">See the complaints</Link> : null; };
  return <div className="space-y-5">
    {open.length === 0 ? <p className="text-sm text-muted-foreground">No possible systemic issues right now.</p> :
      <ul className="space-y-3">{open.map(a => <li key={a.id} className="rounded-md border border-warning/50 bg-warning/10 p-3 text-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><p className="font-medium">{alertSubject(a)}</p><p className="tabular">{alertFigures(a)}, {formatDay(a.window_from)} – {formatDay(a.window_to)}.</p><p className="text-xs text-muted-foreground">First flagged {formatDateTime(a.first_detected)}. {link(a)}</p></div>
          {canRunSystemic(role) && <Button size="sm" onClick={() => setReviewing(a)}>Review</Button>}
        </div>
      </li>)}</ul>}
    {done.length > 0 && <section><h3 className="mb-2 text-sm font-semibold">Reviewed</h3><ul className="divide-y rounded-md border text-sm">{done.map(a => <li key={a.id} className="p-3">
      <p><span className="font-medium">{alertSubject(a)}</span> — {alertFigures(a)}, {formatDay(a.window_from)} – {formatDay(a.window_to)}.</p>
      <p className="mt-1"><span className="font-medium">{DECISIONS[a.decision as Decision] ?? a.decision}</span> ({formatDay(a.reviewed_at!)}): {a.review_note}</p>
      {a.decision === 'remedy' && canRunSystemic(role) && <Button size="sm" variant="outline" className="mt-2" onClick={() => void startRemediation(a)}>Start remediation</Button>}
    </li>)}</ul></section>}
    <p className="text-xs text-muted-foreground">Flagged when, in the period set in Settings → Organisation, enough complaints share a category and product (by date received) or a root cause (by date closed), and that is at least twice the usual number for the previous four periods. The check runs when a Team Lead or Org Admin opens the queue or Reports. DISP 1.3.3R: identify recurring or systemic problems, consider whether they affect other products, and correct them.</p>
    {reviewing && <ReviewDialog orgId={orgId} alert={reviewing} onClose={() => setReviewing(null)} />}
  </div>;
}

function ReviewDialog({ orgId, alert, onClose }: { orgId: string; alert: SystemicAlert; onClose: () => void }) {
  const qc = useQueryClient();
  const [decision, setDecision] = useState<Decision | ''>('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  async function save() {
    if (!decision || note.trim().length < 10) return;
    setBusy(true);
    try { await reviewAlert(orgId, alert.id, decision, note); await qc.invalidateQueries({ queryKey: ['systemic-alerts', orgId] }); toast.success('Review recorded.'); onClose(); }
    catch (e) { toast.error(e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String(e.message) : 'Could not record the review.'); }
    finally { setBusy(false); }
  }
  return <Dialog open onOpenChange={o => { if (!o && !busy) onClose(); }}><DialogContent>
    <DialogHeader><DialogTitle>Review possible systemic issue</DialogTitle></DialogHeader>
    <p className="text-sm"><span className="font-medium">{alertSubject(alert)}</span>: {alertFigures(alert)}.</p>
    <AccessibleField label="Decision"><Select value={decision} onValueChange={v => setDecision(v as Decision)}><SelectTrigger><SelectValue placeholder="Choose" /></SelectTrigger><SelectContent>{Object.entries(DECISIONS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></AccessibleField>
    <AccessibleField label="What you found and did"><Textarea rows={4} maxLength={2000} value={note} onChange={e => setNote(e.target.value)} placeholder="Root cause, other products checked, fix and owner, customers to put right" /></AccessibleField>
    <p className="text-xs text-muted-foreground">At least 10 characters. Kept with the alert as evidence; it cannot be changed later.</p>
    <DialogFooter><Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button><Button onClick={() => void save()} disabled={busy || !decision || note.trim().length < 10}>Record review</Button></DialogFooter>
  </DialogContent></Dialog>;
}
