// Open-complaint ageing by country (calendar days since receipt), for the Reports heatmap.
import type { ReportRow } from './reports';
import { COUNTRIES } from './countries';

export const AGE_BANDS = [
  { label: '0–7 days', max: 7 }, { label: '8–21 days', max: 21 }, { label: '22–35 days', max: 35 },
  { label: '36–56 days', max: 56 }, { label: 'Over 8 weeks', max: Infinity },
] as const;

export type AgeingRow = { country: string; name: string; counts: number[]; total: number };

export function ageingByCountry(rows: readonly Pick<ReportRow, 'status' | 'country_code' | 'received_at'>[], asOf: Date): { rows: AgeingRow[]; max: number } {
  const map = new Map<string, number[]>();
  for (const r of rows) {
    if (r.status === 'closed') continue;
    const days = Math.max(0, Math.floor((asOf.getTime() - Date.parse(r.received_at)) / 86_400_000));
    const band = AGE_BANDS.findIndex(b => days <= b.max);
    const key = r.country_code ?? '—';
    const counts = map.get(key) ?? AGE_BANDS.map(() => 0);
    counts[band] = (counts[band] ?? 0) + 1;
    map.set(key, counts);
  }
  const out = [...map].map(([country, counts]) => ({ country, name: COUNTRIES[country] ?? country, counts, total: counts.reduce((a, b) => a + b, 0) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { rows: out, max: Math.max(0, ...out.flatMap(r => r.counts)) };
}
