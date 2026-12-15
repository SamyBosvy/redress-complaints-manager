import { useState } from 'react';
import { toast } from 'sonner';
import { Scale } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { COMPLAINANT_TYPES, UNREGULATED_REASONS, adrRoute, asComplainantType, type ComplainantType, type UnregulatedReason } from '@/lib/regulation';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Textarea } from './ui/textarea';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { AccessibleField } from './accessible-field';

type C = { id: string; org_id: string; country_code?: string | null; regulated?: boolean | null; complainant_type?: string | null; unregulated_reason?: string | null; unregulated_note?: string | null };

/** Small header badges: Unregulated and/or No ombudsman route. */
export function ClassificationBadges({ c, adrName }: { c: Omit<C, 'id' | 'org_id'>; adrName?: string | null | undefined }) {
  const route = adrRoute(c, adrName);
  return <>
    {c.regulated === false && <span className="rounded border border-warning px-2 py-1 text-xs font-medium text-warning">Unregulated</span>}
    {!route.open && <span className="rounded border px-2 py-1 text-xs text-muted-foreground">No ombudsman route</span>}
  </>;
}

export function CaseClassification({ c, adrName, canChange, onSaved }: { c: C; adrName?: string | null | undefined; canChange: boolean; onSaved: () => Promise<unknown> }) {
  const [open, setOpen] = useState(false);
  const route = adrRoute(c, adrName);
  const type = asComplainantType(c.complainant_type);
  return <section aria-labelledby="classification-title" className="rounded-lg border bg-card p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 id="classification-title" className="flex items-center gap-2 text-sm font-semibold"><Scale aria-hidden="true" className="h-4 w-4" />Regulation</h2>
        <p className="mt-2 text-sm"><span className="font-medium">{c.regulated === false ? 'Unregulated' : 'Regulated'}</span> · {COMPLAINANT_TYPES[type]}</p>
        {c.regulated === false && <p className="mt-1 text-sm text-muted-foreground">{UNREGULATED_REASONS[(c.unregulated_reason ?? 'other') as UnregulatedReason] ?? c.unregulated_reason}{c.unregulated_note ? ` — ${c.unregulated_note}` : ''}</p>}
      </div>
      {canChange && <Button variant="outline" size="sm" onClick={() => setOpen(true)}>Change classification</Button>}
    </div>
    <p role="note" className={`mt-3 border-l-4 p-3 text-sm ${route.open ? 'border-primary bg-primary/5' : 'border-warning bg-muted'}`}><span className="font-medium">{route.label}.</span> {route.detail}</p>
    {c.regulated === false && <p className="mt-2 text-xs text-muted-foreground">No statutory deadline applies to unregulated complaints. The case keeps your firm’s standard deadlines as an internal service standard.</p>}
    {open && <Editor c={c} adrName={adrName} onClose={() => setOpen(false)} onSaved={onSaved} />}
  </section>;
}

function Editor({ c, adrName, onClose, onSaved }: { c: C; adrName?: string | null | undefined; onClose: () => void; onSaved: () => Promise<unknown> }) {
  const [regulated, setRegulated] = useState(c.regulated === false ? 'no' : 'yes');
  const [type, setType] = useState<ComplainantType>(asComplainantType(c.complainant_type));
  const [why, setWhy] = useState(c.unregulated_reason ?? '');
  const [note, setNote] = useState(c.unregulated_note ?? '');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const route = adrRoute({ regulated: regulated === 'yes', complainant_type: type, country_code: c.country_code }, adrName);
  const valid = reason.trim().length >= 10 && (regulated === 'yes' || (Object.hasOwn(UNREGULATED_REASONS, why) && (why !== 'other' || note.trim().length > 0)));
  async function save() {
    setBusy(true);
    try {
      const { error } = await supabase.rpc('set_complaint_classification', { _org: c.org_id, _case: c.id, _regulated: regulated === 'yes', _complainant_type: type, _unregulated_reason: (regulated === 'yes' ? null : why) as string, _unregulated_note: (regulated === 'yes' ? null : note.trim() || null) as string, _reason: reason.trim() });
      if (error) { toast.error(error.message); return; }
      await onSaved();
      toast.success('Classification updated.');
      onClose();
    } finally { setBusy(false); }
  }
  return <Dialog open onOpenChange={o => { if (!o && !busy) onClose(); }}>
    <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-lg">
      <DialogHeader><DialogTitle>Change classification</DialogTitle></DialogHeader>
      <div className="min-h-0 space-y-4 overflow-y-auto">
        <AccessibleField label="Regulated?"><Select value={regulated} onValueChange={setRegulated}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="yes">Regulated — about a payment or e-money service</SelectItem><SelectItem value="no">Unregulated</SelectItem></SelectContent></Select></AccessibleField>
        <AccessibleField label="Complainant type"><Select value={type} onValueChange={v => setType(asComplainantType(v))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{Object.entries(COMPLAINANT_TYPES).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></AccessibleField>
        {regulated === 'no' && <>
          <AccessibleField label="Why unregulated"><Select value={why} onValueChange={setWhy}><SelectTrigger><SelectValue placeholder="Select" /></SelectTrigger><SelectContent>{Object.entries(UNREGULATED_REASONS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></AccessibleField>
          <AccessibleField label={why === 'other' ? 'Explanation (required)' : 'Explanation'}><Input maxLength={500} value={note} onChange={e => setNote(e.target.value)} placeholder="No customer personal data" /></AccessibleField>
        </>}
        <p role="note" className={`border-l-4 p-3 text-sm ${route.open ? 'border-primary bg-primary/5' : 'border-warning bg-muted'}`}><span className="font-medium">{route.label}.</span> {route.detail}</p>
        <AccessibleField label="Reason for the change (shown in the timeline)"><Textarea rows={2} maxLength={1000} value={reason} onChange={e => setReason(e.target.value)} /></AccessibleField>
        {reason.length > 0 && reason.trim().length < 10 && <p className="text-xs text-muted-foreground">At least 10 characters.</p>}
      </div>
      <DialogFooter><Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button><Button disabled={busy || !valid} onClick={() => void save()}>{busy ? 'Saving…' : 'Save classification'}</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}
