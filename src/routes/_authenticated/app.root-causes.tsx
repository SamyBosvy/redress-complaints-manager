import { useState } from 'react';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { Target, TrendingDown, TrendingUp } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { membershipQuery, useMembership } from '@/lib/org';
import { membersQuery } from '@/lib/complaints';
import { firmDate } from '@/lib/reopening';
import { formatDay } from '@/lib/dates';
import { EFFECTIVE_LABELS, STATE_LABELS, actionState, beforeAfter, canManageActions, causeTrend, rootCauseActionsQuery, type RootCauseAction } from '@/lib/root-cause-actions';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DateInput } from '@/components/date-input';
import { EmptyState } from '@/components/empty-state';
import { TableSkeleton } from '@/components/table-skeleton';
import { confirmAction } from '@/components/confirm-dialog';

export const Route = createFileRoute('/_authenticated/app/root-causes')({
  staticData: { sitemap: false },
  loader: async ({ context }) => {
    const m = await context.queryClient.ensureQueryData(membershipQuery);
    if (m?.org) await Promise.all([context.queryClient.ensureQueryData(rootCauseActionsQuery(m.org.id)), context.queryClient.ensureQueryData(membersQuery(m.org.id))]);
  },
  head: () => ({ meta: [{ title: 'Root causes — Redress' }, { name: 'description', content: 'Fix the causes behind complaints and check that the fix worked.' }] }),
  pendingComponent: () => <TableSkeleton columns={4} />,
  component: RootCausesPage,
});

type Draft = { cause: string; title: string; action: string; owner: string; due: string };

function RootCausesPage() {
  const m = useMembership();
  if (!m?.org) return null;
  return <RootCauses org={m.org.id} zone={m.org.time_zone} role={m.role} userId={m.user.id} />;
}

function RootCauses({ org, zone, role, userId }: { org: string; zone: string; role: string | null; userId: string }) {
  const qc = useQueryClient();
  const { data } = useSuspenseQuery(rootCauseActionsQuery(org));
  const { data: members } = useSuspenseQuery(membersQuery(org));
  const today = firmDate(new Date(), zone);
  const manage = canManageActions(role);
  const trend = causeTrend(data.complaints, today);
  const nameOf = (id: string | null) => members.find(x => x.user_id === id)?.name ?? 'Unassigned';
  const causeName = (id: string) => data.causes.find(c => c.id === id)?.name ?? 'Root cause';
  const [draft, setDraft] = useState<Draft | null>(null);
  const [finish, setFinish] = useState<RootCauseAction | null>(null);
  const [review, setReview] = useState<RootCauseAction | null>(null);
  const [text, setText] = useState('');
  const [result, setResult] = useState<'yes' | 'partly' | 'no'>('yes');
  const [busy, setBusy] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ['root-cause-actions', org] });
  async function run(fn: () => PromiseLike<{ error: { message: string } | null }>, ok: string) {
    setBusy(true);
    const { error } = await fn();
    setBusy(false);
    if (error) { toast.error(error.message); return false; }
    toast.success(ok); await refresh(); return true;
  }
  const rows = data.causes.filter(c => c.active || data.actions.some(a => a.root_cause_id === c.id))
    .map(c => ({ ...c, t: trend.get(c.id) ?? { recent: 0, prior: 0 }, actions: data.actions.filter(a => a.root_cause_id === c.id) }))
    .sort((a, b) => b.t.recent - a.t.recent || a.sort_order - b.sort_order);

  return <div className="mx-auto max-w-5xl space-y-6">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div><h1 className="text-2xl font-semibold">Root causes</h1><p className="mt-1 max-w-2xl text-sm text-muted-foreground">Why complaints happen, what is being changed, and whether the change worked. Finding the cause is not the end: each action needs an owner, evidence that it was done, and a check that complaints went down.</p></div>
      {manage && <Button onClick={() => setDraft({ cause: rows[0]?.id ?? '', title: '', action: '', owner: userId, due: '' })}>Add an action</Button>}
    </header>

    {rows.length === 0 ? <EmptyState icon={Target} title="No root causes set up" description="Root causes are recorded when a complaint is closed. Org Admins manage the list in Settings → Root causes." /> :
      <ul className="space-y-4">{rows.map(c => <li key={c.id} className="rounded-lg border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">{c.name}</h2>
          <p className="flex items-center gap-1.5 text-sm tabular text-muted-foreground">{c.t.recent > c.t.prior ? <TrendingUp aria-hidden="true" className="size-4 text-warning" /> : c.t.recent < c.t.prior ? <TrendingDown aria-hidden="true" className="size-4 text-success" /> : null}{c.t.recent} complaints in the last 90 days · {c.t.prior} in the 90 before</p>
        </div>
        {c.actions.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">No action recorded yet.</p> : <ul className="mt-3 divide-y">{c.actions.map(a => {
          const st = actionState(a, today);
          const ba = a.done_on ? beforeAfter(data.complaints, c.id, a.done_on, today) : null;
          const mine = manage || a.owner === userId;
          return <li key={a.id} className="space-y-1.5 py-3 text-sm">
            <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{a.title}</span><Badge variant={st === 'overdue' || st === 'check_due' ? 'destructive' : st === 'reviewed' ? 'secondary' : 'outline'}>{STATE_LABELS[st]}</Badge>{a.effective && <Badge variant="outline">{EFFECTIVE_LABELS[a.effective as keyof typeof EFFECTIVE_LABELS]}</Badge>}</div>
            <p className="text-muted-foreground">{a.action}</p>
            <p className="text-xs text-muted-foreground tabular">Owner: {nameOf(a.owner)} · due {formatDay(a.due_on)}{a.done_on ? ` · done ${formatDay(a.done_on)}` : ''}{a.check_on ? ` · check ${formatDay(a.check_on)}` : ''}</p>
            {a.evidence && <p className="text-xs"><span className="font-medium">Evidence:</span> {a.evidence}</p>}
            {ba && <p className="text-xs tabular"><span className="font-medium">Before and after:</span> {ba.beforeRate} complaints per 30 days in the {ba.days} days before, {ba.afterRate} since ({ba.before} → {ba.after}).</p>}
            {a.effectiveness_note && <p className="text-xs"><span className="font-medium">Review:</span> {a.effectiveness_note}</p>}
            <div className="flex flex-wrap gap-2 pt-1">
              {a.status === 'open' && mine && <Button size="sm" variant="outline" disabled={busy} onClick={() => { setFinish(a); setText(''); }}>Mark as done</Button>}
              {a.status === 'open' && manage && <Button size="sm" variant="ghost" disabled={busy} onClick={async () => { if (await confirmAction({ title: `Cancel "${a.title}"?`, description: 'The action stays on record as cancelled.', confirmLabel: 'Cancel action', destructive: true })) await run(() => supabase.from('root_cause_actions').update({ status: 'cancelled' }).eq('id', a.id), 'Action cancelled.'); }}>Cancel</Button>}
              {st === 'check_due' && manage && <Button size="sm" disabled={busy} onClick={() => { setReview(a); setText(''); setResult('yes'); }}>Review effectiveness</Button>}
            </div>
          </li>;
        })}</ul>}
        <p className="mt-2 text-xs"><Link to="/app" search={{ tab: 'all', root_cause: c.name }} className="text-primary underline-offset-2 hover:underline">See the complaints<span className="sr-only"> with cause {c.name}</span></Link></p>
      </li>)}</ul>}

    <Dialog open={!!draft} onOpenChange={o => !o && setDraft(null)}><DialogContent>
      <DialogHeader><DialogTitle>Add an action</DialogTitle></DialogHeader>
      {draft && <div className="space-y-3">
        <div className="space-y-1"><Label htmlFor="rca-cause">Root cause</Label><Select value={draft.cause} onValueChange={cause => setDraft({ ...draft, cause })}><SelectTrigger id="rca-cause"><SelectValue placeholder="Choose" /></SelectTrigger><SelectContent>{data.causes.filter(c => c.active).map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-1"><Label htmlFor="rca-title">Title</Label><Input id="rca-title" maxLength={200} value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} /></div>
        <div className="space-y-1"><Label htmlFor="rca-action">What will change</Label><Textarea id="rca-action" rows={3} maxLength={2000} value={draft.action} onChange={e => setDraft({ ...draft, action: e.target.value })} /></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label htmlFor="rca-owner">Owner</Label><Select value={draft.owner} onValueChange={owner => setDraft({ ...draft, owner })}><SelectTrigger id="rca-owner"><SelectValue /></SelectTrigger><SelectContent>{members.map(x => <SelectItem key={x.user_id} value={x.user_id}>{x.name}</SelectItem>)}</SelectContent></Select></div>
          <div className="space-y-1"><Label htmlFor="rca-due">Due</Label><DateInput id="rca-due" min={today} value={draft.due} onChange={e => setDraft({ ...draft, due: e.target.value })} /></div>
        </div>
      </div>}
      <DialogFooter><Button variant="outline" onClick={() => setDraft(null)}>Cancel</Button><Button disabled={busy || !draft || !draft.cause || draft.title.trim().length < 5 || draft.action.trim().length < 10 || !draft.due} onClick={async () => { if (draft && await run(() => supabase.from('root_cause_actions').insert({ org_id: org, root_cause_id: draft.cause, title: draft.title.trim(), action: draft.action.trim(), owner: draft.owner || null, due_on: draft.due }), 'Action added.')) setDraft(null); }}>Add action</Button></DialogFooter>
    </DialogContent></Dialog>

    <Dialog open={!!finish} onOpenChange={o => !o && setFinish(null)}><DialogContent>
      <DialogHeader><DialogTitle>Mark as done — {finish?.title}</DialogTitle></DialogHeader>
      <p className="text-sm text-muted-foreground">The effectiveness check is set for 90 days from today.</p>
      <div className="space-y-1"><Label htmlFor="rca-evidence">Evidence that the change was made</Label><Textarea id="rca-evidence" rows={3} maxLength={2000} value={text} onChange={e => setText(e.target.value)} placeholder="Release note, policy version, training record…" /></div>
      <DialogFooter><Button variant="outline" onClick={() => setFinish(null)}>Cancel</Button><Button disabled={busy || text.trim().length < 10} onClick={async () => { if (finish && await run(() => supabase.from('root_cause_actions').update({ status: 'done', evidence: text.trim() }).eq('id', finish.id), 'Action marked as done.')) setFinish(null); }}>Mark as done</Button></DialogFooter>
    </DialogContent></Dialog>

    <Dialog open={!!review} onOpenChange={o => !o && setReview(null)}><DialogContent>
      <DialogHeader><DialogTitle>Did it work? — {review?.title}</DialogTitle></DialogHeader>
      {review?.done_on && (() => { const ba = beforeAfter(data.complaints, review.root_cause_id, review.done_on, today); return <p className="text-sm tabular">{causeName(review.root_cause_id)}: {ba.beforeRate} complaints per 30 days before, {ba.afterRate} since.</p>; })()}
      <div className="space-y-1"><Label htmlFor="rca-result">Result</Label><Select value={result} onValueChange={v => setResult(v as typeof result)}><SelectTrigger id="rca-result"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(EFFECTIVE_LABELS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent></Select></div>
      <div className="space-y-1"><Label htmlFor="rca-review">What the figures and the team show</Label><Textarea id="rca-review" rows={3} maxLength={2000} value={text} onChange={e => setText(e.target.value)} /></div>
      <p className="text-xs text-muted-foreground">Once recorded, the action is locked.</p>
      <DialogFooter><Button variant="outline" onClick={() => setReview(null)}>Cancel</Button><Button disabled={busy || text.trim().length < 10} onClick={async () => { if (review && await run(() => supabase.from('root_cause_actions').update({ effective: result, effectiveness_note: text.trim() }).eq('id', review.id), 'Review recorded.')) setReview(null); }}>Record review</Button></DialogFooter>
    </DialogContent></Dialog>
  </div>;
}
