import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Zap } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { QUICK_OPEN_STATUSES, acceptanceIssue, quickLane } from '@/lib/quick-resolution';
import { formatDateTime, formatDay } from '@/lib/dates';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Textarea } from './ui/textarea';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { AccessibleField } from './accessible-field';
import { confirmAction } from './confirm-dialog';

type C = { id: string; org_id: string; country_code?: string | null; received_at?: string | null; status?: string | null; quick_resolution?: boolean | null; quick_accepted_at?: string | null; quick_acceptance_note?: string | null };

/** Fast resolution lane (UK DISP 1.5 / Ireland CPC Reg 105(3)): window, acceptance, what to do next. */
export function CaseQuickResolution({ c, letters, canChange, onSaved }: { c: C; letters: readonly { kind: string; status: string }[]; canChange: boolean; onSaved: () => Promise<unknown> }) {
  const lane = quickLane(c.country_code);
  const [open, setOpen] = useState(false);
  const { data: deadline = null } = useQuery({
    queryKey: ['quick-deadline', c.org_id, c.country_code, c.received_at],
    enabled: !!lane && !!c.received_at,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('quick_resolution_deadline', { _org: c.org_id, _country: c.country_code ?? '', _received: c.received_at! });
      if (error) throw error;
      return (data as string | null) ?? null;
    },
  });
  if (!lane || !c.received_at) return null;
  const isOpen = (QUICK_OPEN_STATUSES as readonly string[]).includes(c.status ?? '');
  if (!c.quick_resolution && !isOpen) return null;
  const today = new Date().toISOString().slice(0, 10);
  const windowOpen = !!deadline && today <= deadline;
  const srcSent = letters.some(l => l.kind === 'summary_resolution' && l.status === 'sent');

  async function clear() {
    if (!(await confirmAction({ title: 'Remove the fast resolution?', description: 'The complaint goes back to the full process (acknowledgement and final response).', confirmLabel: 'Remove' }))) return;
    const { error } = await supabase.rpc('record_quick_resolution', { _org: c.org_id, _case: c.id, _accepted_at: null as unknown as string, _note: null as unknown as string }); // SQL accepts null (clears the lane); generated types omit nullability
    if (error) { toast.error(error.message); return; }
    toast.success('Fast resolution removed.');
    await onSaved();
  }

  return <section aria-labelledby="quick-title" className="rounded-lg border bg-card p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 id="quick-title" className="flex items-center gap-2 text-sm font-semibold"><Zap aria-hidden="true" className="h-4 w-4" />Resolved quickly</h2>
        <p className="mt-1 text-xs text-muted-foreground">{lane.rule} · {lane.days} {lane.unit}{deadline ? ` · window ends ${formatDay(deadline)}` : ''}</p>
      </div>
      {canChange && isOpen && !c.quick_resolution && windowOpen && <Button variant="outline" size="sm" onClick={() => setOpen(true)}>Record acceptance</Button>}
      {canChange && isOpen && c.quick_resolution && !srcSent && <Button variant="ghost" size="sm" onClick={clear}>Remove</Button>}
    </div>
    {c.quick_resolution ? <>
      <p className="mt-3 text-sm"><span className="font-medium">Customer accepted</span> on {formatDateTime(c.quick_accepted_at)}: {c.quick_acceptance_note}</p>
      {isOpen && <p role="note" className="mt-3 border-l-4 border-primary bg-primary/5 p-3 text-sm">
        {lane.letter
          ? srcSent ? 'Summary resolution communication sent. Next: close the complaint (Next step → Closed).' : 'Next: send the summary resolution communication from Letters, then close the complaint. No acknowledgement or final response is needed.'
          : 'Next: close the complaint (Next step → Closed). No acknowledgement, updates or final response are needed; the case stays in the complaints log.'}
      </p>}
    </> : windowOpen
      ? <p className="mt-3 text-sm">{lane.summary}</p>
      : <p className="mt-3 text-sm text-muted-foreground">{deadline ? `The fast resolution window ended on ${formatDay(deadline)}: the full process applies.` : 'Checking the window…'}</p>}
    {open && deadline && <Editor c={c} deadline={deadline} onClose={() => setOpen(false)} onSaved={onSaved} />}
  </section>;
}

function localNow() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

function Editor({ c, deadline, onClose, onSaved }: { c: C; deadline: string; onClose: () => void; onSaved: () => Promise<unknown> }) {
  const [when, setWhen] = useState(localNow());
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const iso = when ? new Date(when).toISOString() : '';
  const issue = acceptanceIssue(iso, note, c.received_at!, deadline);
  async function save() {
    if (issue) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc('record_quick_resolution', { _org: c.org_id, _case: c.id, _accepted_at: iso, _note: note.trim() });
      if (error) { toast.error(error.message); return; }
      toast.success('Acceptance recorded.');
      await onSaved();
      onClose();
    } finally { setBusy(false); }
  }
  return <Dialog open onOpenChange={o => { if (!o && !busy) onClose(); }}>
    <DialogContent>
      <DialogHeader><DialogTitle>Record the customer’s acceptance</DialogTitle></DialogHeader>
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">The acceptance does not need to be in writing, but say how and when the customer accepted. Window ends {formatDay(deadline)}.</p>
        <AccessibleField label="Accepted on"><Input type="datetime-local" value={when} onChange={e => setWhen(e.target.value)} /></AccessibleField>
        <AccessibleField label="How the customer accepted"><Textarea value={note} maxLength={1000} rows={3} placeholder="e.g. Called the customer back; she accepted the fee refund on the phone." onChange={e => setNote(e.target.value)} /></AccessibleField>
        {issue && note.trim().length > 0 && <p className="text-sm text-warning">{issue}</p>}
      </div>
      <DialogFooter><Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button><Button disabled={busy || !!issue} onClick={save}>{busy ? 'Saving…' : 'Record acceptance'}</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}
