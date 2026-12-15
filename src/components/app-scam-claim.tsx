import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { formatDay } from '@/lib/dates';
import { money } from '@/lib/format';
import { APP_CAP, REJECT_REASONS, appClaimQuery, claimProblem, claimState, reimbursable, type AppScamClaim } from '@/lib/app-scam';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Textarea } from './ui/textarea';
import { Checkbox } from './ui/checkbox';
import { Label } from './ui/label';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { DateInput } from './date-input';

const TONE = { success: 'text-success', warning: 'text-warning', destructive: 'text-destructive', muted: 'text-muted-foreground' } as const;
type Form = { claimed_on: string; last_payment_on: string; amount_lost: string; payments: string; receiving_psp: string; excess: string; clock_stopped: boolean; stop_reason: string; decision: 'pending' | 'reimbursed' | 'rejected'; decided_on: string; reject_reason: string; reject_note: string; contribution_received_on: string };
const fromRow = (r: AppScamClaim | null, today: string, vulnerable: boolean): Form => ({
  claimed_on: r?.claimed_on ?? today, last_payment_on: r?.last_payment_on ?? today, amount_lost: r ? String(r.amount_lost) : '', payments: r ? String(r.payments) : '1', receiving_psp: r?.receiving_psp ?? '',
  excess: r ? String(r.excess) : vulnerable ? '0' : '100', clock_stopped: r?.clock_stopped ?? false, stop_reason: r?.stop_reason ?? '', decision: (r?.decision as Form['decision']) ?? 'pending',
  decided_on: r?.decided_on ?? today, reject_reason: r?.reject_reason ?? '', reject_note: r?.reject_note ?? '', contribution_received_on: r?.contribution_received_on ?? '',
});

/** Case page, UK only: the APP scam reimbursement claim that sits beside the complaint. */
export function AppScamClaimCard({ orgId, caseId, today, vulnerable, canEdit }: { orgId: string; caseId: string; today: string; vulnerable: boolean; canEdit: boolean }) {
  const qc = useQueryClient();
  const q = useQuery(appClaimQuery(orgId, caseId));
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const claim = q.data ?? null;
  const decided = claim && claim.decision !== 'pending';
  const problem = form ? claimProblem({ ...form, amount_lost: Number(form.amount_lost), excess: Number(form.excess) }, { vulnerable, today, due_on: claim?.due_on ?? null }) : null;
  async function save() {
    if (!form) return;
    setBusy(true);
    const row = decided
      ? { contribution_received_on: form.contribution_received_on || null }
      : { claimed_on: form.claimed_on, last_payment_on: form.last_payment_on, amount_lost: Number(form.amount_lost), payments: Number(form.payments) || 1, receiving_psp: form.receiving_psp.trim() || null, excess: Number(form.excess), clock_stopped: form.clock_stopped, stop_reason: form.clock_stopped ? form.stop_reason.trim() : null, decision: form.decision, decided_on: form.decision === 'pending' ? null : form.decided_on, reject_reason: form.decision === 'rejected' ? form.reject_reason : null, reject_note: form.decision === 'rejected' ? form.reject_note.trim() : null };
    const r = claim ? await supabase.from('app_scam_claims').update(row).eq('id', claim.id) : await supabase.from('app_scam_claims').insert({ ...row, org_id: orgId, complaint_id: caseId } as never);
    setBusy(false);
    if (r.error) { toast.error(r.error.message); return; }
    toast.success('APP scam claim saved.');
    setForm(null);
    await Promise.all([qc.invalidateQueries({ queryKey: ['app-scam-claim', orgId, caseId] }), qc.invalidateQueries({ queryKey: ['timeline', orgId] })]);
  }
  const set = (patch: Partial<Form>) => form && setForm({ ...form, ...patch });
  return <div className="space-y-3 text-sm">
    {claim ? (() => { const s = claimState(claim, today); return <div className="rounded-md border p-3">
      <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-medium">APP scam claim {money('GBP', Number(claim.amount_lost))}</p><p className={`font-medium ${TONE[s.tone]}`}>{s.label}</p></div>{canEdit && <Button size="sm" variant="outline" onClick={() => setForm(fromRow(claim, today, vulnerable))}>{decided ? 'Update contribution' : 'Update'}</Button>}</div>
      <dl className="mt-2 grid grid-cols-2 gap-1 tabular">
        <dt className="text-muted-foreground">Claim made</dt><dd>{formatDay(claim.claimed_on)}</dd>
        <dt className="text-muted-foreground">Decision due</dt><dd>{claim.due_on ? formatDay(claim.due_on) : '–'}{claim.clock_stopped && claim.final_due ? ` · clock stopped, latest ${formatDay(claim.final_due)}` : ''}</dd>
        {claim.decided_on && <><dt className="text-muted-foreground">Decided</dt><dd>{formatDay(claim.decided_on)}</dd></>}
        {claim.decision === 'reimbursed' && <><dt className="text-muted-foreground">Reimbursed</dt><dd>{money('GBP', Number(claim.reimbursed_amount))}{Number(claim.excess) ? ` (excess ${money('GBP', Number(claim.excess))})` : ''}</dd></>}
        {claim.contribution_due != null && <><dt className="text-muted-foreground">Receiving firm's 50%</dt><dd>{money('GBP', Number(claim.contribution_due))}{claim.receiving_psp ? ` from ${claim.receiving_psp}` : ''} · {claim.contribution_received_on ? `received ${formatDay(claim.contribution_received_on)}` : 'outstanding'}</dd></>}
      </dl>
      {claim.stop_reason && <p className="mt-1 text-xs">Clock stopped: {claim.stop_reason}</p>}
      {claim.decision === 'rejected' && <p className="mt-1 text-xs">Refused: {REJECT_REASONS[claim.reject_reason as keyof typeof REJECT_REASONS] ?? claim.reject_reason}. {claim.reject_note}</p>}
      <p className="mt-2 text-xs text-muted-foreground">UK PSR reimbursement rules: decide within 5 business days of the claim (35 if the clock is stopped), up to {money('GBP', APP_CAP)}, excess up to £100 but never for vulnerable customers, the receiving firm pays half.</p>
    </div>; })() : canEdit ? <Button size="sm" variant="outline" onClick={() => setForm(fromRow(null, today, vulnerable))}>Record APP scam claim</Button> : <p className="text-muted-foreground">No APP scam reimbursement claim recorded.</p>}

    <Dialog open={!!form} onOpenChange={o => !o && setForm(null)}><DialogContent className="max-h-[90dvh] overflow-y-auto">
      <DialogHeader><DialogTitle>{decided ? "Receiving firm's contribution" : 'APP scam reimbursement claim'}</DialogTitle></DialogHeader>
      {form && (decided ? <div className="space-y-1"><Label htmlFor="app-contrib">Date the receiving firm paid its half</Label><DateInput id="app-contrib" value={form.contribution_received_on} onChange={e => set({ contribution_received_on: e.target.value })} /></div> : <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label htmlFor="app-claimed">Claim made on</Label><DateInput id="app-claimed" max={today} value={form.claimed_on} onChange={e => set({ claimed_on: e.target.value })} /></div>
          <div className="space-y-1"><Label htmlFor="app-last">Last scam payment</Label><DateInput id="app-last" max={form.claimed_on || today} value={form.last_payment_on} onChange={e => set({ last_payment_on: e.target.value })} /></div>
          <div className="space-y-1"><Label htmlFor="app-amount">Amount lost (GBP)</Label><Input id="app-amount" inputMode="decimal" value={form.amount_lost} onChange={e => set({ amount_lost: e.target.value })} /></div>
          <div className="space-y-1"><Label htmlFor="app-payments">Number of payments</Label><Input id="app-payments" inputMode="numeric" value={form.payments} onChange={e => set({ payments: e.target.value })} /></div>
          <div className="space-y-1"><Label htmlFor="app-psp">Receiving firm</Label><Input id="app-psp" value={form.receiving_psp} onChange={e => set({ receiving_psp: e.target.value })} /></div>
          <div className="space-y-1"><Label htmlFor="app-excess">Excess (GBP, max 100)</Label><Input id="app-excess" inputMode="decimal" disabled={vulnerable} value={form.excess} onChange={e => set({ excess: e.target.value })} />{vulnerable && <p className="text-xs text-muted-foreground">Vulnerable customer: no excess.</p>}</div>
        </div>
        <label className="flex items-center gap-2"><Checkbox checked={form.clock_stopped} onCheckedChange={v => set({ clock_stopped: v === true })} />Clock stopped to gather information</label>
        {form.clock_stopped && <div className="space-y-1"><Label htmlFor="app-stop">What information and from whom</Label><Textarea id="app-stop" rows={2} value={form.stop_reason} onChange={e => set({ stop_reason: e.target.value })} /></div>}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label htmlFor="app-decision">Decision</Label><Select value={form.decision} onValueChange={v => set({ decision: v as Form['decision'] })}><SelectTrigger id="app-decision"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="pending">Not decided yet</SelectItem><SelectItem value="reimbursed">Reimbursed</SelectItem><SelectItem value="rejected">Refused</SelectItem></SelectContent></Select></div>
          {form.decision !== 'pending' && <div className="space-y-1"><Label htmlFor="app-decided">Decided on</Label><DateInput id="app-decided" max={today} value={form.decided_on} onChange={e => set({ decided_on: e.target.value })} /></div>}
        </div>
        {form.decision === 'reimbursed' && Number(form.amount_lost) > 0 && <p className="text-xs tabular">To reimburse: {money('GBP', reimbursable(Number(form.amount_lost), Number(form.excess) || 0))}; the receiving firm owes half.</p>}
        {form.decision === 'rejected' && <><div className="space-y-1"><Label htmlFor="app-reason">Reason</Label><Select value={form.reject_reason} onValueChange={v => set({ reject_reason: v })}><SelectTrigger id="app-reason"><SelectValue placeholder="Choose" /></SelectTrigger><SelectContent>{Object.entries(REJECT_REASONS).filter(([k]) => !(vulnerable && k === 'gross_negligence')).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></div>
          <div className="space-y-1"><Label htmlFor="app-note">Explanation for the file</Label><Textarea id="app-note" rows={3} value={form.reject_note} onChange={e => set({ reject_note: e.target.value })} /></div></>}
      </div>)}
      {form && !decided && problem && <p className="text-sm text-warning">{problem}</p>}
      <DialogFooter><Button variant="outline" onClick={() => setForm(null)}>Cancel</Button><Button disabled={busy || (!decided && !!problem)} onClick={() => void save()}>Save</Button></DialogFooter>
    </DialogContent></Dialog>
  </div>;
}
