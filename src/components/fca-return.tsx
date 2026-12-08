import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { buildFcaReturn, fcaCsvRows, fcaPeriods, fcaReturnQuery } from '@/lib/fca-return';
import { firmDate } from '@/lib/reopening';
import { formatDay } from '@/lib/dates';
import { downloadFile, toCsv } from '@/lib/csv';
import { Button } from './ui/button';
import { Label } from './ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';

const gbp = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(n);

/** Draft UK FCA complaints return (COM001) for the payment services and e-money section, from UK complaints. */
export function FcaReturn({ orgId, firm, zone }: { orgId: string; firm: string; zone: string }) {
  const q = useQuery(fcaReturnQuery(orgId));
  const today = firmDate(new Date().toISOString(), zone);
  const periods = useMemo(() => fcaPeriods(today, new Set(q.data?.holidays ?? [])), [today, q.data?.holidays]);
  const [pick, setPick] = useState(0);
  const period = periods[Math.min(pick, periods.length - 1)];
  if (q.isPending) return <p role="status" className="text-sm text-muted-foreground">Loading UK complaints…</p>;
  if (q.isError || !period) return <p role="alert" className="text-sm text-destructive">Could not load the UK return.</p>;
  const r = buildFcaReturn(q.data, period, zone);
  const tile = (label: string, value: string | number) => <div className="rounded-md border p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-lg font-semibold tabular">{value}</p></div>;
  const table = (title: string, rows: { label: string; opened: number; closed: number; upheld: number; fos: number }[]) => <div className="min-w-0">
    <h3 className="mb-2 text-sm font-semibold">{title}</h3>
    {rows.length ? <div className="overflow-x-auto rounded-md border"><table className="w-full text-sm"><thead className="bg-muted/50 text-left text-xs text-muted-foreground"><tr><th scope="col" className="px-3 py-2 font-medium">Row</th><th scope="col" className="px-3 py-2 text-right font-medium">Opened</th><th scope="col" className="px-3 py-2 text-right font-medium">Closed</th><th scope="col" className="px-3 py-2 text-right font-medium">Upheld</th><th scope="col" className="px-3 py-2 text-right font-medium">To FOS</th></tr></thead>
      <tbody>{rows.map(x => <tr key={x.label} className="border-t"><th scope="row" className="px-3 py-1.5 text-left font-normal">{x.label}</th><td className="px-3 py-1.5 text-right">{x.opened}</td><td className="px-3 py-1.5 text-right">{x.closed}</td><td className="px-3 py-1.5 text-right">{x.upheld}</td><td className="px-3 py-1.5 text-right">{x.fos}</td></tr>)}</tbody></table></div>
      : <p className="text-sm text-muted-foreground">Nothing to report.</p>}
  </div>;
  return <div className="space-y-5">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="space-y-1"><Label htmlFor="fca-period">Reporting period</Label>
        <Select value={String(pick)} onValueChange={v => setPick(Number(v))}><SelectTrigger id="fca-period" className="w-72"><SelectValue /></SelectTrigger><SelectContent>{periods.map((p, i) => <SelectItem key={p.from} value={String(i)}>{p.label}</SelectItem>)}</SelectContent></Select>
      </div>
      <Button variant="outline" onClick={() => downloadFile(`fca-complaints-return-${period.from}-to-${period.to}.csv`, toCsv(fcaCsvRows(r, firm)))}><Download aria-hidden="true" className="h-4 w-4" />Export draft CSV</Button>
    </div>
    <p className="text-sm">Submit on RegData by <span className="font-medium">{formatDay(period.due)}</span> (30 business days after {formatDay(period.to)}).{r.nil && <span className="ml-2 rounded bg-success/10 px-1.5 py-0.5 text-xs font-medium text-success">Nil return</span>}{r.publishable && <span className="ml-2 rounded bg-warning/10 px-1.5 py-0.5 text-xs font-medium text-warning">500+ complaints: the FCA publishes your figures</span>}</p>
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      {tile('Outstanding at start', r.outstandingAtStart)}{tile('Opened', r.opened)}{tile('Closed', r.closed)}{tile('Upheld', r.upheld)}{tile('To the FOS', r.fos)}{tile('Redress paid', gbp(r.redress.total))}
    </div>
    <div className="grid gap-5 lg:grid-cols-2">
      <div><h3 className="mb-2 text-sm font-semibold">Closed — how long it took{r.closedBySrc > 0 && <span className="ml-2 text-xs font-normal text-muted-foreground">{r.closedBySrc} by summary resolution communication</span>}</h3><dl className="divide-y rounded-md border text-sm">{r.timeliness.map(t => <div key={t.bucket} className="flex justify-between gap-3 px-3 py-1.5"><dt>{t.bucket}</dt><dd className="tabular">{t.count}</dd></div>)}</dl></div>
      <div><h3 className="mb-2 text-sm font-semibold">Redress and vulnerability</h3><dl className="divide-y rounded-md border text-sm">
        {([['Highest redress paid', gbp(r.redress.highest)], ['On upheld complaints', gbp(r.redress.upheldTotal)], ['On complaints not upheld', gbp(r.redress.notUpheldTotal)], ['Opened by vulnerable consumers', r.vulnerability.opened], ['Closed for vulnerable consumers', r.vulnerability.closed], ['Opened: failure to respond to vulnerability', r.vulnerability.failureOpened], ['Closed: failure to respond to vulnerability', r.vulnerability.failureClosed]] as const).map(([k, v]) => <div key={k} className="flex justify-between gap-3 px-3 py-1.5"><dt>{k}</dt><dd className="tabular">{v}</dd></div>)}
      </dl>{r.redress.otherCurrencies.length > 0 && <p className="mt-1 text-xs text-muted-foreground">Redress in {r.redress.otherCurrencies.join(', ')} is not in the GBP totals.</p>}</div>
    </div>
    <div className="grid gap-5 lg:grid-cols-2">{table('By payment service', r.services)}{table('By complaint focus', r.focus)}</div>
    <p className="text-xs text-muted-foreground">Draft from your UK (GB) complaints{r.excludedUnregulated ? `; ${r.excludedUnregulated} unregulated excluded` : ''}. Closed = first final response sent (or closure for withdrawn complaints and summary resolutions); upheld includes partially upheld; redress includes goodwill. Row labels follow PS25/19 — match them to the COM001 Data Reference Guide before you submit.</p>
  </div>;
}
