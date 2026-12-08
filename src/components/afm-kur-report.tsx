import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { downloadFile } from '@/lib/csv';
import { CUSTOMER_GROUPS, buildKur, kurProblems, kurQuery, kurSummary, kurXml, type CustomerGroup, type KurInput } from '@/lib/afm-kur';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Textarea } from './ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { AccessibleField } from './accessible-field';

const LABELS: Record<CustomerGroup, string> = { Betalen: 'Payments (Betalen)', Sparen: 'Savings (Sparen)', Lenen: 'Lending (Lenen)', Hypothecair_krediet: 'Mortgages', Beleggingsproducten: 'Investments', Verzekeringen: 'Insurance', Pensioenen: 'Pensions' };
// A payment or e-money firm usually has customers only in Betalen: that one is left blank to fill in, the rest start at 0.
const zeroes = () => Object.fromEntries(CUSTOMER_GROUPS.map(g => [g, g === 'Betalen' ? null : 0])) as Record<CustomerGroup, number | null>;

/** Reports: the AFM "Klachtenuitvraag Retail" XML file (KUR taxonomy), for firms with a Dutch licence. */
export function AfmKurReport({ orgId, zone, licenceHint }: { orgId: string; zone: string; licenceHint: string | null | undefined }) {
  const thisYear = new Date().getUTCFullYear();
  const years = Array.from({ length: Math.max(1, thisYear - 2023 + 1) }, (_, i) => 2023 + i).reverse();
  const [year, setYear] = useState(thisYear - 1 >= 2023 ? thisYear - 1 : 2023);
  const [licence, setLicence] = useState(/^\d{8}$/.test(licenceHint ?? '') ? licenceHint! : '');
  const [customers, setCustomers] = useState(zeroes);
  const [newCustomers, setNewCustomers] = useState(zeroes);
  const [explanation, setExplanation] = useState('');
  const [otherExplanation, setOtherExplanation] = useState('');
  const q = useQuery(kurQuery(orgId, year));
  const report = useMemo(() => q.data ? buildKur(year, q.data.complaints, q.data.adr, zone) : null, [q.data, year, zone]);
  const input: KurInput = { year, licence, explanation, otherExplanation, customers, newCustomers };
  const problems = report ? kurProblems(report, input) : [];
  const s = report ? kurSummary(report) : null;
  const num = (v: string) => (v.trim() === '' ? null : Number(v));
  const numberGrid = (title: string, values: Record<CustomerGroup, number | null>, set: (f: (v: Record<CustomerGroup, number | null>) => Record<CustomerGroup, number | null>) => void) => <fieldset className="space-y-2">
    <legend className="text-sm font-medium">{title}</legend>
    <div className="grid grid-cols-2 gap-2 md:grid-cols-4">{CUSTOMER_GROUPS.map(g => <AccessibleField key={g} label={LABELS[g]}><Input type="number" min={0} step={1} inputMode="numeric" value={values[g] ?? ''} onChange={e => { const v = num(e.target.value); set(o => ({ ...o, [g]: v })); }} /></AccessibleField>)}</div>
  </fieldset>;

  return <div className="space-y-4 text-sm">
    <p className="max-w-3xl text-muted-foreground">The AFM's annual "Klachtenuitvraag Retail" for firms with a Dutch licence: one XML file per licence holder, uploaded in the AFM Portaal. Complaints received in the year, closed in it, or still open at year end, with product, cause, type of complainant and whether the customer lives abroad. Unregulated complaints are left out.</p>
    <div className="flex flex-wrap items-end gap-3">
      <AccessibleField label="Reporting year"><Select value={String(year)} onValueChange={v => setYear(Number(v))}><SelectTrigger className="w-32"><SelectValue /></SelectTrigger><SelectContent>{years.map(y => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}</SelectContent></Select></AccessibleField>
      <AccessibleField label="AFM licence number (8 digits)"><Input className="w-44" inputMode="numeric" maxLength={8} value={licence} onChange={e => setLicence(e.target.value.replace(/\D/g, ''))} /></AccessibleField>
    </div>
    {q.isPending ? <p className="text-muted-foreground">Loading complaints…</p> : q.isError || !report || !s ? <p className="text-destructive">Could not load the complaints.</p> : <>
      <dl className="grid grid-cols-2 gap-2 md:grid-cols-6">{[['Complaint lines', s.total], ['Open at year end', s.open], ['Closed in the year', s.closed], ['Average days to close', report.doorlooptijd < 0 ? '–' : report.doorlooptijd], ['Kifid complaints', report.kifid], ['Kifid settled', report.kifidSettled]].map(([k, v]) => <div key={k} className="rounded-md border p-2"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="tabular text-lg font-semibold">{v}</dd></div>)}</dl>
      {s.total > 0 && <div className="grid gap-3 md:grid-cols-2">
        <table className="w-full text-xs"><thead><tr className="text-left text-muted-foreground"><th>Product (AFM)</th><th className="text-right">Lines</th></tr></thead><tbody>{s.byProduct.map(([k, v]) => <tr key={k} className="border-t"><td>{k}</td><td className="text-right">{v}</td></tr>)}</tbody></table>
        <table className="w-full text-xs"><thead><tr className="text-left text-muted-foreground"><th>Cause (AFM)</th><th className="text-right">Lines</th></tr></thead><tbody>{s.byCause.map(([k, v]) => <tr key={k} className="border-t"><td>{k}</td><td className="text-right">{v}</td></tr>)}</tbody></table>
      </div>}
      <p className="text-xs text-muted-foreground">{s.abroad} from customers living abroad · {s.business} from business customers{report.excludedUnregulated ? ` · ${report.excludedUnregulated} unregulated complaint${report.excludedUnregulated === 1 ? '' : 's'} left out` : ''}.</p>
      {numberGrid('Customers in the year, per product group (0 if none)', customers, setCustomers)}
      {numberGrid('New customers in the year, per product group (0 if none)', newCustomers, setNewCustomers)}
      <div className="grid gap-3 md:grid-cols-2">
        <AccessibleField label={`Toelichting${report.rows.length === 0 ? ' (required: no complaints to report)' : ' (optional)'}`}><Textarea rows={3} maxLength={500} value={explanation} onChange={e => setExplanation(e.target.value)} /></AccessibleField>
        <AccessibleField label={`ToelichtingOverig${report.needsOtherExplanation ? ' (required: "Onbekend" product or "Overig" cause used)' : ' (optional)'}`}><Textarea rows={3} maxLength={500} value={otherExplanation} onChange={e => setOtherExplanation(e.target.value)} /></AccessibleField>
      </div>
      {problems.length > 0 && <ul role="status" className="list-disc space-y-0.5 border-l-4 border-warning bg-muted py-2 pl-8 pr-3">{problems.map(p => <li key={p}>{p}</li>)}</ul>}
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={problems.length > 0} onClick={() => downloadFile(`afm-klachtenuitvraag-${licence}-${year}.xml`, kurXml(report, input), 'application/xml;charset=utf-8', false)}><Download aria-hidden="true" className="h-4 w-4" />Download XML for the AFM Portaal</Button>
        <span className="text-xs text-muted-foreground">Built to the AFM's published KUR taxonomy (2023 edition). The AFM may publish new files each year: check afm.nl/klachtenuitvraag-banken before filing.</span>
      </div>
    </>}
  </div>;
}
