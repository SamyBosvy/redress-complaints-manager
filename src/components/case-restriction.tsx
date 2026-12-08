import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, LockOpen, X } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { caseAccessQuery, canManageRestriction, grantableMembers, restrictionError, restrictionReasonProblem, whoCanSee } from '@/lib/case-restriction';
import { formatDay } from '@/lib/dates';
import { Button } from './ui/button';
import { Textarea } from './ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { AccessibleField } from './accessible-field';
import { confirmAction } from './confirm-dialog';

type Member = { user_id: string; role: string; active?: boolean | null; name: string };
type Restriction = { id: string; org_id: string; assigned_to: string | null; restricted: boolean | null; restricted_reason: string | null; restricted_at: string | null; restricted_by: string | null };

/** Header badge shown to everyone who can open a restricted case. */
export function RestrictedBadge({ restricted }: { restricted: boolean | null | undefined }) {
  if (!restricted) return null;
  return <span className="inline-flex items-center gap-1 rounded border border-destructive/40 bg-destructive/10 px-2 py-1 text-xs font-medium text-destructive"><Lock aria-hidden="true" className="h-3 w-3" />Restricted</span>;
}

/** Case page card: restrict the complaint to named people (Team Leads and Org Admins manage it). */
export function CaseRestriction({ c, role, members, onSaved }: { c: Restriction; role: string | null | undefined; members: readonly Member[]; onSaved: () => Promise<unknown> }) {
  const manage = canManageRestriction(role);
  const qc = useQueryClient();
  const access = useQuery({ ...caseAccessQuery(c.org_id, c.id), enabled: Boolean(c.restricted) });
  const [dialog, setDialog] = useState<'restrict' | 'lift' | 'grant' | null>(null);
  const [reason, setReason] = useState('');
  const [person, setPerson] = useState('');
  const [busy, setBusy] = useState(false);
  const nameOf = (u: string | null) => members.find(m => m.user_id === u)?.name ?? 'Unknown user';
  if (!c.restricted && !manage) return null;
  const rows = access.data ?? [];
  const who = whoCanSee(members, rows, c.assigned_to);
  const grantable = grantableMembers(members, rows, c.assigned_to);
  const close = () => { setDialog(null); setReason(''); setPerson(''); };
  const refresh = async () => { await Promise.all([onSaved(), qc.invalidateQueries({ queryKey: ['case-access', c.org_id, c.id] }), qc.invalidateQueries({ queryKey: ['restricted-cases', c.org_id] })]); };
  const run = async (fn: () => PromiseLike<{ error: unknown }>, done: string) => {
    setBusy(true);
    try { const { error } = await fn(); if (error) throw error; toast.success(done); close(); await refresh(); }
    catch (e) { toast.error(restrictionError(e)); }
    finally { setBusy(false); }
  };
  const problem = dialog === 'grant' ? (person ? restrictionReasonProblem(reason, 5) : 'Choose a person.') : restrictionReasonProblem(reason);

  return <div className="space-y-3 text-sm">
    {c.restricted ? <>
      <p className="flex items-start gap-2"><Lock aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-destructive" /><span><span className="font-medium">Restricted.</span> Only the people below can open this complaint, its letters, notes and files. It is hidden from everyone else's queue, search and reports.</span></p>
      <p className="rounded bg-muted px-2 py-1"><span className="text-muted-foreground">Reason: </span>{c.restricted_reason}{c.restricted_at ? <span className="text-muted-foreground"> · {nameOf(c.restricted_by)}, {formatDay(c.restricted_at)}</span> : null}</p>
      <div>
        <p className="text-xs font-medium text-muted-foreground">Always (Team Leads, Org Admins, handler)</p>
        <p>{who.automatic.map(m => m.name).join(', ') || '–'}</p>
      </div>
      <div>
        <p className="text-xs font-medium text-muted-foreground">Given access by name</p>
        {access.isPending ? <p className="text-muted-foreground">Loading…</p> : rows.length === 0 ? <p className="text-muted-foreground">Nobody else.</p> : <ul className="space-y-1">
          {rows.map(a => <li key={a.user_id} className="flex items-start justify-between gap-2 rounded border px-2 py-1">
            <span><span className="font-medium">{nameOf(a.user_id)}</span><span className="block text-xs text-muted-foreground">{a.reason} · {formatDay(a.granted_at)}</span></span>
            {manage && <Button size="icon" variant="ghost" className="h-6 w-6 shrink-0" aria-label={`Remove access for ${nameOf(a.user_id)}`} disabled={busy} onClick={async () => {
              if (!await confirmAction({ title: `Remove access for ${nameOf(a.user_id)}?`, description: 'They will no longer be able to open this complaint.', confirmLabel: 'Remove access', destructive: true })) return;
              await run(() => supabase.rpc('revoke_case_access', { _org: c.org_id, _case: c.id, _user: a.user_id }), 'Access removed');
            }}><X aria-hidden="true" className="h-4 w-4" /></Button>}
          </li>)}
        </ul>}
      </div>
      {manage && <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={!grantable.length} onClick={() => setDialog('grant')}>Give access</Button>
        <Button size="sm" variant="outline" onClick={() => setDialog('lift')}><LockOpen aria-hidden="true" className="h-4 w-4" />Remove restriction</Button>
      </div>}
    </> : <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-muted-foreground">Everyone in the firm can see this complaint.</p>
      <Button size="sm" variant="outline" onClick={() => setDialog('restrict')}><Lock aria-hidden="true" className="h-4 w-4" />Restrict access</Button>
    </div>}

    {dialog && <Dialog open onOpenChange={open => { if (!open) close(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{dialog === 'restrict' ? 'Restrict this complaint' : dialog === 'lift' ? 'Remove the restriction' : 'Give access by name'}</DialogTitle>
          <DialogDescription>{dialog === 'restrict' ? 'Only Team Leads, Org Admins, the handler and people you name will see it. Use this for complaints about staff, people in the public eye or cases under legal review.' : dialog === 'lift' ? 'Everyone in the firm will see the complaint again. Named access is removed.' : 'This person will see the complaint, its letters, notes and files.'}</DialogDescription>
        </DialogHeader>
        {dialog === 'grant' && <AccessibleField label="Person"><Select value={person} onValueChange={setPerson}><SelectTrigger><SelectValue placeholder="Choose a person" /></SelectTrigger><SelectContent>{grantable.map(m => <SelectItem key={m.user_id} value={m.user_id}>{m.name}</SelectItem>)}</SelectContent></Select></AccessibleField>}
        <AccessibleField label="Reason (shown in the timeline and audit trail)"><Textarea value={reason} maxLength={500} rows={3} onChange={e => setReason(e.target.value)} /></AccessibleField>
        {problem && reason.length > 0 && <p className="text-sm text-muted-foreground">{problem}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={close}>Cancel</Button>
          <Button disabled={busy || !!problem} onClick={() => run(
            () => dialog === 'grant' ? supabase.rpc('grant_case_access', { _org: c.org_id, _case: c.id, _user: person, _reason: reason.trim() }) : supabase.rpc('set_case_restriction', { _org: c.org_id, _case: c.id, _restricted: dialog === 'restrict', _reason: reason.trim() }),
            dialog === 'grant' ? 'Access given' : dialog === 'restrict' ? 'Complaint restricted' : 'Restriction removed')}>
            {dialog === 'grant' ? 'Give access' : dialog === 'restrict' ? 'Restrict' : 'Remove restriction'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>}
  </div>;
}
