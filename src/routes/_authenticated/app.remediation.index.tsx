import { HandCoins } from 'lucide-react';
import { EmptyState } from '@/components/empty-state';
import { money } from '@/lib/format';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { membershipQuery, useMembership } from '@/lib/org';
import { pageHead } from '@/lib/settings';
import { formatDay } from '@/lib/dates';
import { APPROACH, PROGRAMME_STATUS, canManageRemediation, canSeeRemediation, programmesQuery } from '@/lib/remediation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { AccessibleField } from '@/components/accessible-field';

export const Route = createFileRoute('/_authenticated/app/remediation/')({
  staticData: { sitemap: false },
  head: () => pageHead('Remediation', 'Putting things right for every customer a root cause affected.'),
  loader: async ({ context }) => { const m = await context.queryClient.ensureQueryData(membershipQuery); if (m?.org && canSeeRemediation(m.role)) await context.queryClient.ensureQueryData(programmesQuery(m.org.id)); },
  component: RemediationPage,
});

function RemediationPage() {
  const m = useMembership();
  if (!m?.org || !canSeeRemediation(m.role)) return <p>Remediation is available to Team Leads, Org Admins and Compliance.</p>;
  return <Programmes orgId={m.org.id} manage={canManageRemediation(m.role)} />;
}

function Programmes({ orgId, manage }: { orgId: string; manage: boolean }) {
  const { data = [] } = useQuery(programmesQuery(orgId));
  const [adding, setAdding] = useState(false);
  return <div className="mx-auto max-w-5xl space-y-6">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><h1 className="text-2xl font-semibold">Remediation</h1><p className="mt-1 text-sm text-muted-foreground">Put things right for every customer a root cause affected, including those who never complained (DISP 1.3.3R).</p></div>
      {manage && !adding && <Button onClick={() => setAdding(true)}>New programme</Button>}
    </div>
    {adding && <NewProgramme orgId={orgId} onClose={() => setAdding(false)} />}
    {data.length === 0 ? <EmptyState icon={HandCoins} title="No remediation programmes yet" description="When one problem has affected many customers, a programme tracks putting it right for each of them, including people who never complained. Start one here, or from a systemic issue reviewed as &quot;fix the cause&quot; in Reports." /> :
      <ul className="space-y-3">{data.map(p => <li key={p.id} className="rounded-lg border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0"><Link to="/app/remediation/$id" params={{ id: p.id }} className="font-semibold underline-offset-2 hover:underline">{p.title}</Link><p className="text-xs text-muted-foreground">Started {formatDay(p.created_at)}{p.approved_at ? ` · approved ${formatDay(p.approved_at)}` : ' · not approved yet'}</p></div>
          <Badge variant={p.status === 'complete' ? 'secondary' : 'outline'}>{PROGRAMME_STATUS[p.status as keyof typeof PROGRAMME_STATUS] ?? p.status}</Badge>
        </div>
        <div className="mt-3 flex items-center gap-3 text-sm tabular"><Progress value={p.summary.percentDone} className="h-2 max-w-xs" aria-label={`${p.summary.percentDone}% of customers dealt with`} /><span>{p.summary.done} of {p.summary.total} customers dealt with · {p.summary.nonComplainants} did not complain</span></div>
        {p.summary.totals.length > 0 && <p className="mt-1 text-sm tabular text-muted-foreground">{p.summary.totals.map(t => `${money(t.currency,t.paid)} paid of ${money(t.currency,t.owed)}`).join(' · ')}</p>}
      </li>)}</ul>}
  </div>;
}

function NewProgramme({ orgId, onClose }: { orgId: string; onClose: () => void }) {
  const qc = useQueryClient(); const navigate = useNavigate();
  const [v, setV] = useState({ title: '', cause: '', scope: '', approach: 'opt_out' });
  const [busy, setBusy] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (v.title.trim().length < 3 || v.cause.trim().length < 10) { toast.error('Give a title and describe the cause (at least 10 characters).'); return; }
    setBusy(true);
    const { data, error } = await supabase.from('remediation_programmes').insert({ org_id: orgId, title: v.title.trim(), cause: v.cause.trim(), scope: v.scope.trim() || null, approach: v.approach }).select('id').single();
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    await qc.invalidateQueries({ queryKey: ['remediation', orgId] });
    void navigate({ to: '/app/remediation/$id', params: { id: data.id } });
  }
  return <form onSubmit={save} className="space-y-4 rounded-lg border bg-card p-4">
    <h2 className="font-semibold">New remediation programme</h2>
    <AccessibleField label="Title"><Input required maxLength={200} value={v.title} onChange={e => setV({ ...v, title: e.target.value })} /></AccessibleField>
    <AccessibleField label="What went wrong (the root cause)"><Textarea required maxLength={4000} value={v.cause} onChange={e => setV({ ...v, cause: e.target.value })} /></AccessibleField>
    <AccessibleField label="Who is in scope"><Textarea maxLength={4000} placeholder="For example: every customer charged the fee between 1 and 30 November, whether or not they complained" value={v.scope} onChange={e => setV({ ...v, scope: e.target.value })} /></AccessibleField>
    <AccessibleField label="How customers get redress"><Select value={v.approach} onValueChange={x => setV({ ...v, approach: x })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{Object.entries(APPROACH).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></AccessibleField>
    <div className="flex gap-2"><Button type="submit" disabled={busy}>Create programme</Button><Button type="button" variant="outline" onClick={onClose}>Cancel</Button></div>
  </form>;
}
