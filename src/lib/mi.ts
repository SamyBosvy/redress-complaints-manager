// Aggregates the database MI views (0050) over a reporting period. Rates are recomputed from summed counts, never averaged.
export type UpholdMonth = { month: string; decided: number; upheld: number; partially_upheld: number; not_upheld: number };
export type DeadlineMonth = { month: string; falling_due: number; on_time: number; late: number; breached_open: number; not_yet_due: number };
export type RootCauseMonth = { month: string; root_cause_id: string | null; root_cause: string; complaints: number; upheld_or_partly: number };
export type MiMonthRow = { month: string; decided: number; upholdRatePct: number | null; fallingDue: number; assessed: number; breaches: number; breachRatePct: number | null };

const pct = (num: number, den: number) => (den ? Math.round((1000 * num) / den) / 10 : null);

/** First day of the month containing a YYYY-MM-DD date. */
export const monthStart = (d: string) => `${d.slice(0, 7)}-01`;

export function miSummary(uphold: UpholdMonth[], deadline: DeadlineMonth[], causes: RootCauseMonth[]) {
  const decided = uphold.reduce((a, r) => a + r.decided, 0);
  const upheldOrPartly = uphold.reduce((a, r) => a + r.upheld + r.partially_upheld, 0);
  const breaches = deadline.reduce((a, r) => a + r.late + r.breached_open, 0);
  const assessed = deadline.reduce((a, r) => a + r.on_time + r.late + r.breached_open, 0);
  const byCause = new Map<string, { name: string; complaints: number; upheldOrPartly: number }>();
  for (const r of causes) {
    const key = r.root_cause_id ?? 'none';
    const cur = byCause.get(key) ?? { name: r.root_cause, complaints: 0, upheldOrPartly: 0 };
    cur.complaints += r.complaints; cur.upheldOrPartly += r.upheld_or_partly; byCause.set(key, cur);
  }
  const causeTotal = [...byCause.values()].reduce((a, c) => a + c.complaints, 0);
  let running = 0;
  const rootCauses = [...byCause.values()].sort((a, b) => b.complaints - a.complaints || a.name.localeCompare(b.name)).map(c => {
    running += c.complaints;
    return { ...c, pctOfTotal: pct(c.complaints, causeTotal), cumulativePct: pct(running, causeTotal) };
  });
  const months = [...new Set([...uphold.map(r => r.month), ...deadline.map(r => r.month)])].sort();
  const rows: MiMonthRow[] = months.map(month => {
    const u = uphold.filter(r => r.month === month), d = deadline.filter(r => r.month === month);
    const dec = u.reduce((a, r) => a + r.decided, 0), up = u.reduce((a, r) => a + r.upheld + r.partially_upheld, 0);
    const br = d.reduce((a, r) => a + r.late + r.breached_open, 0), as = d.reduce((a, r) => a + r.on_time + r.late + r.breached_open, 0);
    return { month, decided: dec, upholdRatePct: pct(up, dec), fallingDue: d.reduce((a, r) => a + r.falling_due, 0), assessed: as, breaches: br, breachRatePct: pct(br, as) };
  });
  return { decided, upholdRatePct: pct(upheldOrPartly, decided), breaches, assessed, breachRatePct: pct(breaches, assessed), rootCauses, rows };
}
