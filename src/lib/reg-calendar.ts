// Dates that matter for complaints teams, by country. Only dates that are set in published rules; anything not yet
// final says so. Review when a rule changes (and at least each January).
export type RegDate = { date: string; countries: string[] | 'all'; title: string; detail: string; firm?: boolean };

export const REG_DATES: RegDate[] = [
  { date: '2026-12-31', countries: ['GB'], title: 'UK: last period on the old complaints returns ends', detail: 'DISP 1.10.4B: the final return on the existing forms (for payment and e-money firms, the Electronic Money and Payment Services Return) is a partial return covering the period since the last report up to 31 December 2026. Check the RegData schedule for its due date.' },
  { date: '2026-12-28', countries: ['ES'], title: 'Spain: new customer-service law applies', detail: 'Ley 10/2025: firms must comply with the new complaint rules, including the clock pause while the customer completes the complaint.' },
  { date: '2027-01-01', countries: ['GB'], title: 'UK: first COM001 reporting period starts', detail: 'FCA PS25/19: the consolidated complaints return replaces the old returns. First period 1 January – 30 June 2027.' },
  { date: '2027-04-01', countries: ['GB'], title: 'UK: new FOS financial year', detail: 'FOS case fees and the annual allowance reset; check the new Plans and Budget for the fee.' },
  { date: '2027-06-30', countries: ['GB'], title: 'UK: first COM001 period ends', detail: 'The return is due within 30 business days of the period end. Reports → UK complaints return builds the draft.' },
  { date: '2027-12-31', countries: ['GB'], title: 'UK: second COM001 period ends', detail: 'Half-yearly return for 1 July – 31 December 2027, due within 30 business days.' },
  { date: '2027-12-31', countries: ['NL'], title: 'Netherlands: AFM complaints report year ends', detail: 'The yearly Klachtenuitvraag (KUR) covers complaints received, closed or open in the calendar year. Check the AFM\'s request letter for the filing date and the year\'s files.' },
  { date: '2028-12-31', countries: 'all', title: 'EU: new Payment Services Regulation (expected)', detail: 'Not yet in the Official Journal (December 2026). It applies 21 months after entry into force, expected around late 2028. The 15/35 business-day complaint deadlines stay.' },
];

export function upcoming(countries: readonly string[], today: string, max = 6) {
  return REG_DATES.filter(d => d.date >= today && (d.countries === 'all' || d.countries.some(c => countries.includes(c))))
    .sort((a, b) => a.date.localeCompare(b.date)).slice(0, max)
    .map(d => ({ ...d, days: Math.round((Date.parse(`${d.date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000) }));
}
