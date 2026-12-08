// France pack (upgrade 21, migration 0076). ACPR Recommendation 2022-R-01 (checked 8 Dec 2026):
//   §3.1.1  written acknowledgement within 10 business days (checked by ack-rules.ts);
//   §3.1.2  a written answer within two months of the date the customer SENT the first written complaint
//           (for a letter, the postmark date), unless the firm committed to a shorter deadline;
//   §3.2    every answer names the mediator that can be approached, how to refer the case to it, and whether
//           that can be done immediately or, for a consumer mediator, two months after the first written complaint.
// Code de la consommation L612-2: the consumer must refer to the mediator within one year of the written complaint.
// The database counts two-month (calendar_months) French deadlines from complaints.customer_sent_on when it is
// set (complaint_deadlines_from); PSD2 business-day deadlines still run from receipt (CMF L133-45).
// letters_guard blocks a French final response that does not name the mediator when the route is open.

export type MediatorIssue = { label: string; fix: string };
type Ctx = { adrName?: string | null | undefined; adrContact?: string | null | undefined; routeOpen: boolean };

const has = (body: string, v?: string | null) => !!v?.trim() && body.toLowerCase().includes(v.trim().toLowerCase());
/** Words that say WHEN the customer can go to the mediator (French or English letters). */
export const MEDIATOR_TIMING = /dès à présent|dès maintenant|dès réception|immédiatement|deux mois|2 mois|un an|immediately|right away|now that you have our (answer|response)|two months|2 months|one year/i;

/** ACPR 2022-R-01 §3.2: what a French final response is missing (empty = ready). */
export function mediatorIssues(body: string, ctx: Ctx): MediatorIssue[] {
  if (!ctx.routeOpen) return [];
  const out: MediatorIssue[] = [];
  if (!has(body, ctx.adrName)) out.push({ label: 'Names the mediator the customer can go to', fix: 'Add the mediator paragraph ({adr_body_name}).' });
  if (!has(body, ctx.adrContact)) out.push({ label: 'Says how to refer the complaint to the mediator', fix: 'Add the mediator’s contact details ({adr_body_contact}).' });
  if (!MEDIATOR_TIMING.test(body)) out.push({ label: 'Says when the customer can refer it (now, or two months after the first written complaint)', fix: 'Add when they can go to the mediator, for example “dès à présent” and the one-year limit.' });
  return out;
}

/** Template editor: does a final-response template give the mediator, how and when (for firms with French customers)? */
export function mediatorTemplateIssues(body: string): string[] {
  const english = body.includes('{adr_referral}');
  const out: string[] = [];
  if (!english && !body.includes('{adr_body_name}')) out.push('the mediator’s name ({adr_body_name})');
  if (!english && !body.includes('{adr_body_contact}')) out.push('how to refer ({adr_body_contact})');
  if (!english && !MEDIATOR_TIMING.test(body)) out.push('when the customer can refer (for example “dès à présent”)');
  return out;
}

/** Does the date the customer sent the complaint move the French deadline? Only two-month (calendar_months) rules. */
export function sentDateCounts(country: string | null | undefined, finalUnit: string | null | undefined) {
  return country === 'FR' && finalUnit === 'calendar_months';
}

/** New-complaint and edit check: the sending date must be on or before receipt and at most a year earlier. */
export function sentOnProblem(sentOn: string, receivedDay: string): string | null {
  if (!sentOn) return null;
  if (sentOn > receivedDay) return 'The date the customer sent it cannot be after the date you received it.';
  if (Date.parse(receivedDay) - Date.parse(sentOn) > 365 * 86_400_000) return 'The date the customer sent it cannot be more than a year before you received it.';
  return null;
}
