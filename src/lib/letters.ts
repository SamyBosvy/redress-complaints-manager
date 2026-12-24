import { formatDay, firmTimeZone } from './dates';
import type { Database } from "@/integrations/supabase/types";
import { PRODUCTS, CATEGORIES, type QueueRow } from './complaints';

export type TemplateKind = Database["public"]["Enums"]["template_kind"];

export const TEMPLATE_KINDS: Record<TemplateKind, string> = {
  acknowledgement: "Acknowledgement",
  holding: "Holding response",
  final_upheld: "Final response — Upheld",
  final_partially_upheld: "Final response — Partially upheld",
  final_not_upheld: "Final response — Not upheld",
  information_request: "Information request",
  closure: "Closure",
  summary_resolution: "Summary resolution (UK, resolved quickly)",
  progress_update: "Progress update",
  custom: "Custom letter",
};
export type BuiltInKind = Exclude<TemplateKind, "custom">;
export const BUILT_IN_KINDS = (Object.keys(TEMPLATE_KINDS) as TemplateKind[]).filter((k): k is BuiltInKind => k !== "custom");
export type CustomLetterType = { id: string; name: string; description?: string | null; requires_adr_block: boolean; archived_at: string | null };
/** Composer/editor choice: a built-in kind or `custom:<type id>`. */
export type LetterChoice = { kind: TemplateKind; customTypeId: string | null };
export const CUSTOM_LETTER_NOTE = "Custom letters do not change the complaint status or deadlines.";
export function choiceValue(kind: TemplateKind, customTypeId: string | null = null) {
  return kind === "custom" && customTypeId ? `custom:${customTypeId}` : kind;
}
export function parseChoice(value: string): LetterChoice {
  if (value.startsWith("custom:")) return { kind: "custom", customTypeId: value.slice(7) };
  return { kind: value as TemplateKind, customTypeId: null };
}
/** Built-in types first (fixed order), then active custom types alphabetically under "Custom".
 *  The summary resolution communication is offered only for UK complaints (FCA DISP 1.5); progress updates only
 *  where the complaint's rule requires them (Ireland CPC 2025 Reg 105(4)(d)). */
export function composerGroups(types: readonly CustomLetterType[], country?: string | null, progressUpdates?: boolean) {
  const builtIn = BUILT_IN_KINDS.filter(k => (k !== "summary_resolution" || country === undefined || country === "GB") && (k !== "progress_update" || country === undefined || progressUpdates === true));
  const custom = types.filter(t => !t.archived_at).slice().sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
  return [
    { label: "Built-in", options: builtIn.map(k => ({ value: k as string, label: TEMPLATE_KINDS[k] })) },
    ...(custom.length ? [{ label: "Custom", options: custom.map(t => ({ value: choiceValue("custom", t.id), label: t.name })) }] : []),
  ];
}
/** Display label; custom letters prefer the current type name, then a snapshot name. */
export function letterTypeLabel(kind: TemplateKind | string, customTypeId: string | null | undefined, types: readonly CustomLetterType[] = [], snapshot?: string | null) {
  if (kind === "custom") return types.find(t => t.id === customTypeId)?.name ?? snapshot ?? TEMPLATE_KINDS.custom;
  return TEMPLATE_KINDS[kind as TemplateKind] ?? kind;
}
/** Whether a template of this type must contain the ADR referral block. */
export function needsAdrBlock(kind: TemplateKind, type?: Pick<CustomLetterType, "requires_adr_block"> | null) {
  return kind === "custom" ? Boolean(type?.requires_adr_block) : isFinal(kind) || kind === "summary_resolution";
}
export function validateLetterTypeName(name: string, others: readonly { id: string; name: string }[], selfId?: string) {
  const n = name.trim();
  if (n.length < 2 || n.length > 80) return "Use 2–80 characters.";
  if (others.some(o => o.id !== selfId && o.name.trim().toLowerCase() === n.toLowerCase())) return "A letter type with this name already exists.";
  return null;
}

export const MERGE_FIELDS = [
  "customer_name", "reference", "date_received", "final_deadline",
  "adr_body_name", "adr_body_contact", "adr_referral", "agent_name", "firm_name",
  "complainant_first_name", "customer_ref", "product", "category", "date_of_letter", "ack_deadline", "days_to_final", "complaint_summary", "outcome", "root_cause", "redress_amount", "firm_address", "firm_complaints_email", "agent_email", "regulatory_statement", "complaints_procedure_url", "portal_link",
] as const;
export type MergeValues = Partial<Record<(typeof MERGE_FIELDS)[number], string>>;
export const MERGE_GROUPS = {
  Customer: ['customer_name', 'complainant_first_name', 'customer_ref'],
  Complaint: ['reference', 'product', 'category', 'complaint_summary', 'agent_name', 'agent_email', 'portal_link'],
  Deadlines: ['date_received', 'date_of_letter', 'ack_deadline', 'final_deadline', 'days_to_final'],
  Outcome: ['outcome', 'root_cause', 'redress_amount'],
  'Firm/ADR': ['firm_name', 'firm_address', 'firm_complaints_email', 'complaints_procedure_url', 'regulatory_statement', 'adr_body_name', 'adr_body_contact', 'adr_referral'],
} satisfies Record<string, readonly (keyof MergeValues)[]>;
export const SAMPLE_VALUES: MergeValues = { portal_link: 'https://redress.example/status/3f9c…', customer_name: 'Anna Kowalska', complainant_first_name: 'Anna', customer_ref: 'CUS-1042', reference: 'RDR-2026-000123', product: 'Credit transfer', category: 'Fees and charges', complaint_summary: 'An unexpected fee was charged for a transfer.', agent_name: 'Alex Martin', agent_email: 'alex@example.com', date_received: '02 Nov 2026', date_of_letter: '16 Nov 2026', ack_deadline: '09 Nov 2026', final_deadline: '23 Nov 2026', days_to_final: '5', outcome: 'Upheld', root_cause: 'Incorrect fees applied', redress_amount: 'EUR 25.00', firm_name: 'Example Payments', firm_address: '10 Example Street\nParis, France', firm_complaints_email: 'complaints@example.com', complaints_procedure_url: 'https://example.com/complaints', regulatory_statement: 'Regulated by Example Regulator (reference EX-0001).', adr_body_name: 'Example ADR body', adr_body_contact: 'adr@example.com', adr_referral: 'If you are not satisfied with our response, you may refer your complaint to Example ADR body free of charge. Contact: adr@example.com.' };
export const MERGE_LABELS = Object.fromEntries(MERGE_FIELDS.map(f => [f, f.replaceAll('_', ' ').replace(/^./, c => c.toUpperCase())])) as Record<keyof MergeValues, string>;
export function unknownPlaceholders(text: string) {
  return [...new Set([...text.matchAll(/\{([^{}\s]+)\}/g)].map(m => m[1]).filter(k => !MERGE_FIELDS.some(f => f === k)))];
}
export function insertAtCursor(text: string, field: keyof MergeValues, start: number, end = start) {
  const token = `{${field}}`;
  const from = Math.max(0, Math.min(text.length, start));
  return { text: text.slice(0, from) + token + text.slice(Math.max(from, end)), cursor: from + token.length };
}
export const LETTER_LOCALES: Record<string, string> = { en: 'en-GB', fr: 'fr-FR', es: 'es-ES', pt: 'pt-PT', pl: 'pl-PL', nl: 'nl-NL', de: 'de-DE', it: 'it-IT', lt: 'lt-LT', sv: 'sv-SE', da: 'da-DK', cs: 'cs-CZ', ro: 'ro-RO', ga: 'ga-IE' };
/** A date as written in a letter: "03 Dec 2026" in English, the letter's own language otherwise ("3 décembre 2026").
 *  Date-only values never shift; timestamps use the firm's time zone (dates.ts). */
export function letterDate(value: string, language?: string | null) {
  if (!language || language === 'en' || !LETTER_LOCALES[language]) return formatDate(value);
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const d = new Date(dateOnly ? `${value}T12:00:00Z` : value);
  if (Number.isNaN(d.getTime())) return formatDate(value);
  return d.toLocaleDateString(LETTER_LOCALES[language], { day: 'numeric', month: 'long', year: 'numeric', timeZone: dateOnly ? 'UTC' : firmTimeZone() });
}
export function caseMergeValues(c: Partial<QueueRow>, context: { firm: string; address?: string | null | undefined; firmEmail?: string | null | undefined; procedureUrl?: string | null | undefined; agent?: string | undefined; agentEmail?: string | undefined; adrName?: string | null | undefined; adrContact?: string; regulatoryStatement?: string; rootCause?: string; language?: string; date?: Date; extended?: boolean }): MergeValues {
  const language = context.language ?? c.language ?? 'en';
  const locale = LETTER_LOCALES[language] ?? 'en-GB';
  const date = (value?: string | null) => value ? letterDate(value, language) : '';
  return { customer_name: c.complainant_name ?? '', complainant_first_name: c.complainant_name?.trim().split(/\s+/)[0] ?? '', customer_ref: c.customer_ref ?? '', reference: c.reference ?? '', product: c.product ? PRODUCTS[c.product] : '', category: c.category ? CATEGORIES[c.category] : '', complaint_summary: c.summary ?? '', date_received: date(c.received_at), date_of_letter: letterDate((context.date ?? new Date()).toISOString(), language), ack_deadline: date(c.ack_due), final_deadline: date(context.extended || c.holding_sent_at ? c.extended_due : c.final_due), days_to_final: c.days_left == null ? '' : String(c.days_left), outcome: c.outcome?.replaceAll('_', ' ').replace(/^./, x => x.toUpperCase()) ?? '', root_cause: context.rootCause ?? c.root_cause_category ?? '', redress_amount: c.redress_amount != null && c.redress_currency ? new Intl.NumberFormat(locale, { style: 'currency', currency: c.redress_currency, currencyDisplay: 'code' }).format(c.redress_amount) : '', firm_name: context.firm, firm_address: context.address ?? '', firm_complaints_email: context.firmEmail ?? '', complaints_procedure_url: context.procedureUrl ?? '', regulatory_statement: context.regulatoryStatement ?? '', agent_name: context.agent ?? '', agent_email: context.agentEmail ?? '', adr_body_name: context.adrName ?? '', adr_body_contact: context.adrContact ?? '', adr_referral: adrReferralText(context.adrName, context.adrContact, c.country_code) };
}

/** Which referral wording applies, from the ADR body the firm configured for the customer's country. */
export type AdrScheme = "fos" | "fspo" | "bde" | "generic";
export function adrScheme(name?: string | null): AdrScheme {
  const n = (name ?? "").trim();
  if (/financial services (and|&) pensions ombudsman|\bfspo\b/i.test(n)) return "fspo";
  if (/financial ombudsman service|\bfos\b/i.test(n)) return "fos";
  if (/banco de espa(ñ|n)a|bank of spain/i.test(n)) return "bde";
  return "generic";
}
/** Official contact details, checked against fspo.ie/contact and financial-ombudsman.org.uk/contact-us (Dec 2026). */
export const FSPO_CONTACT = "Lincoln House, Lincoln Place, Dublin 2, D02 VH29, by phone on +353 1 567 7000, by email at info@fspo.ie or online at www.fspo.ie";
export const FOS_CONTACT = "Exchange Tower, London E14 9SR, by phone on 0800 023 4567, by email at complaint.info@financial-ombudsman.org.uk or online at www.financial-ombudsman.org.uk";
/** UK: FCA DISP 1 Annex 3 wording (1), used when the firm does not consent to waive the six-month time limit. */
export const FOS_REFERRAL = `You have the right to refer your complaint to the Financial Ombudsman Service, free of charge – but you must do so within six months of the date of this letter.

If you do not refer your complaint in time, the Ombudsman will not have our permission to consider your complaint and so will only be able to do so in very limited circumstances. For example, if the Ombudsman believes that the delay was as a result of exceptional circumstances.

You can contact the Financial Ombudsman Service at ${FOS_CONTACT}.`;
/** Ireland: Consumer Protection Code — how and when to refer, and the Ombudsman's contact details. */
export const FSPO_REFERRAL = `If you are not satisfied with our response, you have the right to refer your complaint to the Financial Services and Pensions Ombudsman (FSPO), free of charge. The FSPO is an independent body that deals with complaints about financial service providers.

You can contact the FSPO at ${FSPO_CONTACT}.`;
/** Spain: Banco de España complaints service (Ley 10/2025 requires the route and how to use it). Checked against bde.es (Dec 2026). */
export const BDE_CONTACT = "C/ Alcalá 48, 28014 Madrid, by phone on 900 54 54 54 or +34 91 338 88 30, or online through the Banco de España Sede Electrónica (sedeelectronica.bde.es)";
export const BDE_REFERRAL = `If you are not satisfied with our response, you can refer your complaint, free of charge, to the complaints service of the Banco de España (Departamento de Conducta de Entidades).

You can contact it at ${BDE_CONTACT}.`;
/** English referral paragraph for {adr_referral}; empty when no ADR body is set, so the placeholder stays visible. */
export function adrReferralText(name?: string | null, contact?: string | null, country?: string | null) {
  const scheme = adrScheme(name);
  if (scheme === "fos") return FOS_REFERRAL;
  if (scheme === "fspo") return FSPO_REFERRAL;
  if (scheme === "bde") return BDE_REFERRAL;
  const n = (name ?? "").trim();
  if (!n) return "";
  const c = (contact ?? "").trim();
  // France (ACPR 2022-R-01 §3.2): say when the mediator can be approached; one-year limit from Code de la consommation L612-2.
  if (country === "FR") return `If you are not satisfied with our response, you can refer your complaint to ${n}, free of charge, now that you have our answer. You must do so within one year of your written complaint to us.${c ? ` You can contact the mediator at ${c}.` : ""}`;
  return `If you are not satisfied with our response, you may refer your complaint to ${n} free of charge.${c ? ` Contact: ${c}.` : ""}`;
}
/** {adr_referral} is English wording, so only English templates may use it. */
export function adrReferralLanguageIssue(text: string, language: string) {
  return language !== "en" && text.includes("{adr_referral}") ? "{adr_referral} inserts English wording. In other languages, write the referral yourself with {adr_body_name} and {adr_body_contact}." : null;
}

export function isFinal(kind: TemplateKind) {
  return kind.startsWith("final_");
}

/** Replace {field} placeholders; unknown or empty fields are left visible so the agent notices. */
export function mergeTemplate(text: string, values: MergeValues) {
  return text.replace(/\{([a-z_]+)\}/g, (m, k: string) => {
    const v = values[k as keyof MergeValues];
    return v ? v : m;
  });
}

/** Final responses must tell the customer about the ADR body. */
export function hasAdrBlock(body: string) {
  return body.includes("{adr_referral}") || (body.includes("{adr_body_name}") && body.includes("{adr_body_contact}"));
}

/** Status the complaint moves to when a letter of this kind is marked sent (null = no change).
 *  When the org requires QA, final responses go to pending_qa instead of final_response_sent. */
export function statusAfterLetter(kind: TemplateKind, current: string, qaRequired = false) {
  if (kind === "acknowledgement") return current === "received" ? "acknowledged" : null;
  if (kind === "holding") return "holding_response_sent";
  if (isFinal(kind)) return qaRequired ? "pending_qa" : "final_response_sent";
  if (kind === "closure") return "closed";
  return null;
}

export function formatDate(d: string | null | undefined) {
  return formatDay(d);
}

/** Gaps still open in a letter: "[Findings and remedy]" style prompts from its own template, and merge fields nothing filled. Text the handler put in brackets is theirs. */
export function openGaps(body: string, templateBody: string): string[] {
  const prompts = (templateBody.match(/\[[^\][\n]+\]/g) ?? []).filter(gap => body.includes(gap));
  return [...new Set([...prompts, ...(body.match(/\{[a-z_]+\}/g) ?? [])])];
}

/** Holding-letter placeholder the agent must replace with the reason for the delay. */
export const DELAY_PLACEHOLDER = '[reason for the delay]';
/** A letter being written, and where the delay reason sits in it. The place is remembered, never searched for by its text: a one-letter reason would match anywhere in the letter. */
export type LetterDraft = { body: string; reasonAt: { start: number; end: number } | null };
const placeholderAt = (body: string): LetterDraft['reasonAt'] => {
  const start = body.indexOf(DELAY_PLACEHOLDER);
  return start === -1 ? null : { start, end: start + DELAY_PLACEHOLDER.length };
};
export function letterDraft(body: string): LetterDraft { return { body, reasonAt: placeholderAt(body) }; }
/** Puts the typed delay reason into its place in the letter; clearing the reason restores the placeholder. */
export function withDelayReason(draft: LetterDraft, reason: string): LetterDraft {
  const at = draft.reasonAt;
  if (!at) return draft;
  const text = reason.trim() || DELAY_PLACEHOLDER;
  return { body: draft.body.slice(0, at.start) + text + draft.body.slice(at.end), reasonAt: { start: at.start, end: at.start + text.length } };
}
/** The agent edited the letter itself: the reason's place moves with the text around it, and is given up once the reason itself was rewritten. */
export function editLetterDraft(draft: LetterDraft, body: string): LetterDraft {
  const { body: old, reasonAt: at } = draft;
  if (!at) return letterDraft(body);
  const max = Math.min(old.length, body.length);
  let head = 0;
  while (head < max && old[head] === body[head]) head++;
  let tail = 0;
  while (tail < max - head && old[old.length - 1 - tail] === body[body.length - 1 - tail]) tail++;
  if (head >= at.end) return { body, reasonAt: at };
  const shift = body.length - old.length;
  if (old.length - tail <= at.start) return { body, reasonAt: { start: at.start + shift, end: at.end + shift } };
  return letterDraft(body);
}
