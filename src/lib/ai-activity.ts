// AI audit trail (upgrade 28, migration 0083).
//   Every AI call and every human decision on an AI-assisted triage leaves one append-only ai_activity row:
//   who, when, feature, model, prompt fingerprint, SHA-256 + size of the redacted text sent, outcome, time
//   taken and structured results only. No customer text, prompt or AI output is stored in the log.
//   Basis: EU AI Act art. 12 and 26(6) (logs kept by deployers), art. 26(2) (human oversight), FCA/PRA SS1/23.
import { queryOptions } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { Database, Json } from '@/integrations/supabase/types';
import { toCsv } from './csv';
import { CATEGORIES } from './complaints';
import { enumLabel } from './format';

export const AI_MODEL = 'openai/gpt-6-astra';
export type AiActivity = Database['public']['Tables']['ai_activity']['Row'];
export type AiFeature = 'triage_assessment' | 'reply_draft' | 'letter_check' | 'case_summary' | 'themes' | 'translation' | 'human_review';
export type AiStatus = 'ok' | 'error' | 'disabled' | 'demo_cap' | 'recorded';

export const FEATURES: Record<AiFeature, string> = { triage_assessment: 'Triage assessment', reply_draft: 'Reply draft', letter_check: 'Letter check', case_summary: 'Case summary', themes: 'Complaint themes', translation: 'Translation', human_review: 'Staff decision' };
export const STATUSES: Record<AiStatus, string> = { ok: 'Completed', error: 'Failed (keyword rules used)', disabled: 'Not run (AI switched off)', demo_cap: 'Not run (demo allowance used)', recorded: 'Recorded' };
export const canSeeAiActivity = (role: string | null | undefined) => role === 'org_admin' || role === 'complaints_manager' || role === 'read_only';

/** The firm's AI-use register: what each AI feature does, what it receives and the limits around it. */
export const AI_REGISTER = [
  {
    feature: 'Translation',
    purpose: 'Translates a complaint written in another language into English for staff, shown beside the original.',
    sent: 'The complaint text and what the customer wants, with the customer\'s name and identifiers replaced by placeholders.',
    limits: 'For understanding only. Not stored, never sent to the customer; replies are written by staff in the customer\'s language.',
  },
  {
    feature: 'Triage assessment',
    purpose: 'Suggests whether an incoming message is a complaint, the product and category, a root cause and signs of vulnerability.',
    sent: 'The message with card numbers, IBANs, email addresses, phone numbers and long numbers replaced by placeholders (names are not removed); its language; the firm\'s active root causes.',
    limits: 'Advisory only. A person decides every message. Keyword rules run first and stay if the AI fails. Reasons must quote the message word for word or the answer is thrown away.',
  },
  {
    feature: 'Reply draft',
    purpose: 'Drafts a reply to an ordinary query (never a complaint, never a vulnerable customer).',
    sent: 'The same redacted message, its language and the firm\'s name.',
    limits: 'Nothing is sent automatically. Staff edit and send it themselves. The draft may not promise money, dates or outcomes and marks facts to check as [CHECK: …].',
  },
  {
    feature: 'Letter check',
    purpose: 'Reads a letter before it is sent: unanswered points, contradictions with the recorded outcome or amounts, jargon, tone and unsupported promises.',
    sent: 'The letter, the complaint summary and what the customer wants, with the customer\'s name and identifiers replaced by placeholders; the recorded outcome and amounts.',
    limits: 'Advisory only. It never changes, blocks or sends a letter; the legal content checks (deadlines, ombudsman wording) stay rule-based. Run by the handler on request.',
  },
  {
    feature: 'Case summary',
    purpose: 'Summarises one complaint for a handover or review: what it is about, what has been done, what is outstanding and what needs care.',
    sent: 'The case details, timeline and letters, with the customer\'s name and identifiers replaced by placeholders.',
    limits: 'A reading aid only. Not stored; it never gives a view on the outcome. Anyone who can open the complaint can ask for one.',
  },
  {
    feature: 'Complaint themes',
    purpose: 'Groups a period\'s complaints into recurring problems to support root-cause analysis (DISP 1.3) and the board report.',
    sent: 'Up to 200 complaints from the period: reference, category, product, root cause, outcome and a redacted summary.',
    limits: 'Each theme must list its complaints, checked against what was sent; themes of fewer than 2 are dropped. The rule-based systemic-issue check still runs on its own.',
  },
] as const;

type Assessment = { verdict: string; confidence: number; suggested_category: string | null; suggested_product: string | null; suggested_root_cause_id: string | null; vulnerability_signals: unknown; needs_person: boolean };
/** Structured triage result for the log: codes and counts only, never quotes or text. */
export function assessmentResult(a: Assessment): Record<string, Json> {
  const signals = Array.isArray(a.vulnerability_signals) ? a.vulnerability_signals.length : 0;
  return { verdict: a.verdict, confidence: Math.round(a.confidence * 100) / 100, ...(a.suggested_category ? { category: a.suggested_category } : {}), ...(a.suggested_product ? { product: a.suggested_product } : {}), root_cause_suggested: Boolean(a.suggested_root_cause_id), vulnerability_signals: signals, needs_person: a.needs_person };
}
/** Structured reply-draft result for the log: size and number of [CHECK] gaps. */
export function draftResult(body: string): Record<string, Json> {
  return { chars: body.length, checks: (body.match(/\[CHECK:/g) ?? []).length };
}
export const redactionCount = (r: Record<string, number>) => Object.values(r).reduce((n, v) => n + v, 0);

const obj = (v: Json): Record<string, Json> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, Json> : {});

/** One line describing a row's result for people. */
export function describeResult(row: Pick<AiActivity, 'feature' | 'status' | 'result'>): string {
  const r = obj(row.result);
  if (row.feature === 'human_review') {
    const decision = { logged: 'logged as a complaint', not_complaint: 'marked not a complaint', dismissed: 'dismissed' }[String(r['decision'])] ?? String(r['decision'] ?? '');
    const ai = { complaint: 'complaint', not_complaint: 'not a complaint', unsure: 'unsure' }[String(r['ai_verdict'])] ?? String(r['ai_verdict'] ?? '');
    const kept = [r['category_kept'] === false ? 'category changed' : r['category_kept'] === true ? 'category kept' : '', r['product_kept'] === false ? 'product changed' : r['product_kept'] === true ? 'product kept' : ''].filter(Boolean);
    return `Staff ${decision}; AI said ${ai}${r['agreed'] === true ? ' (agreed)' : r['agreed'] === false ? ' (overruled)' : ''}${kept.length ? ` · ${kept.join(', ')}` : ''}`;
  }
  if (row.status !== 'ok') return STATUSES[row.status as AiStatus] ?? row.status;
  if (row.feature === 'letter_check') return Number(r['fix'] ?? 0) + Number(r['consider'] ?? 0) === 0 ? 'No findings' : `${r['fix'] ?? 0} to fix, ${r['consider'] ?? 0} to consider`;
  if (row.feature === 'translation') return `${r['chars'] ?? 0} characters translated`;
  if (row.feature === 'case_summary') return `${r['done'] ?? 0} done, ${r['outstanding'] ?? 0} outstanding, ${r['watch'] ?? 0} to watch`;
  if (row.feature === 'themes') return `${r['themes'] ?? 0} theme${r['themes'] === 1 ? '' : 's'} in ${r['complaints'] ?? 0} complaints`;
  if (row.feature === 'reply_draft') return `${r['chars'] ?? '?'} characters, ${r['checks'] ?? 0} [CHECK] gap${r['checks'] === 1 ? '' : 's'}`;
  const verdict = { complaint: 'Complaint', not_complaint: 'Not a complaint', unsure: 'Unsure' }[String(r['verdict'])] ?? String(r['verdict'] ?? '');
  const parts = [`${verdict} (${Math.round(Number(r['confidence'] ?? 0) * 100)}%)`];
  if (r['category']) parts.push((CATEGORIES as Record<string,string>)[String(r['category'])] ?? enumLabel(String(r['category'])));
  if (Number(r['vulnerability_signals'] ?? 0) > 0) parts.push(`${r['vulnerability_signals']} vulnerability signal${r['vulnerability_signals'] === 1 ? '' : 's'}`);
  if (r['needs_person'] === true) parts.push('needs a person');
  return parts.join(' · ');
}

export type AiSummary = { calls: number; completed: number; failed: number; notRun: number; decisions: number; agreed: number; overruled: number; agreementRate: number | null; avgMs: number | null };
/** Headline figures; agreement only counts decisions where agreement can be judged (not dismissals). */
export function summariseActivity(rows: readonly Pick<AiActivity, 'feature' | 'status' | 'result' | 'duration_ms'>[]): AiSummary {
  const calls = rows.filter(r => r.feature !== 'human_review');
  const reviews = rows.filter(r => r.feature === 'human_review');
  const agreed = reviews.filter(r => obj(r.result)['agreed'] === true).length;
  const overruled = reviews.filter(r => obj(r.result)['agreed'] === false).length;
  const timed = calls.filter(r => r.status === 'ok' && r.duration_ms != null);
  return {
    calls: calls.length,
    completed: calls.filter(r => r.status === 'ok').length,
    failed: calls.filter(r => r.status === 'error').length,
    notRun: calls.filter(r => r.status === 'disabled' || r.status === 'demo_cap').length,
    decisions: reviews.length, agreed, overruled,
    agreementRate: agreed + overruled ? Math.round((agreed / (agreed + overruled)) * 1000) / 10 : null,
    avgMs: timed.length ? Math.round(timed.reduce((n, r) => n + (r.duration_ms ?? 0), 0) / timed.length) : null,
  };
}

export function activityCsv(rows: readonly AiActivity[], nameOf: (id: string | null) => string): string {
  return toCsv([
    ['Occurred at (UTC)', 'Feature', 'Person', 'Status', 'Result', 'Model', 'Prompt SHA-256', 'Input SHA-256', 'Input characters', 'Redactions', 'Duration (ms)', 'Triage id', 'Complaint id', 'Log id'],
    ...rows.map(r => [r.occurred_at, FEATURES[r.feature as AiFeature] ?? r.feature, nameOf(r.user_id), STATUSES[r.status as AiStatus] ?? r.status, describeResult(r), r.model ?? '', r.prompt_sha256 ?? '', r.input_sha256 ?? '', r.input_chars ?? '', r.redactions ?? '', r.duration_ms ?? '', r.triage_id ?? '', r.complaint_id ?? '', r.id]),
  ]);
}

export const aiActivityQuery = (orgId: string, sinceIso: string) => queryOptions({
  queryKey: ['ai-activity', orgId, sinceIso],
  queryFn: async () => {
    const rows: AiActivity[] = [];
    for (let start = 0; ; start += 1000) {
      const { data, error } = await supabase.from('ai_activity').select('*').eq('org_id', orgId).gte('occurred_at', sinceIso).order('occurred_at', { ascending: false }).order('id').range(start, start + 999);
      if (error) throw error;
      rows.push(...data);
      if (data.length < 1000) break;
    }
    return rows;
  },
});
