import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Bot, Download } from 'lucide-react';
import { EmptyState } from '@/components/empty-state';
import { membershipQuery, useMembership } from '@/lib/org';
import { membersQuery } from '@/lib/complaints';
import { pageHead } from '@/lib/settings';
import { formatDateTime } from '@/lib/dates';
import { downloadFile } from '@/lib/csv';
import { AI_MODEL, AI_REGISTER, FEATURES, STATUSES, activityCsv, aiActivityQuery, canSeeAiActivity, describeResult, summariseActivity, type AiFeature, type AiStatus } from '@/lib/ai-activity';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { AccessibleField } from '@/components/accessible-field';
import { UserAvatar } from '@/components/user-avatar';
import { TableSkeleton } from '@/components/table-skeleton';

const PERIODS = { '30': 'Last 30 days', '90': 'Last 90 days', '365': 'Last 12 months' } as const;
const since = (days: string) => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() - Number(days)); return d.toISOString(); };

export const Route = createFileRoute('/_authenticated/app/ai')({
  staticData: { sitemap: false },
  head: () => pageHead('AI activity', 'Every AI call and every staff decision on an AI suggestion, kept as evidence.'),
  loader: async ({ context }) => { const m = await context.queryClient.ensureQueryData(membershipQuery); if (m?.org && canSeeAiActivity(m.role)) await context.queryClient.ensureQueryData(aiActivityQuery(m.org.id, since('30'))); },
  component: AiActivityPage,
});

function AiActivityPage() {
  const m = useMembership();
  if (!m?.org || !canSeeAiActivity(m.role)) return <p>AI activity is available to Team Leads, Org Admins and Compliance.</p>;
  return <AiActivity orgId={m.org.id} />;
}

function AiActivity({ orgId }: { orgId: string }) {
  const [period, setPeriod] = useState<keyof typeof PERIODS>('30');
  const [feature, setFeature] = useState<'all' | AiFeature>('all');
  const from = useMemo(() => since(period), [period]);
  const q = useQuery(aiActivityQuery(orgId, from));
  const members = useQuery(membersQuery(orgId));
  const nameOf = (id: string | null) => id ? members.data?.find(x => x.user_id === id)?.name ?? 'Former member' : 'System';
  const rows = q.data ?? [];
  const shown = feature === 'all' ? rows : rows.filter(r => r.feature === feature);
  const s = summariseActivity(rows);

  return <div className="mx-auto max-w-6xl space-y-6">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold">AI activity</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">Every AI call and every staff decision on an AI suggestion, kept as evidence that a person stays in control. The log holds fingerprints, codes and counts, never the customer's words, the prompt or the AI's text. Nobody can change or delete an entry.</p>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <AccessibleField label="Period"><Select value={period} onValueChange={v => setPeriod(v as keyof typeof PERIODS)}><SelectTrigger className="w-40"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(PERIODS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent></Select></AccessibleField>
        <Button variant="outline" disabled={!rows.length} onClick={() => downloadFile(`ai-activity-${from.slice(0, 10)}.csv`, activityCsv(rows, nameOf))}><Download aria-hidden="true" className="h-4 w-4" />Export CSV</Button>
      </div>
    </div>

    <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
      <Tile k="AI calls" v={String(s.calls)} sub={`${s.completed} completed · ${s.failed} failed · ${s.notRun} not run`} />
      <Tile k="Staff decisions" v={String(s.decisions)} sub={`${s.agreed} agreed · ${s.overruled} overruled`} />
      <Tile k="Agreement with AI" v={s.agreementRate == null ? '–' : `${s.agreementRate}%`} sub="Logged / not a complaint decisions only" />
      <Tile k="Average response" v={s.avgMs == null ? '–' : `${(s.avgMs / 1000).toFixed(1)} s`} sub="Completed calls" />
    </dl>

    <section aria-labelledby="register" className="rounded-lg border bg-card p-4">
      <h2 id="register" className="font-semibold">AI-use register</h2>
      <p className="mt-1 text-sm text-muted-foreground">Model: {AI_MODEL}, through our cloud infrastructure provider. AI never decides, sends or closes anything; Org Admins can switch it off in Settings.</p>
      <div className="mt-3 grid gap-3 md:grid-cols-2">{AI_REGISTER.map(f => <div key={f.feature} className="rounded-md border p-3 text-sm">
        <p className="font-medium">{f.feature}</p>
        <p className="mt-1">{f.purpose}</p>
        <p className="mt-2"><span className="text-muted-foreground">Sent to the AI: </span>{f.sent}</p>
        <p className="mt-1"><span className="text-muted-foreground">Limits: </span>{f.limits}</p>
      </div>)}</div>
    </section>

    <section aria-labelledby="log" className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="log" className="font-semibold">Log</h2>
        <AccessibleField label="Show"><Select value={feature} onValueChange={v => setFeature(v as typeof feature)}><SelectTrigger className="w-48"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Everything</SelectItem>{Object.entries(FEATURES).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent></Select></AccessibleField>
      </div>
      {q.isPending ? <TableSkeleton rows={6} columns={5} /> : q.isError ? <p className="text-sm text-destructive">Could not load the AI activity log.</p> : shown.length === 0 ? <EmptyState icon={Bot} title="No AI activity in this period" description="Each time someone runs AI triage, checks a letter or asks for a case summary, it is logged here with the model used and whether the person agreed. Try a wider period, or run an assessment on the Triage page." /> :
        <div className="table-scroll overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs uppercase text-muted-foreground"><tr><th className="px-3 py-2">When</th><th className="px-3 py-2">What</th><th className="px-3 py-2">Who</th><th className="px-3 py-2">Result</th><th className="px-3 py-2">Evidence</th></tr></thead>
            <tbody>{shown.map(r => <tr key={r.id} className="border-t align-top">
              <td className="whitespace-nowrap px-3 py-2">{formatDateTime(r.occurred_at)}</td>
              <td className="px-3 py-2">{FEATURES[r.feature as AiFeature] ?? r.feature}{r.status !== 'ok' && r.status !== 'recorded' && <span className="block text-xs text-warning">{STATUSES[r.status as AiStatus] ?? r.status}</span>}</td>
              <td className="px-3 py-2"><span className="inline-flex items-center gap-2"><UserAvatar seed={r.user_id} name={nameOf(r.user_id)} size="xs" />{nameOf(r.user_id)}</span></td>
              <td className="px-3 py-2">{describeResult(r)}</td>
              <td className="px-3 py-2 font-mono text-xs text-muted-foreground">{r.feature === 'human_review' ? `triage ${r.triage_id?.slice(0, 8) ?? ''}` : <>
                {r.input_sha256 && <span className="block" title={r.input_sha256}>input {r.input_sha256.slice(0, 12)} · {r.input_chars} chars{r.redactions ? ` · ${r.redactions} hidden` : ''}</span>}
                {r.prompt_sha256 && <span className="block" title={r.prompt_sha256}>prompt {r.prompt_sha256.slice(0, 12)}</span>}
                {r.duration_ms != null && <span className="block">{(r.duration_ms / 1000).toFixed(1)} s</span>}
              </>}</td>
            </tr>)}</tbody>
          </table>
        </div>}
    </section>
  </div>;
}

function Tile({ k, v, sub }: { k: string; v: string; sub: string }) {
  return <div className="rounded-lg border bg-card p-3"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="tabular text-2xl font-semibold">{v}</dd><dd className="text-xs text-muted-foreground">{sub}</dd></div>;
}
