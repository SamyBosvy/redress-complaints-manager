import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { miSummary, monthStart, type DeadlineMonth, type RootCauseMonth, type UpholdMonth } from '@/lib/mi';

const MONTH: Intl.DateTimeFormatOptions = { month: 'short', year: 'numeric', timeZone: 'UTC' };
const monthLabel = (m: string) => new Date(`${m}T00:00:00Z`).toLocaleDateString('en-GB', MONTH);
const rate = (v: number | null) => (v === null ? '—' : `${v}%`);

async function load(orgId: string, from: string, to: string) {
  const start = monthStart(from);
  const [u, d, c] = await Promise.all([
    supabase.from('mi_uphold_monthly').select('month,decided,upheld,partially_upheld,not_upheld').eq('org_id', orgId).gte('month', start).lte('month', to),
    supabase.from('mi_deadline_monthly').select('month,falling_due,on_time,late,breached_open,not_yet_due').eq('org_id', orgId).gte('month', start).lte('month', to),
    supabase.from('mi_root_causes_monthly').select('month,root_cause_id,root_cause,complaints,upheld_or_partly').eq('org_id', orgId).gte('month', start).lte('month', to),
  ]);
  const err = u.error ?? d.error ?? c.error;
  if (err) throw err;
  return miSummary((u.data ?? []) as UpholdMonth[], (d.data ?? []) as DeadlineMonth[], (c.data ?? []) as RootCauseMonth[]);
}

/** Management information calculated in the database (views mi_uphold_monthly, mi_deadline_monthly, mi_root_causes_monthly). */
export function MiDashboard({ orgId, from, to }: { orgId: string; from: string; to: string }) {
  const q = useQuery({ queryKey: ['mi-views', orgId, from, to], queryFn: () => load(orgId, from, to), enabled: !!orgId });
  return <Card>
    <CardHeader className="space-y-1">
      <CardTitle className="text-base">Management information</CardTitle>
      <p className="text-sm text-muted-foreground">Calculated in the database from SQL views, by calendar month. Uphold rate counts complaints in the month their final response was sent and leaves out withdrawn complaints. Breach = final response sent after the deadline, or no final response and the deadline has passed.</p>
    </CardHeader>
    <CardContent className="space-y-5">
      {q.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : q.isError ? <p role="alert" className="text-sm text-destructive">Could not load management information.</p> : q.data && <>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Tile label="Uphold rate" value={rate(q.data.upholdRatePct)} note={`${q.data.decided} decided`} />
          <Tile label="Breach rate" value={rate(q.data.breachRatePct)} note={`${q.data.breaches} of ${q.data.assessed} deadlines`} tone={q.data.breachRatePct ? 'bad' : undefined} />
          <Tile label="Top root cause" value={q.data.rootCauses[0]?.name ?? '—'} note={q.data.rootCauses[0] ? `${q.data.rootCauses[0].pctOfTotal}% of closed complaints` : 'No closed complaints'} small />
        </div>
        {q.data.rows.length === 0 ? <p className="text-sm text-muted-foreground">No decided complaints or deadlines in this period.</p> : <div className="grid gap-5 lg:grid-cols-2">
          <section className="min-w-0"><h3 className="mb-2 text-sm font-semibold">By month</h3><div className="overflow-x-auto"><table className="w-full min-w-[26rem] text-sm">
            <thead><tr className="border-b text-left text-muted-foreground"><th scope="col" className="py-2 pr-3 font-medium">Month</th><th scope="col" className="py-2 pr-2 text-right font-medium">Decided</th><th scope="col" className="py-2 pr-2 text-right font-medium">Uphold rate</th><th scope="col" className="py-2 pr-2 text-right font-medium" title="Deadlines that have passed or been met; the breach rate is breaches out of these">Deadlines passed</th><th scope="col" className="py-2 pr-2 text-right font-medium">Breaches</th><th scope="col" className="py-2 text-right font-medium">Breach rate</th></tr></thead>
            <tbody>{q.data.rows.map(r => <tr key={r.month} className="border-b last:border-0"><td className="whitespace-nowrap py-2 pr-3">{monthLabel(r.month)}</td><td className="py-2 pr-2 text-right">{r.decided}</td><td className="py-2 pr-2 text-right">{rate(r.upholdRatePct)}</td><td className="py-2 pr-2 text-right">{r.assessed}</td><td className="py-2 pr-2 text-right">{r.breaches}</td><td className={`py-2 text-right ${r.breachRatePct ? 'text-destructive' : ''}`}>{rate(r.breachRatePct)}</td></tr>)}</tbody>
          </table></div></section>
          <section className="min-w-0"><h3 className="mb-2 text-sm font-semibold">Root causes (closed complaints)</h3>{q.data.rootCauses.length === 0 ? <p className="text-sm text-muted-foreground">No closed complaints in this period.</p> : <ul className="space-y-2">{q.data.rootCauses.slice(0, 6).map(c => <li key={c.name} className="text-sm">
            <div className="flex justify-between gap-3"><span className="min-w-0 truncate">{c.name}</span><span className="shrink-0 tabular text-muted-foreground">{c.complaints} · {c.pctOfTotal}%</span></div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true"><div className="h-full rounded-full bg-primary" style={{ width: `${c.pctOfTotal ?? 0}%` }} /></div>
          </li>)}</ul>}</section>
        </div>}
      </>}
    </CardContent>
  </Card>;
}

function Tile({ label, value, note, tone, small }: { label: string; value: string; note: string; tone?: 'bad' | undefined; small?: boolean }) {
  return <div className="rounded-lg border p-4"><p className="text-sm text-muted-foreground">{label}</p><p className={`mt-1 font-semibold tabular ${small ? 'line-clamp-2 text-lg leading-snug' : 'truncate text-2xl'} ${tone === 'bad' ? 'text-destructive' : ''}`}>{value}</p><p className="text-xs text-muted-foreground tabular">{note}</p></div>;
}
