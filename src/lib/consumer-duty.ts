// Consumer Duty outcomes dashboard (upgrade 22, migration 0077). UK FCA PRIN 2A: firms monitor customer
// outcomes (PRIN 2A.9) against the four outcomes and report the results to the board at least once a year
// (PRIN 2A.8). The FCA's Dec 2024 good-practice review on complaints and root causes describes complaints MI
// linked back to the four outcomes, granular enough to compare customers with characteristics of vulnerability.
// Figures come from UK (GB) regulated complaints, the same set as the FCA return (fca-return.ts).
import { businessDays, type FcaInput, type FcaRow } from './fca-return';
import { firmDate } from './reopening';

export const DUTY_OUTCOMES = {
  products_services: { label: 'Products and services', rule: 'PRIN 2A.3' },
  price_value: { label: 'Price and value', rule: 'PRIN 2A.4' },
  understanding: { label: 'Consumer understanding', rule: 'PRIN 2A.5' },
  support: { label: 'Consumer support', rule: 'PRIN 2A.6' },
} as const;
export type DutyOutcome = keyof typeof DUTY_OUTCOMES;
export const isDutyOutcome = (v: unknown): v is DutyOutcome => typeof v === 'string' && Object.hasOwn(DUTY_OUTCOMES, v);

/** Same mapping as duty_outcome_default() in SQL. Consumer understanding and "other" are the handler's choice. */
export function dutyDefault(category: string | null | undefined): DutyOutcome | null {
  if (!category) return null;
  if (['unauthorised_transaction', 'payment_delay_or_failure', 'data_protection'].includes(category)) return 'products_services';
  if (category === 'fees_and_charges') return 'price_value';
  if (['customer_service', 'account_blocked_or_closed', 'fraud_or_scam', 'refund_or_chargeback'].includes(category)) return 'support';
  return null;
}

export type DutyRow = FcaRow;
export type DutyInput = FcaInput;
export type DutyPeriod = { label: string; from: string; to: string };

/** Board reporting is at least annual: last 12 months, this year so far, last calendar year. */
export function dutyPeriods(today: string): DutyPeriod[] {
  const y = Number(today.slice(0, 4));
  const back = new Date(today + 'T00:00:00Z'); back.setUTCFullYear(back.getUTCFullYear() - 1); back.setUTCDate(back.getUTCDate() + 1);
  return [
    { label: 'Last 12 months', from: back.toISOString().slice(0, 10), to: today },
    { label: `${y} so far`, from: `${y}-01-01`, to: today },
    { label: `${y - 1}`, from: `${y - 1}-01-01`, to: `${y - 1}-12-31` },
  ];
}

export type DutyMetrics = {
  label: string; opened: number; closed: number; decided: number; upheld: number; upheldRate: number | null;
  answered: number; onTime: number; onTimeRate: number | null; avgDays: number | null; fos: number; redress: number; qaFailed: number; vulnerable: number;
};
export type DutyReport = {
  period: DutyPeriod; outcomes: (DutyMetrics & { key: DutyOutcome | 'unset'; rule: string | null })[];
  vulnerable: DutyMetrics; others: DutyMetrics; gaps: { label: string; text: string; worse: boolean }[];
  total: DutyMetrics; otherCurrencies: string[]; excludedUnregulated: number;
};

const rate = (n: number, d: number) => d ? Math.round((n / d) * 1000) / 10 : null;

export function buildDutyReport(input: DutyInput, period: DutyPeriod, zone: string): DutyReport {
  const holidays = new Set(input.holidays);
  const day = (ts: string | null | undefined) => ts ? firmDate(ts, zone) : null;
  const firstFinal = new Map<string, string>();
  for (const f of input.finals) { const d = day(f.sent_at)!; const cur = firstFinal.get(f.complaint_id); if (!cur || d < cur) firstFinal.set(f.complaint_id, d); }
  const rows = input.rows.filter(r => r.regulated !== false);
  const inP = (d: string | null | undefined) => !!d && d >= period.from && d <= period.to;
  const closedOn = (r: DutyRow) => firstFinal.get(r.id) ?? (r.closed_at ? day(r.closed_at) : null);
  const fosIds = new Set(input.adr.filter(a => inP(a.escalated_on)).map(a => a.complaint_id));
  const qaFailed = new Map<string, number>();
  for (const q of input.qa ?? []) if (q.status === 'failed' || q.status === 'returned') qaFailed.set(q.complaint_id, (qaFailed.get(q.complaint_id) ?? 0) + 1);
  const gbp = (r: DutyRow) => (r.redress_currency === 'GBP' ? Number(r.redress_amount ?? 0) : 0) + (r.goodwill_currency === 'GBP' ? Number(r.goodwill_amount ?? 0) : 0);

  const metrics = (label: string, set: DutyRow[]): DutyMetrics => {
    const opened = set.filter(r => inP(day(r.received_at)));
    const closed = set.filter(r => inP(closedOn(r)));
    const decided = closed.filter(r => r.outcome === 'upheld' || r.outcome === 'partially_upheld' || r.outcome === 'not_upheld');
    const upheld = decided.filter(r => r.outcome !== 'not_upheld');
    const answered = closed.filter(r => firstFinal.has(r.id));
    const due = (r: DutyRow) => r.holding_sent_at ? r.extended_due : r.final_due;
    const onTime = answered.filter(r => { const d = due(r); return !d || firstFinal.get(r.id)! <= d; });
    const days = answered.map(r => businessDays(day(r.received_at)!, firstFinal.get(r.id)!, holidays));
    return {
      label, opened: opened.length, closed: closed.length, decided: decided.length, upheld: upheld.length, upheldRate: rate(upheld.length, decided.length),
      answered: answered.length, onTime: onTime.length, onTimeRate: rate(onTime.length, answered.length),
      avgDays: days.length ? Math.round((days.reduce((a, b) => a + b, 0) / days.length) * 10) / 10 : null,
      fos: set.filter(r => fosIds.has(r.id)).length, redress: Math.round(closed.reduce((s, r) => s + gbp(r), 0) * 100) / 100,
      qaFailed: closed.reduce((s, r) => s + (qaFailed.get(r.id) ?? 0), 0), vulnerable: opened.filter(r => r.vulnerable).length,
    };
  };
  const keyOf = (r: DutyRow): DutyOutcome | 'unset' => isDutyOutcome(r.duty_outcome) ? r.duty_outcome : 'unset';
  const outcomes = ([...Object.keys(DUTY_OUTCOMES), 'unset'] as (DutyOutcome | 'unset')[]).map(key => ({
    key, rule: key === 'unset' ? null : DUTY_OUTCOMES[key].rule,
    ...metrics(key === 'unset' ? 'Not set' : DUTY_OUTCOMES[key].label, rows.filter(r => keyOf(r) === key)),
  })).filter(o => o.key !== 'unset' || o.opened || o.closed || o.fos);
  const vulnerable = metrics('Customers with characteristics of vulnerability', rows.filter(r => r.vulnerable));
  const others = metrics('Other customers', rows.filter(r => !r.vulnerable));

  const gaps: DutyReport['gaps'] = [];
  const pts = (a: number | null, b: number | null) => a == null || b == null ? null : Math.round((a - b) * 10) / 10;
  const up = pts(vulnerable.upheldRate, others.upheldRate);
  if (up != null) gaps.push({ label: 'Upheld', text: `${up > 0 ? '+' : ''}${up} points`, worse: up > 0 });
  const ot = pts(vulnerable.onTimeRate, others.onTimeRate);
  if (ot != null) gaps.push({ label: 'Answered on time', text: `${ot > 0 ? '+' : ''}${ot} points`, worse: ot < 0 });
  const dd = pts(vulnerable.avgDays, others.avgDays);
  if (dd != null) gaps.push({ label: 'Business days to answer', text: `${dd > 0 ? '+' : ''}${dd} days`, worse: dd > 0 });

  const closedAll = rows.filter(r => inP(closedOn(r)));
  const otherCurrencies = [...new Set(closedAll.flatMap(r => [r.redress_amount && r.redress_currency !== 'GBP' ? r.redress_currency : null, r.goodwill_amount && r.goodwill_currency !== 'GBP' ? r.goodwill_currency : null]).filter((c): c is string => !!c))].sort();
  return { period, outcomes, vulnerable, others, gaps, total: metrics('All UK complaints', rows), otherCurrencies, excludedUnregulated: input.rows.length - rows.length };
}

const pct = (v: number | null) => v == null ? '–' : `${v}%`;
/** CSV for the board pack (via csv.ts toCsv). */
export function dutyCsvRows(r: DutyReport, firm: string): (string | number)[][] {
  const head = ['Group', 'Opened', 'Closed', 'Upheld %', 'Answered on time %', 'Avg business days to answer', 'Referred to the FOS', 'Redress paid (GBP)', 'QA fails', 'Opened by vulnerable customers'];
  const line = (m: DutyMetrics) => [m.label, m.opened, m.closed, pct(m.upheldRate), pct(m.onTimeRate), m.avgDays ?? '–', m.fos, m.redress, m.qaFailed, m.vulnerable];
  const out: (string | number)[][] = [
    ['Consumer Duty — complaints outcomes monitoring (PRIN 2A.9) for the board report (PRIN 2A.8)'], ['Firm', firm], ['Period', r.period.from, r.period.to], [],
    ['By Consumer Duty outcome'], head, ...r.outcomes.map(o => line({ ...o, label: o.rule ? `${o.label} (${o.rule})` : o.label })), line(r.total), [],
    ['Customers with characteristics of vulnerability compared with other customers'], head, line(r.vulnerable), line(r.others), [],
    ['Difference for vulnerable customers'], ...r.gaps.map(g => [g.label, g.text, g.worse ? 'Worse outcome' : 'Not worse']), [],
    ['Notes'], ['UK (GB) regulated complaints. Closed = first final response sent (or closure). Upheld includes partially upheld, of complaints with a decision. On time = first final response by the deadline in force. Redress includes goodwill.'],
    ['Complaints data is one source of outcomes evidence; the FCA expects firms to use other MI too, especially for customers in vulnerable circumstances.'],
  ];
  if (r.otherCurrencies.length) out.push([`Redress in ${r.otherCurrencies.join(', ')} is not included in the GBP totals.`]);
  return out;
}
