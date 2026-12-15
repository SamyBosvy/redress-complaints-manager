// AI case summary and complaint themes (upgrade 30, migration 0085). Advisory reading aids only:
//   nothing the AI writes is stored, sent or used to decide anything. Inputs are redacted first.
import { z } from 'zod';
import type { Json } from '@/integrations/supabase/types';
import { redactMessage } from './triage';
import { customerHider } from './letter-check';

const text = (max: number) => z.string().min(1).max(max);
const clean = (s: string) => redactMessage(s).text;

// ---------- Case summary ----------
export const caseSummaryInput = z.object({ orgId: z.string().uuid(), caseId: z.string().uuid() }).strict();
export const aiCaseSummarySchema = z.object({
  about: text(500),
  done: z.array(text(300)).max(8),
  outstanding: z.array(text(300)).max(6),
  watch: z.array(text(300)).max(4),
}).strict();
export type CaseSummary = z.infer<typeof aiCaseSummarySchema>;

type CaseRow = { reference: string | null; complainant_name: string | null; status: string | null; category: string | null; product: string | null; country_code: string | null; received_at: string | null; final_due: string | null; extended_due: string | null; holding_sent_at: string | null; summary: string | null; desired_outcome: string | null; outcome: string | null; vulnerable: boolean | null; redress_amount: number | null; redress_currency: string | null };
type EventRow = { kind: string; created_at: string; detail: Json };
type LetterRow = { kind: string; status: string; sent_at: string | null; subject: string | null; body: string };

const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);
const obj = (v: Json): Record<string, Json> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, Json> : {});

/** The case file as the AI sees it: customer name and identifiers hidden, notes and letters shortened, ≤ ~16k characters. */
export function prepareCaseSummary(c: CaseRow, events: readonly EventRow[], letters: readonly LetterRow[]) {
  const hide = customerHider(c.complainant_name);
  let redactions = 0;
  const h = (s: string) => { const r = hide(s); redactions += Object.values(r.redactions).reduce((a, b) => a + b, 0); return r.text; };
  const timeline = events.filter(e => !e.kind.startsWith('ai_')).slice(-120).map(e => {
    const d = obj(e.detail);
    const what = e.kind === 'note' ? `note: ${h(short(String(d['text'] ?? ''), 600))}`
      : e.kind === 'status' ? `status ${String(d['before'] ?? '')} → ${String(d['after'] ?? '')}`
      : e.kind;
    return `${e.created_at.slice(0, 10)} ${what}`;
  });
  const sent = letters.filter(l => l.status === 'sent' || l.status === 'pending_approval').slice(-8).map(l => ({ kind: l.kind, status: l.status, date: l.sent_at?.slice(0, 10) ?? null, text: h(short(`${l.subject ?? ''}\n${l.body}`, 1500)) }));
  const input = {
    case: { reference: c.reference, status: c.status, category: c.category, product: c.product, country: c.country_code, received: c.received_at?.slice(0, 10) ?? null,
      final_response_due: c.final_due, holding_letter_sent: Boolean(c.holding_sent_at), ...(c.holding_sent_at ? { extended_deadline_in_force: c.extended_due } : { extended_deadline_only_if_a_holding_letter_is_sent: c.extended_due }), vulnerable_customer: Boolean(c.vulnerable),
      recorded_outcome: c.outcome, redress: c.redress_amount == null ? null : `${c.redress_currency ?? ''} ${Number(c.redress_amount).toFixed(2)}`.trim(),
      complaint: h(c.summary ?? ''), outcome_customer_wants: h(c.desired_outcome ?? '') },
    timeline, letters: sent,
  };
  return { input, chars: JSON.stringify(input).length, redactions };
}

export function validateCaseSummary(value: unknown): CaseSummary {
  const r = aiCaseSummarySchema.parse(value);
  return { about: clean(r.about), done: r.done.map(clean), outstanding: r.outstanding.map(clean), watch: r.watch.map(clean) };
}
export const caseSummaryResult = (r: CaseSummary): Record<string, Json> => ({ done: r.done.length, outstanding: r.outstanding.length, watch: r.watch.length });

// ---------- Themes ----------
export const themesInput = z.object({ orgId: z.string().uuid(), from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).strict();
export const THEMES_MAX_COMPLAINTS = 200;
export const aiThemesSchema = z.object({
  overview: text(700),
  themes: z.array(z.object({ title: text(100), description: text(500), references: z.array(z.string().max(40)).max(200), suggested_action: z.string().max(400) }).strict()).max(8),
}).strict();
export type Theme = { title: string; description: string; suggestedAction: string; references: string[]; ids: string[] };
export type ThemesResult = { overview: string; themes: Theme[]; analysed: number; capped: boolean };

type ComplaintRow = { id: string; reference: string; complainant_name: string | null; category: string | null; product: string | null; outcome: string | null; root_cause_id: string | null; summary: string | null };
export function prepareThemes(rows: readonly ComplaintRow[], rootName: (id: string | null) => string | null) {
  let redactions = 0;
  const items = rows.slice(0, THEMES_MAX_COMPLAINTS).map(r => {
    const s = customerHider(r.complainant_name)(short(r.summary ?? '', 500));
    redactions += Object.values(s.redactions).reduce((a, b) => a + b, 0);
    return { ref: r.reference, category: r.category, product: r.product, root_cause: rootName(r.root_cause_id), outcome: r.outcome, text: s.text };
  });
  return { items, redactions, chars: JSON.stringify(items).length, capped: rows.length > THEMES_MAX_COMPLAINTS };
}

/** A theme counts only complaints that were actually sent; themes covering fewer than 2 are dropped. Largest first. */
export function validateThemes(value: unknown, sent: readonly { ref: string }[], idOf: (ref: string) => string | undefined, capped: boolean): ThemesResult {
  const r = aiThemesSchema.parse(value);
  const known = new Set(sent.map(s => s.ref));
  const themes = r.themes.map(t => {
    const references = [...new Set(t.references.filter(ref => known.has(ref)))].sort();
    return { title: clean(t.title), description: clean(t.description), suggestedAction: clean(t.suggested_action), references, ids: references.map(idOf).filter((x): x is string => !!x) };
  }).filter(t => t.references.length >= 2).sort((a, b) => b.references.length - a.references.length);
  return { overview: clean(r.overview), themes, analysed: sent.length, capped };
}
export const themesResult = (r: ThemesResult): Record<string, Json> => ({ complaints: r.analysed, themes: r.themes.length, sizes: r.themes.map(t => t.references.length) });

// ---------- Translation (upgrade 29) ----------
export const translateInput = z.object({ orgId: z.string().uuid(), caseId: z.string().uuid() }).strict();
export const aiTranslationSchema = z.object({ from_language: text(60), summary: text(4000), desired_outcome: z.string().max(2000) }).strict();
export type CaseTranslation = { from_language: string; summary: string; desired_outcome: string; original: { summary: string; desired_outcome: string } };
/** The complaint text exactly as sent to the AI: the customer's name and identifiers replaced. */
export function prepareTranslation(c: { complainant_name: string | null; summary: string | null; desired_outcome: string | null; language: string | null }) {
  const hide = customerHider(c.complainant_name);
  const s = hide(c.summary ?? ''), d = hide(c.desired_outcome ?? '');
  const redactions = [s, d].reduce((n, r) => n + Object.values(r.redactions).reduce((a, b) => a + b, 0), 0);
  const input = { language: c.language ?? 'unknown', summary: s.text, desired_outcome: d.text };
  return { input, redactions, chars: s.text.length + d.text.length };
}
export function validateTranslation(value: unknown, original: { summary: string; desired_outcome: string }): CaseTranslation {
  const r = aiTranslationSchema.parse(value);
  return { from_language: clean(r.from_language), summary: clean(r.summary), desired_outcome: clean(r.desired_outcome), original };
}
export const translationResult = (r: CaseTranslation): Record<string, Json> => ({ chars: r.summary.length + r.desired_outcome.length });
