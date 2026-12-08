// What an acknowledgement letter must say, by the customer's country (upgrade 16, migration 0071).
// Sources checked 8 Dec 2026:
//   GB  FCA DISP 1.6.1R(1): prompt written acknowledgement giving (a) early reassurance that the complaint
//       was received and is being dealt with and (b) when the final response will come (15 business days
//       for payment services and e-money complaints). DISP 1.2.1R(3)(b): the summary of the complaints
//       procedure is provided when acknowledging a complaint.
//   IE  CPC 2025 Reg 105(4)(a): the acknowledgement includes (i) clear and complete details of the
//       complaints procedure, (ii) where the consumer can go to an ombudsman, that they can, and (iii) the
//       ombudsman's contact details. Reg 105(4)(b): online complaints get an immediate acknowledgement with
//       the same information.
//   FR  ACPR Recommendation 2022-R-01 §3.1.1: written acknowledgement within 10 business days saying how to
//       reach the firm's complaints information page (or giving that information).
//   ES  Ley 44/2002 as amended by Ley 10/2025, art. 29 quater.1: written acknowledgement recording the date
//       of filing and an identifying key; art. 29 bis.3: one month (payment services: RDL 19/2018 art. 69).
//   Elsewhere: no country-specific content rule found; the general checks below are good practice only.
// The database (letters_guard) also enforces the procedure link (GB, IE, FR, when the firm has one set) and
// the ombudsman name (IE, route open). The client checks are the complete list.

export type AckCheck = 'received' | 'deadline' | 'procedure' | 'ombudsman' | 'reference' | 'filed';
export type AckRule = { check: AckCheck; label: string; source: string };

const RECEIVED = (source: string): AckRule => ({ check: 'received', label: 'Confirms you received the complaint (date or reference)', source });
const DEADLINE = (source: string): AckRule => ({ check: 'deadline', label: 'Says when the final response will be sent', source });
const PROCEDURE = (source: string): AckRule => ({ check: 'procedure', label: 'Links to your complaints procedure', source });

export const ACK_RULES: Record<string, { regime: string; rules: AckRule[] }> = {
  GB: { regime: 'FCA DISP 1.6.1R and DISP 1.2.1R(3)(b)', rules: [RECEIVED('DISP 1.6.1R(1)(a)'), DEADLINE('DISP 1.6.1R(1)(b)'), PROCEDURE('DISP 1.2.1R(3)(b)')] },
  IE: { regime: 'Consumer Protection Code 2025, Regulation 105(4)', rules: [PROCEDURE('Reg 105(4)(a)(i)'), { check: 'ombudsman', label: 'Says the customer can go to the ombudsman, with its contact details', source: 'Reg 105(4)(a)(ii)–(iii)' }] },
  FR: { regime: 'ACPR Recommendation 2022-R-01', rules: [PROCEDURE('§3.1.1 (accusé de réception)')] },
  ES: { regime: 'Ley 44/2002 as amended by Ley 10/2025', rules: [{ check: 'reference', label: 'Gives the complaint’s identifying key (reference)', source: 'art. 29 quater.1' }, { check: 'filed', label: 'Records the date the complaint was filed', source: 'art. 29 quater.1' }, DEADLINE('art. 29 bis.3')] },
};

export function ackRegime(country: string | null | undefined) {
  return country ? ACK_RULES[country] ?? null : null;
}

export type AckContext = { country: string | null | undefined; reference?: string | null | undefined; dateReceived?: string | null | undefined; finalDeadline?: string | null | undefined; procedureUrl?: string | null | undefined; adrName?: string | null | undefined; adrContact?: string | null | undefined; routeOpen: boolean };

const has = (body: string, v?: string | null) => !!v && v.trim().length > 0 && body.toLowerCase().includes(v.trim().toLowerCase());

/** Missing items in a merged acknowledgement letter (empty = ready to send). */
export function ackIssues(body: string, ctx: AckContext): (AckRule & { fix: string })[] {
  const regime = ackRegime(ctx.country);
  if (!regime) return [];
  const out: (AckRule & { fix: string })[] = [];
  for (const r of regime.rules) {
    if (r.check === 'received' && !(has(body, ctx.reference) || has(body, ctx.dateReceived))) out.push({ ...r, fix: 'Add the complaint reference or the date you received it.' });
    if (r.check === 'reference' && !has(body, ctx.reference)) out.push({ ...r, fix: 'Add the complaint reference ({reference}).' });
    if (r.check === 'filed' && !has(body, ctx.dateReceived)) out.push({ ...r, fix: 'Add the date you received it ({date_received}).' });
    if (r.check === 'deadline' && !has(body, ctx.finalDeadline)) out.push({ ...r, fix: 'Add the final response date ({final_deadline}).' });
    if (r.check === 'procedure') {
      if (!ctx.procedureUrl?.trim()) out.push({ ...r, fix: 'Set your complaints procedure link in Settings → Organisation, then use {complaints_procedure_url}.' });
      else if (!has(body, ctx.procedureUrl)) out.push({ ...r, fix: 'Add the procedure link ({complaints_procedure_url}).' });
    }
    if (r.check === 'ombudsman' && ctx.routeOpen && !(has(body, ctx.adrName) && has(body, ctx.adrContact))) out.push({ ...r, fix: 'Add the ombudsman paragraph ({adr_body_name} and {adr_body_contact}).' });
  }
  return out;
}

/** Template editor: which countries' rules an acknowledgement template would miss, from its placeholders. */
export function ackTemplateIssues(body: string, countries: readonly string[]) {
  const ph = (f: string) => body.includes(`{${f}}`);
  const pass: Record<AckCheck, boolean> = {
    received: ph('reference') || ph('date_received'),
    reference: ph('reference'),
    filed: ph('date_received'),
    deadline: ph('final_deadline'),
    procedure: ph('complaints_procedure_url'),
    ombudsman: ph('adr_referral') || (ph('adr_body_name') && ph('adr_body_contact')),
  };
  return countries.flatMap(cc => (ACK_RULES[cc]?.rules ?? []).filter(r => !pass[r.check]).map(r => ({ country: cc, ...r })));
}
