import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { PauseCircle } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { pauseState, PAUSE_MAX_DAYS } from '@/lib/spain';
import { formatDateTime } from '@/lib/dates';
import { Button } from './ui/button';
import { Textarea } from './ui/textarea';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { AccessibleField } from './accessible-field';

type C = { id: string; org_id: string; country_code?: string | null; status?: string | null };
const OPEN = ['received', 'acknowledged', 'under_investigation', 'holding_response_sent', 'reopened'];

/** Spain (Ley 44/2002 art. 29 quater.2): pause the clock while the customer completes the complaint. */
export function CaseClockPause({ c, canChange, onSaved }: { c: C; canChange: boolean; onSaved: () => Promise<unknown> }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const qc = useQueryClient();
  const enabled = c.country_code === 'ES';
  const { data: pause = null, refetch } = useQuery({
    queryKey: ['clock-pause', c.org_id, c.id], enabled,
    queryFn: async () => {
      const { data, error } = await supabase.from('complaint_clock_pauses').select('id,started_at,reason').eq('org_id', c.org_id).eq('complaint_id', c.id).is('ended_at', null).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  if (!enabled || (!pause && !OPEN.includes(c.status ?? ''))) return null;
  const state = pause ? pauseState(pause.started_at.slice(0, 10), new Date().toISOString().slice(0, 10)) : null;

  async function resume() {
    setBusy(true);
    try {
      const { error } = await supabase.rpc('resume_complaint_clock', { _org: c.org_id, _case: c.id });
      if (error) { toast.error(error.message); return; }
      toast.success('Clock resumed. The deadlines have moved by the days paused.');
      await Promise.all([refetch(), onSaved(), qc.invalidateQueries({ queryKey: ['open-pauses', c.org_id] })]);
    } finally { setBusy(false); }
  }

  return <section aria-labelledby="pause-title" className="rounded-lg border bg-card p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 id="pause-title" className="flex items-center gap-2 text-sm font-semibold"><PauseCircle aria-hidden="true" className="h-4 w-4" />{pause ? 'Clock paused' : 'Waiting for the customer'}</h2>
        <p className="mt-1 text-xs text-muted-foreground">Ley 44/2002 art. 29 quater.2 · up to {PAUSE_MAX_DAYS} natural days</p>
      </div>
      {canChange && (pause
        ? <Button variant="outline" size="sm" disabled={busy} onClick={resume}>{busy ? 'Resuming…' : 'Resume clock'}</Button>
        : <Button variant="outline" size="sm" onClick={() => setOpen(true)}>Pause clock</Button>)}
    </div>
    {pause && state
      ? <>
        <p className="mt-3 text-sm">Paused on {formatDateTime(pause.started_at)}: {pause.reason}</p>
        <p role="note" className={`mt-3 border-l-4 p-3 text-sm ${state.expired ? 'border-warning bg-muted' : 'border-primary bg-primary/5'}`}>{state.note}</p>
      </>
      : <p className="mt-3 text-sm text-muted-foreground">If you need the customer to complete the complaint (identity, facts or documents), pause the clock: they get {PAUSE_MAX_DAYS} natural days and that time does not count towards the deadline.</p>}
    {open && <Editor c={c} onClose={() => setOpen(false)} onSaved={async () => { await Promise.all([refetch(), onSaved(), qc.invalidateQueries({ queryKey: ['open-pauses', c.org_id] })]); }} />}
  </section>;
}

function Editor({ c, onClose, onSaved }: { c: C; onClose: () => void; onSaved: () => Promise<unknown> }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const ok = reason.trim().length >= 10;
  async function save() {
    if (!ok) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc('pause_complaint_clock', { _org: c.org_id, _case: c.id, _reason: reason.trim() });
      if (error) { toast.error(error.message); return; }
      toast.success('Clock paused.');
      await onSaved();
      onClose();
    } finally { setBusy(false); }
  }
  return <Dialog open onOpenChange={o => { if (!o && !busy) onClose(); }}>
    <DialogContent>
      <DialogHeader><DialogTitle>Pause the clock</DialogTitle></DialogHeader>
      <p className="text-sm text-muted-foreground">Use this when you have asked the customer to complete the complaint. Send them the request in writing first.</p>
      <AccessibleField label="What the customer has been asked to provide"><Textarea value={reason} maxLength={1000} rows={3} placeholder="e.g. Asked for the card statement showing the disputed charge." onChange={e => setReason(e.target.value)} /></AccessibleField>
      <DialogFooter><Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button><Button disabled={busy || !ok} onClick={save}>{busy ? 'Pausing…' : 'Pause clock'}</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}
