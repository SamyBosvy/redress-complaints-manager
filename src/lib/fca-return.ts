// UK FCA consolidated complaints return (COM001, PS25/19): payment services and e-money section.
// From 1 January 2027 firms report half-yearly (1 Jan–30 Jun, 1 Jul–31 Dec) within 30 business days of the
// period end (DISP 1.10.4R / 1.10.5R as made by PS25/19). Figures here are a draft for the RegData submission:
// row labels follow PS25/19 and must be matched to the COM001 Data Reference Guide before submitting.
import { queryOptions } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { firmDate } from './reopening';

export type FcaRow = {
  id: string; reference: string | null; received_at: string; closed_at: string | null; status: string;
  product: string; category: string; outcome: string | null; vulnerable: boolean; vulnerability_failure?: boolean | null; regulated: boolean; quick_resolution?: boolean | null;
  redress_amount: number | null; redress_currency: string | null; goodwill_amount: number | null; goodwill_currency: string | null;
  // Consumer Duty dashboard (consumer-duty.ts) reads these from the same load.
  duty_outcome?: string | null; final_due?: string | null; extended_due?: string | null; holding_sent_at?: string | null;
};
export type FcaInput = { rows: FcaRow[]; finals: { complaint_id: string; sent_at: string }[]; adr: { complaint_id: string; escalated_on: string }[]; holidays: string[]; qa?: { complaint_id: string; status: string }[] };

/** Our products → PS25/19 payment services rows (closest match; card products cannot tell debit, credit and prepaid apart). */
export const FCA_SERVICES: Record<string, string> = {
  direct_debit: 'Direct debits', credit_transfer: 'Credit transfers', card: 'Debit/cash cards', e_money_wallet: 'E-money issuing, distributing or redeeming',
  merchant_acquiring: 'Merchant acquiring', payment_account: 'Other payment services', other: 'Other payment services',
};
/** Our categories → PS25/19 complaint focus rows. */
export const FCA_FOCUS: Record<string, string> = {
  unauthorised_transaction: 'Disputed transactions', fraud_or_scam: 'Fraud and scams', fees_and_charges: 'Charges and fees',
  account_blocked_or_closed: 'Account closures, blocks and suspensions', payment_delay_or_failure: 'Payment delays', refund_or_chargeback: 'Chargebacks',
  customer_service: 'Administration', data_protection: 'Misuse or breach of customer data', other: 'Other',
};
export const TIMELINESS = ['Within 3 business days', 'After 3 and within 15 business days', 'After 15 and within 35 business days', 'After 35 business days and within 8 weeks', 'After 8 weeks'] as const;

export type FcaPeriod = { label: string; from: string; to: string; due: string };
const DAY = 86400000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const weekday = (d: string) => { const w = new Date(d + 'T00:00:00Z').getUTCDay(); return w !== 0 && w !== 6; };
/** The day after `day` plus n business days (England & Wales holidays). */
export function addBusinessDays(day: string, n: number, holidays: ReadonlySet<string>) {
  let t = Date.parse(day + 'T00:00:00Z'), left = n;
  while (left > 0) { t += DAY; const d = iso(t); if (weekday(d) && !holidays.has(d)) left--; }
  return iso(t);
}
/** Business days from receipt to closure (the receipt day itself does not count). */
export function businessDays(from: string, to: string, holidays: ReadonlySet<string>) {
  let n = 0;
  for (let t = Date.parse(from + 'T00:00:00Z') + DAY; t <= Date.parse(to + 'T00:00:00Z'); t += DAY) { const d = iso(t); if (weekday(d) && !holidays.has(d)) n++; }
  return n;
}
export function timelinessBucket(received: string, closed: string, holidays: ReadonlySet<string>): (typeof TIMELINESS)[number] {
  const bd = businessDays(received, closed, holidays);
  if (bd <= 3) return TIMELINESS[0];
  if (bd <= 15) return TIMELINESS[1];
  if (bd <= 35) return TIMELINESS[2];
  return (Date.parse(closed) - Date.parse(received)) / DAY <= 56 ? TIMELINESS[3] : TIMELINESS[4];
}
/** Half-year periods from H1 2027 (the first COM001 period) up to the one containing `today`, newest first. */
export function fcaPeriods(today: string, holidays: ReadonlySet<string> = new Set()): FcaPeriod[] {
  const out: FcaPeriod[] = [];
  const year = Number(today.slice(0, 4));
  for (let y = Math.max(2027, year); y >= 2027; y--) for (const h of [2, 1] as const) {
    const from = `${y}-${h === 1 ? '01-01' : '07-01'}`, to = `${y}-${h === 1 ? '06-30' : '12-31'}`;
    if (from > today && !(y === 2027 && h === 1)) continue;
    out.push({ label: `${h === 1 ? 'H1' : 'H2'} ${y} (${h === 1 ? '1 Jan – 30 Jun' : '1 Jul – 31 Dec'} ${y})`, from, to, due: addBusinessDays(to, 30, holidays) });
  }
  return out;
}

export type FcaReturn = {
  period: FcaPeriod; nil: boolean; outstandingAtStart: number; opened: number; closed: number; closedBySrc: number; upheld: number; fos: number; publishable: boolean;
  timeliness: { bucket: string; count: number }[];
  services: { label: string; opened: number; closed: number; upheld: number; fos: number }[];
  focus: { label: string; opened: number; closed: number; upheld: number; fos: number }[];
  redress: { total: number; highest: number; upheldTotal: number; notUpheldTotal: number; otherCurrencies: string[] };
  vulnerability: { opened: number; closed: number; failureOpened: number; failureClosed: number };
  excludedUnregulated: number;
};
/** UK complaints only (country GB), regulated only. "Closed" = first final response sent, or closure (withdrawn). Upheld includes partially upheld. */
export function buildFcaReturn(input: FcaInput, period: FcaPeriod, zone: string): FcaReturn {
  const holidays = new Set(input.holidays);
  const day = (ts: string | null) => ts ? firmDate(ts, zone) : null;
  const firstFinal = new Map<string, string>();
  for (const f of input.finals) { const d = day(f.sent_at)!; const cur = firstFinal.get(f.complaint_id); if (!cur || d < cur) firstFinal.set(f.complaint_id, d); }
  const all = input.rows;
  const rows = all.filter(r => r.regulated !== false);
  const closedOn = (r: FcaRow) => firstFinal.get(r.id) ?? (r.closed_at ? day(r.closed_at) : null);
  const inP = (d: string | null) => !!d && d >= period.from && d <= period.to;
  const opened = rows.filter(r => inP(day(r.received_at)));
  const closed = rows.filter(r => inP(closedOn(r)));
  const outstanding = rows.filter(r => day(r.received_at)! < period.from && (closedOn(r) === null || closedOn(r)! >= period.from));
  const isUpheld = (r: FcaRow) => r.outcome === 'upheld' || r.outcome === 'partially_upheld';
  const fosIds = new Set(input.adr.filter(a => inP(a.escalated_on)).map(a => a.complaint_id));
  const upheld = closed.filter(isUpheld);
  const money = (r: FcaRow) => (r.redress_currency === 'GBP' ? Number(r.redress_amount ?? 0) : 0) + (r.goodwill_currency === 'GBP' ? Number(r.goodwill_amount ?? 0) : 0);
  const otherCurrencies = [...new Set(closed.flatMap(r => [r.redress_amount && r.redress_currency !== 'GBP' ? r.redress_currency : null, r.goodwill_amount && r.goodwill_currency !== 'GBP' ? r.goodwill_currency : null]).filter((c): c is string => !!c))].sort();
  const cents = (n: number) => Math.round(n * 100) / 100;
  const group = (key: (r: FcaRow) => string, labels: string[]) => labels.map(label => {
    const o = opened.filter(r => key(r) === label), c = closed.filter(r => key(r) === label);
    return { label, opened: o.length, closed: c.length, upheld: c.filter(isUpheld).length, fos: rows.filter(r => key(r) === label && fosIds.has(r.id)).length };
  }).filter(g => g.opened || g.closed || g.fos);
  const total = cents(closed.reduce((s, r) => s + money(r), 0));
  const ret: FcaReturn = {
    period, outstandingAtStart: outstanding.length, opened: opened.length, closed: closed.length, closedBySrc: closed.filter(r => r.quick_resolution && r.status === 'closed').length, upheld: upheld.length, fos: fosIds.size,
    nil: false, publishable: opened.length >= 500,
    timeliness: TIMELINESS.map(bucket => ({ bucket, count: closed.filter(r => timelinessBucket(day(r.received_at)!, closedOn(r)!, holidays) === bucket).length })),
    services: group(r => FCA_SERVICES[r.product] ?? 'Other payment services', [...new Set(Object.values(FCA_SERVICES))]),
    focus: group(r => FCA_FOCUS[r.category] ?? 'Other', [...new Set(Object.values(FCA_FOCUS))]),
    redress: { total, highest: cents(Math.max(0, ...closed.map(money))), upheldTotal: cents(upheld.reduce((s, r) => s + money(r), 0)), notUpheldTotal: cents(closed.filter(r => !isUpheld(r)).reduce((s, r) => s + money(r), 0)), otherCurrencies },
    vulnerability: { opened: opened.filter(r => r.vulnerable).length, closed: closed.filter(r => r.vulnerable).length, failureOpened: opened.filter(r => r.vulnerability_failure).length, failureClosed: closed.filter(r => r.vulnerability_failure).length },
    excludedUnregulated: all.length - rows.length,
  };
  ret.nil = ret.opened === 0 && ret.closed === 0 && ret.outstandingAtStart === 0 && total === 0;
  return ret;
}

/** CSV for the draft return (via csv.ts toCsv). */
export function fcaCsvRows(r: FcaReturn, firm: string): (string | number)[][] {
  const out: (string | number)[][] = [
    ['UK FCA complaints return (COM001) — payment services and e-money — DRAFT'], ['Firm', firm], ['Reporting period', r.period.from, r.period.to], ['Submit by', r.period.due],
    ['Nil return', r.nil ? 'Yes' : 'No'], [],
    ['General'], ['Complaints outstanding at period start', r.outstandingAtStart], ['Complaints opened', r.opened], ['Complaints closed', r.closed], ['of which closed by summary resolution communication (DISP 1.5)', r.closedBySrc], ['Complaints upheld (incl. partially)', r.upheld], ['Escalated to the Financial Ombudsman Service', r.fos],
    ['Total redress paid (GBP)', r.redress.total], ['Highest redress paid (GBP)', r.redress.highest], ['Redress paid on upheld complaints (GBP)', r.redress.upheldTotal], ['Redress paid on complaints not upheld (GBP)', r.redress.notUpheldTotal],
    ['Opened by consumers identified as vulnerable', r.vulnerability.opened], ['Closed for consumers identified as vulnerable', r.vulnerability.closed], ['Opened: failure to consider or respond to vulnerability', r.vulnerability.failureOpened], ['Closed: failure to consider or respond to vulnerability', r.vulnerability.failureClosed], [],
    ['Closed — timeliness'], ...r.timeliness.map(t => [t.bucket, t.count]), [],
    ['By service', 'Opened', 'Closed', 'Upheld', 'Escalated to FOS'], ...r.services.map(s => [s.label, s.opened, s.closed, s.upheld, s.fos]), [],
    ['By complaint focus', 'Opened', 'Closed', 'Upheld', 'Escalated to FOS'], ...r.focus.map(s => [s.label, s.opened, s.closed, s.upheld, s.fos]), [],
    ['Notes'], ['UK (GB) complaints only; unregulated complaints excluded' + (r.excludedUnregulated ? ` (${r.excludedUnregulated})` : '') + '.'],
    ['Closed = first final response sent (or closure for withdrawn complaints and complaints resolved within 3 business days with a summary resolution communication). Upheld includes partially upheld. Redress includes goodwill payments.'],
    ['Row labels follow PS25/19; match them to the COM001 Data Reference Guide before submitting.'],
  ];
  if (r.redress.otherCurrencies.length) out.push([`Redress in ${r.redress.otherCurrencies.join(', ')} is not included in the GBP totals.`]);
  return out;
}

export const fcaReturnQuery = (orgId: string) => queryOptions({
  queryKey: ['fca-return', orgId],
  queryFn: async (): Promise<FcaInput> => {
    const page = async <T,>(fetch: (offset: number) => PromiseLike<{ data: T[] | null; error: unknown }>) => { const out: T[] = []; for (let o = 0; ; o += 500) { const { data, error } = await fetch(o); if (error) throw error; out.push(...(data ?? [])); if ((data?.length ?? 0) < 500) break; } return out; };
    const rows = await page<FcaRow>(o => supabase.from('complaints').select('id,reference,received_at,closed_at,status,product,category,outcome,vulnerable,vulnerability_failure,regulated,quick_resolution,redress_amount,redress_currency,goodwill_amount,goodwill_currency,duty_outcome,final_due,extended_due,holding_sent_at').eq('org_id', orgId).eq('country_code', 'GB').order('id').range(o, o + 499) as never);
    const ids = rows.map(r => r.id);
    // The ids travel in the web address, so they go in groups: a few hundred at once would be refused as too long.
    const byIds = async <T,>(fetch: (chunk: string[], offset: number) => PromiseLike<{ data: T[] | null; error: unknown }>) => { const out: T[] = []; for (let i = 0; i < ids.length; i += 100) out.push(...await page<T>(o => fetch(ids.slice(i, i + 100), o))); return out; };
    const [finals, adr, holidays, qa] = await Promise.all([
      byIds<{ complaint_id: string; sent_at: string }>((chunk, o) => supabase.from('letters').select('complaint_id,sent_at').eq('org_id', orgId).eq('status', 'sent').in('kind', ['final_upheld', 'final_partially_upheld', 'final_not_upheld']).in('complaint_id', chunk).order('id').range(o, o + 499) as never),
      byIds<{ complaint_id: string; escalated_on: string }>((chunk, o) => supabase.from('adr_cases').select('complaint_id,escalated_on').eq('org_id', orgId).in('complaint_id', chunk).order('id').range(o, o + 499) as never),
      page<{ holiday_date: string }>(o => supabase.from('holidays').select('holiday_date').eq('org_id', orgId).eq('country_code', 'GB').order('id').range(o, o + 499) as never),
      byIds<{ complaint_id: string; status: string }>((chunk, o) => supabase.from('qa_reviews').select('complaint_id,status').eq('org_id', orgId).in('complaint_id', chunk).order('id').range(o, o + 499) as never),
    ]);
    return { rows, finals: finals.filter(f => f.sent_at), adr, holidays: holidays.map(h => h.holiday_date), qa };
  },
});
