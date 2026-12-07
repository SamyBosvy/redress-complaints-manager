// Extended (after a holding response) deadlines are business days in most countries (PSD2 35),
// but Spain sets "one month" from receipt (RDL 19/2018 art. 69.2), so a rule set can count it
// in calendar months. The database does the date maths (extended_due_date, migration 0062).
export type ExtendedUnit = 'business_days' | 'calendar_months';
export const EXTENDED_UNITS: Record<ExtendedUnit, string> = { business_days: 'Business days', calendar_months: 'Calendar months' };
export const asExtendedUnit = (u: string | null | undefined): ExtendedUnit => (u === 'calendar_months' ? 'calendar_months' : 'business_days');
export function extendedLabel(n: number, unit: string | null | undefined) {
  return asExtendedUnit(unit) === 'calendar_months' ? `${n} ${n === 1 ? 'month' : 'months'}` : `${n} business days`;
}
/** Rule-form check: business days can't be shorter than the final deadline; months are 1–12. */
export function extendedRuleProblem(final: number, extended: number, unit: ExtendedUnit): string | null {
  if (unit === 'calendar_months') return extended >= 1 && extended <= 12 ? null : 'Extended months must be between 1 and 12.';
  return extended < final ? 'Extended days must not be shorter than final days.' : null;
}
/** Spain: RDL 19/2018 art. 69 — 15 business days, at most one month after a holding response. */
export const SPAIN_RULE = { name: 'Spain – RDL 19/2018 (one month)', ack_days: 1, final_days: 15, extended_days: 1, extended_unit: 'calendar_months' as const };
/** Spain's ADR body for payment and e-money institutions until the Autoridad de Defensa del Cliente Financiero exists
 *  (checked against bde.es and clientebancario.bde.es, Dec 2026). */
export const SPAIN_ADR = {
  name: 'Banco de España – Departamento de Conducta de Entidades',
  website: 'https://clientebancario.bde.es',
  contact: 'C/ Alcalá 48, 28014 Madrid; 900 54 54 54 or +34 91 338 88 30; online through the Banco de España Sede Electrónica (sedeelectronica.bde.es)',
};
