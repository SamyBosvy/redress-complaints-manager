import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { disputeSummary } from '@/lib/disputes';
import { firmDate } from '@/lib/reopening';

/** Reports: unauthorised-payment refunds against the end-of-next-business-day rule, and chargeback outcomes. All time. */
export function DisputesReport({ orgId, zone }: { orgId: string; zone: string }) {
  const q = useQuery({ queryKey: ['disputes-report', orgId], queryFn: async () => {
    const { data, error } = await supabase.from('payment_disputes').select('kind,refund_due,refunded_on,withheld,scheme,status').eq('org_id', orgId).limit(10000);
    if (error) throw error; return data;
  } });
  if (q.isPending) return <p role="status" className="text-sm text-muted-foreground">Loading…</p>;
  if (q.isError) return <p role="alert" className="text-sm text-destructive">Could not load payment disputes.</p>;
  const s = disputeSummary(q.data, firmDate(new Date().toISOString(), zone));
  const tile = (label: string, value: number, bad = false) => <div className="rounded-md border p-3"><p className="text-xs text-muted-foreground">{label}</p><p className={`mt-1 text-lg font-semibold tabular ${bad && value > 0 ? 'text-destructive' : ''}`}>{value}</p></div>;
  return <div className="space-y-4">
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">{tile('Unauthorised payments', s.unauthorised)}{tile('Refunded on time', s.onTime)}{tile('Refunded late', s.late, true)}{tile('Overdue now', s.overdue, true)}{tile('Still within the deadline', s.pending)}{tile('Withheld (fraud reported)', s.withheld)}</div>
    {s.chargebacks.length > 0 ? <div className="max-w-full overflow-x-auto rounded-md border"><table className="w-full text-sm"><caption className="sr-only">Chargebacks by scheme</caption>
      <thead className="bg-muted/50 text-left text-xs text-muted-foreground"><tr><th scope="col" className="px-3 py-2 font-medium">Scheme</th>{['Open', 'Won', 'Lost', 'Withdrawn'].map(h => <th key={h} scope="col" className="px-3 py-2 text-right font-medium">{h}</th>)}</tr></thead>
      <tbody>{s.chargebacks.map(r => <tr key={r.scheme} className="border-t"><th scope="row" className="px-3 py-1.5 text-left font-normal">{r.label}</th><td className="px-3 py-1.5 text-right">{r.open}</td><td className="px-3 py-1.5 text-right">{r.won}</td><td className="px-3 py-1.5 text-right">{r.lost}</td><td className="px-3 py-1.5 text-right">{r.withdrawn}</td></tr>)}</tbody></table></div>
      : <p className="text-sm text-muted-foreground">No chargebacks recorded.</p>}
    <p className="text-xs text-muted-foreground">All recorded disputes. PSD2 art. 73 / UK PSRs reg. 76: an unauthorised payment is refunded by the end of the next business day after the firm notes or is told about it; the only exception is reasonable grounds to suspect the customer's fraud, reported in writing.</p>
  </div>;
}
