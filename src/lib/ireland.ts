// Ireland pack (upgrade 18, migrations 0073/0074). Consumer Protection Code 2025, Regulation 105(4), for
// complaints outside payment services (payment services are exempt from (d)–(f), Reg 105(5)):
//   (d) a written progress update at intervals of no more than 20 working days from receipt;
//   (e) make reasonable efforts to resolve within 40 working days;
//   (f) if not resolved in 40 working days: tell the consumer the anticipated timeframe, their right to refer
//       the complaint to the ombudsman and the ombudsman's contact details.
// The database computes the update date (progress_update_due); these helpers word it and check the letter.

export type UpdateState = { label: string; tone: 'muted' | 'warning' | 'destructive' };

/** How the next progress update reads on the case page. Dates are YYYY-MM-DD. */
export function updateState(due: string | null | undefined, today: string): UpdateState | null {
  if (!due) return null;
  if (due < today) return { label: 'Progress update overdue', tone: 'destructive' };
  if (due === today) return { label: 'Progress update due today', tone: 'warning' };
  const days = Math.round((Date.parse(due) - Date.parse(today)) / 86_400_000);
  return days <= 3 ? { label: `Progress update due in ${days} ${days === 1 ? 'day' : 'days'}`, tone: 'warning' } : { label: 'Next progress update', tone: 'muted' };
}

type Ctx = { adrName?: string | null | undefined; adrContact?: string | null | undefined; routeOpen: boolean; datePattern?: RegExp };
const has = (body: string, v?: string | null) => !!v?.trim() && body.toLowerCase().includes(v.trim().toLowerCase());
const DATE = /\b\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{4}\b/;

/** Reg 105(4)(f): what the letter sent at the 40-working-day point is missing (empty = ready). */
export function fortyDayIssues(body: string, ctx: Ctx): { label: string; fix: string }[] {
  const out: { label: string; fix: string }[] = [];
  if (!(ctx.datePattern ?? DATE).test(body)) out.push({ label: 'When you expect to resolve the complaint', fix: 'Add the date you now expect to send the final response.' });
  if (ctx.routeOpen && !(has(body, ctx.adrName) && has(body, ctx.adrContact))) out.push({ label: 'The right to go to the ombudsman, with its contact details', fix: 'Add the ombudsman paragraph ({adr_body_name} and {adr_body_contact}).' });
  return out;
}
