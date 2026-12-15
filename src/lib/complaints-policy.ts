// Upgrade 35: a draft complaints-handling policy built from the firm's own settings (EBA/ESMA Joint Committee
// Guidelines JC 2018 35: a policy, a function, a register and published process information). A draft for the
// firm to review and approve; it describes what the firm has configured in Redress, never rules it hasn't.
import { COUNTRIES, byCountryName } from './countries';
import { effectiveRule, type RuleAssignment } from './settings';

type Rule = { id: string; name: string; ack_days: number; final_days: number; final_unit: string; extended_days: number; extended_unit: string; legal_basis: string | null; is_default: boolean; update_days: number | null };
type Country = { country_code: string; adr_name: string | null; adr_website: string | null; adr_contact: string | null };
const UNIT: Record<string, [string, string]> = { business_days: ['business day', 'business days'], calendar_days: ['calendar day', 'calendar days'], calendar_weeks: ['week', 'weeks'], calendar_months: ['month', 'months'] };
const span = (n: number, unit: string) => `${n} ${(UNIT[unit] ?? ['day', 'days'])[n === 1 ? 0 : 1]}`;

export function complaintsPolicy(firm: { legal_name: string; complaints_procedure_url?: string | null; qa_required?: boolean | null; retention_years?: number | null }, countries: Country[], rules: Rule[], assignments: RuleAssignment[], today: string) {
  const def = rules.find(r => r.is_default) ?? rules[0];
  const lines: string[] = [];
  lines.push(`# Complaints handling policy — ${firm.legal_name}`, '', `Draft generated from the firm's complaints system on ${today}. Review and approve before use.`, '');
  lines.push('## 1. Purpose and scope', `This policy sets out how ${firm.legal_name} receives, records, investigates and answers complaints, and how it learns from them. It applies to every complaint, whatever the channel, from customers in the countries listed below.`, '');
  lines.push('## 2. What counts as a complaint', 'Any expression of dissatisfaction about our products or services, whether or not it uses the word "complaint" and whether oral or written. If in doubt, staff treat it as a complaint.', '');
  lines.push('## 3. Deadlines by country', 'Every complaint is logged with its deadlines set automatically from the rules below, counted with each country\'s public holidays.', '');
  for (const c of byCountryName(countries)) {
    const pay = def ? rules.find(r => r.id === effectiveRule(assignments, c.country_code, 'card', def.id)) ?? def : undefined;
    const other = def ? rules.find(r => r.id === effectiveRule(assignments, c.country_code, 'other', def.id)) ?? def : undefined;
    const say = (r: Rule) => `acknowledge within ${span(r.ack_days, 'business_days')}; final response within ${span(r.final_days, r.final_unit)}, or ${span(r.extended_days, r.extended_unit)} after a holding letter explaining the delay${r.update_days ? `; written updates at least every ${span(r.update_days, 'business_days')}` : ''}${r.legal_basis ? ` (${r.legal_basis})` : ''}`;
    lines.push(`- **${COUNTRIES[c.country_code] ?? c.country_code}**: payment services: ${pay ? say(pay) : 'not set'}.${other && other.id !== pay?.id ? ` Other services: ${say(other)}.` : ''}`);
  }
  lines.push('', '## 4. Referral to the ombudsman', 'Every final response tells the customer about their right to refer the complaint, where the route is open:', '');
  for (const c of byCountryName(countries)) lines.push(`- **${COUNTRIES[c.country_code] ?? c.country_code}**: ${c.adr_name ?? 'ADR body not yet set'}${c.adr_website ? ` (${c.adr_website})` : ''}`);
  lines.push('', '## 5. Investigation and fairness', 'Complaints are investigated by a trained Complaints Manager who did not cause the issue. Decisions are based on the evidence, fair to the customer and explained in plain language. Where we were at fault we put the customer back in the position they should have been in.', '');
  lines.push('## 6. Quality checks', firm.qa_required ? 'Every final response is approved by a second person (four-eyes) before it is sent, and a sample of closed complaints is reviewed against a scorecard.' : 'A sample of closed complaints is reviewed against a scorecard.', '');
  lines.push('## 7. Customers who need extra support', 'Staff record support needs and the adjustments made, and the outcomes for these customers are compared with other customers in management information.', '');
  lines.push('## 8. Root causes and systemic issues', 'Each closed complaint records a root cause. Recurring causes are flagged and reviewed; agreed fixes have an owner, a due date, evidence and a check that complaints fell. Where a problem affected customers who did not complain, we put it right for them too.', '');
  lines.push('## 9. Records and reporting', `All complaints are kept in a single register with an append-only audit trail. Working records are kept for ${firm.retention_years ?? 6} years after closure. Management information goes to senior management and the board, and regulatory returns are filed as required.`, '');
  if (firm.complaints_procedure_url) lines.push('## 10. Published procedure', `Customers can read how we handle complaints at ${firm.complaints_procedure_url}.`, '');
  return lines.join('\n');
}
