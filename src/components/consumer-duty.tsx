import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { fcaReturnQuery } from '@/lib/fca-return';
import { buildDutyReport, dutyCsvRows, dutyPeriods, type DutyMetrics } from '@/lib/consumer-duty';
import { firmDate } from '@/lib/reopening';
import { formatDay } from '@/lib/dates';
import { downloadFile, toCsv } from '@/lib/csv';
import { Button } from './ui/button';
import { Label } from './ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';

const gbp = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(n);
const pct = (v: number | null) => v == null ? '–' : `${v}%`;
const COLS = ['Opened', 'Closed', 'Upheld', 'On time', 'Avg days to answer', 'To the FOS', 'Redress', 'QA fails', 'Vulnerable'];

/** Consumer Duty outcomes monitoring (PRIN 2A.9) from UK complaints, for the annual board report (PRIN 2A.8). */
export function ConsumerDuty({ orgId, firm, zone }: { orgId: string; firm: string; zone: string }) {
  const q = useQuery(fcaReturnQuery(orgId));
  const today = firmDate(new Date().toISOString(), zone);
  const periods = useMemo(() => dutyPeriods(today), [today]);
  const [pick, setPick] = useState(0);
  const period = periods[pick] ?? periods[0]!;
  if (q.isPending) return <p role="status" className="text-sm text-muted-foreground">Loading UK complaints…</p>;
  if (q.isError) return <p role="alert" className="text-sm text-destructive">Could not load the Consumer Duty figures.</p>;
  const r = buildDutyReport(q.data, period, zone);
  const cells = (m: DutyMetrics) => [m.opened, m.closed, pct(m.upheldRate), pct(m.onTimeRate), m.avgDays ?? '–', m.fos, gbp(m.redress), m.qaFailed, m.vulnerable];
  const table = (caption: string, rows: { key: string; name: ReactNode; m: DutyMetrics; strong?: boolean }[]) => (
    <div className="max-w-full overflow-x-auto rounded-md border">
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-muted/50 text-left text-xs text-muted-foreground"><tr><th scope="col" className="px-3 py-2 font-medium">Group</th>{COLS.map(c => <th key={c} scope="col" className="px-3 py-2 text-right font-medium">{c}</th>)}</tr></thead>
        <tbody>{rows.map(x => <tr key={x.key} className={`border-t ${x.strong ? 'font-medium' : ''}`}><th scope="row" className="px-3 py-1.5 text-left font-normal">{x.name}</th>{cells(x.m).map((v, i) => <td key={i} className="px-3 py-1.5 text-right">{v}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
  return <div className="space-y-5">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="space-y-1"><Label htmlFor="duty-period">Period</Label>
        <Select value={String(pick)} onValueChange={v => setPick(Number(v))}><SelectTrigger id="duty-period" className="w-56"><SelectValue /></SelectTrigger><SelectContent>{periods.map((p, i) => <SelectItem key={p.label} value={String(i)}>{p.label}</SelectItem>)}</SelectContent></Select>
      </div>
      <Button variant="outline" onClick={() => downloadFile(`consumer-duty-complaints-${period.from}-to-${period.to}.csv`, toCsv(dutyCsvRows(r, firm)))}><Download aria-hidden="true" className="h-4 w-4" />Export for the board report</Button>
    </div>
    <p className="text-sm text-muted-foreground">{formatDay(period.from)} – {formatDay(period.to)}. Each UK complaint is linked to the Consumer Duty outcome it is about; the handler can change it in Edit details.</p>
    <section className="space-y-2"><h3 className="text-sm font-semibold">By Consumer Duty outcome</h3>
      {table('Complaints by Consumer Duty outcome', [...r.outcomes.map(o => ({ key: o.key, name: <>{o.label}{o.rule && <span className="ml-1 text-xs text-muted-foreground">{o.rule}</span>}</>, m: o })), { key: 'total', name: 'All UK complaints', m: r.total, strong: true }])}
    </section>
    <section className="space-y-2"><h3 className="text-sm font-semibold">Customers with characteristics of vulnerability compared with others</h3>
      {table('Outcomes for vulnerable customers and other customers', [{ key: 'v', name: 'Vulnerable customers', m: r.vulnerable }, { key: 'o', name: 'Other customers', m: r.others }])}
      {r.gaps.length > 0 ? <ul className="flex flex-wrap gap-2 text-sm">{r.gaps.map(g => <li key={g.label} className={`rounded-md border px-2.5 py-1 ${g.worse ? 'border-warning/50 bg-warning/10' : ''}`}><span className="text-muted-foreground">{g.label}:</span> <span className="font-medium tabular">{g.text}</span>{g.worse && <span className="ml-1 font-medium text-warning">worse for vulnerable customers</span>}</li>)}</ul>
        : <p className="text-sm text-muted-foreground">Not enough closed complaints in both groups to compare.</p>}
    </section>
    <p className="text-xs text-muted-foreground">UK (GB) regulated complaints{r.excludedUnregulated ? `; ${r.excludedUnregulated} unregulated excluded` : ''}. Closed = first final response sent (or closure). Upheld includes partially upheld, of complaints with a decision. On time = first final response by the deadline in force. Redress includes goodwill{r.otherCurrencies.length ? `; ${r.otherCurrencies.join(', ')} not in the GBP total` : ''}. Complaints are one source of outcomes evidence: the FCA expects other MI as well, especially for customers in vulnerable circumstances.</p>
  </div>;
}
