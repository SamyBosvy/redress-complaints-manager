// Final and extended deadlines can be counted in business days, calendar days, weeks or months
// (0062 Spain's one month; 0072 several regimes per country). The database does the date maths
// (extended_due_date).
export type DeadlineUnit = 'business_days' | 'calendar_days' | 'calendar_weeks' | 'calendar_months';
/** Kept for older imports: the extended deadline uses the same units as the final one (0072). */
export type ExtendedUnit = DeadlineUnit;
export const DEADLINE_UNITS: Record<DeadlineUnit, string> = { business_days: 'Business days', calendar_days: 'Calendar days', calendar_weeks: 'Weeks', calendar_months: 'Months' };
export const EXTENDED_UNITS = DEADLINE_UNITS;
export const asUnit = (u: string | null | undefined): DeadlineUnit => (u === 'calendar_months' || u === 'calendar_weeks' || u === 'calendar_days' ? u : 'business_days');
export const asExtendedUnit = asUnit;
export function unitLabel(n: number, unit: string | null | undefined) {
  const u = asUnit(unit);
  const word = { business_days: ['business day', 'business days'], calendar_days: ['day', 'days'], calendar_weeks: ['week', 'weeks'], calendar_months: ['month', 'months'] }[u];
  return `${n} ${n === 1 ? word[0] : word[1]}`;
}
export const extendedLabel = unitLabel;
/** Rough length in calendar days, only to compare a final and an extended deadline in the rule form. */
const approxDays = (n: number, u: DeadlineUnit) => (u === 'business_days' ? n * 7 / 5 : u === 'calendar_weeks' ? n * 7 : u === 'calendar_months' ? n * 30 : n);
/** Rule-form check: weeks 1–52, months 1–12, and the extended deadline can't be shorter than the final one. */
export function ruleProblem(final: number, finalUnit: DeadlineUnit, extended: number, extendedUnit: DeadlineUnit): string | null {
  for (const [n, u, what] of [[final, finalUnit, 'Final'], [extended, extendedUnit, 'Extended']] as const) {
    if (u === 'calendar_months' && (n < 1 || n > 12)) return `${what} months must be between 1 and 12.`;
    if (u === 'calendar_weeks' && (n < 1 || n > 52)) return `${what} weeks must be between 1 and 52.`;
  }
  if (finalUnit === extendedUnit ? extended < final : approxDays(extended, extendedUnit) < approxDays(final, finalUnit)) return 'The extended deadline must not be shorter than the final deadline.';
  return null;
}
/** Older signature: extended deadline against a final deadline in business days. */
export function extendedRuleProblem(final: number, extended: number, unit: DeadlineUnit): string | null {
  return ruleProblem(unit === 'calendar_months' ? 1 : final, unit === 'calendar_months' ? 'calendar_months' : 'business_days', extended, unit);
}

export type RulePreset = { country: string; scope: 'payment_services' | 'other'; name: string; ack_days: number; final_days: number; final_unit: DeadlineUnit; extended_days: number; extended_unit: DeadlineUnit; legal_basis: string; update_days?: number };
const PSD = (country: string, name: string): RulePreset => ({ country, scope: 'payment_services', name, ack_days: 1, final_days: 15, final_unit: 'business_days', extended_days: 35, extended_unit: 'business_days', legal_basis: "PSD2 art. 101: 15 business days; up to 35 in exceptional circumstances beyond the firm's control, with a holding response" });
/** Deadline regimes per country (checked 8 Dec 2026). Payment services and e-money complaints follow PSD2
 *  everywhere (Spain: one month after a holding response); other complaints follow the national rule and are
 *  assigned to the product "Other service (not payments or e-money)". No preset is invented where no rule was found. */
export const RULE_PRESETS: RulePreset[] = [
  { ...PSD('GB', 'UK – payment services and e-money (15/35 business days)'), legal_basis: 'FCA DISP 1.6.2AR: 15 business days; up to 35 in exceptional circumstances, with a holding response' },
  { country: 'GB', scope: 'other', name: 'UK – other complaints (8 weeks)', ack_days: 1, final_days: 8, final_unit: 'calendar_weeks', extended_days: 8, extended_unit: 'calendar_weeks', legal_basis: 'FCA DISP 1.6.2R: final response within 8 weeks' },
  PSD('IE', 'Ireland – payment services (15/35 business days)'),
  { country: 'IE', scope: 'other', name: 'Ireland – other complaints (40 working days)', ack_days: 1, final_days: 40, final_unit: 'business_days', extended_days: 40, extended_unit: 'business_days', legal_basis: 'CPC 2025 Reg 105(4)(e): resolve within 40 working days', update_days: 20 },
  { ...PSD('FR', 'France – payment services (15/35 business days)'), ack_days: 10 },
  { country: 'FR', scope: 'other', name: 'France – other complaints (2 months)', ack_days: 10, final_days: 2, final_unit: 'calendar_months', extended_days: 2, extended_unit: 'calendar_months', legal_basis: 'ACPR 2022-R-01: acknowledge within 10 business days, answer within 2 months' },
  { country: 'ES', scope: 'payment_services', name: 'Spain – RDL 19/2018 (one month)', ack_days: 1, final_days: 15, final_unit: 'business_days', extended_days: 1, extended_unit: 'calendar_months', legal_basis: 'RDL 19/2018 art. 69: 15 business days; up to one month in exceptional circumstances, with a holding response' },
  { country: 'ES', scope: 'other', name: 'Spain – other complaints (1 month)', ack_days: 1, final_days: 1, final_unit: 'calendar_months', extended_days: 1, extended_unit: 'calendar_months', legal_basis: 'Ley 10/2025: answer within one month' },
  PSD('PL', 'Poland – payment services (15/35 business days)'),
  { country: 'PL', scope: 'other', name: 'Poland – other complaints (30 days)', ack_days: 1, final_days: 30, final_unit: 'calendar_days', extended_days: 60, extended_unit: 'calendar_days', legal_basis: 'Ustawa o rozpatrywaniu reklamacji art. 6–7: 30 days, up to 60 in complicated cases' },
  PSD('NL', 'Netherlands – payment services (15/35 business days)'),
];
export const presetsFor = (country: string) => RULE_PRESETS.filter(p => p.country === country);
/** Product an assignment uses for a preset: payment services = the whole country, other = product "other". */
export const presetProduct = (p: RulePreset) => (p.scope === 'other' ? 'other' : null);

/** Spain: RDL 19/2018 art. 69 — 15 business days, at most one month after a holding response. */
export const SPAIN_RULE = { name: 'Spain – RDL 19/2018 (one month)', ack_days: 1, final_days: 15, final_unit: 'business_days' as const, extended_days: 1, extended_unit: 'calendar_months' as const, legal_basis: 'RDL 19/2018 art. 69: 15 business days; up to one month in exceptional circumstances, with a holding response' };
/** Spain's ADR body for payment and e-money institutions until the Autoridad de Defensa del Cliente Financiero exists
 *  (checked against bde.es and clientebancario.bde.es, Dec 2026). */
export const SPAIN_ADR = {
  name: 'Banco de España – Departamento de Conducta de Entidades',
  website: 'https://clientebancario.bde.es',
  contact: 'C/ Alcalá 48, 28014 Madrid; 900 54 54 54 or +34 91 338 88 30; online through the Banco de España Sede Electrónica (sedeelectronica.bde.es)',
};
