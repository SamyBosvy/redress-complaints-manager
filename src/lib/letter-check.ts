// AI letter checker (upgrade 29, migration 0084): advisory review of a letter before it is sent.
//   FCA Consumer Duty consumer understanding (PRIN 2A.5), DISP 1.6 / PSD2 art. 101: a final response must
//   address every point raised, in plain language. The AI only reads; it never blocks, edits or sends.
import { z } from 'zod';
import { fitOptText, fitText, firstN } from './ai-fit';
import type { Json } from '@/integrations/supabase/types';
import { redactMessage } from './triage';

export const TOPICS = {
  unanswered_point: 'Point not answered',
  outcome_mismatch: 'Does not match the recorded outcome',
  unclear: 'Hard to understand',
  jargon: 'Jargon',
  tone: 'Tone',
  promise: 'Promise or commitment',
  missing_information: 'Missing information',
  other: 'Other',
} as const;
export type Topic = keyof typeof TOPICS;

export const letterCheckInput = z.object({
  orgId: z.string().uuid(), caseId: z.string().uuid(),
  kind: z.string().min(1).max(40), language: z.string().regex(/^[a-z]{2}$/),
  subject: z.string().max(500), body: z.string().trim().min(20).max(20000),
}).strict();

export const aiLetterCheckSchema = z.object({
  summary: fitText(600),
  findings: firstN(z.object({
    severity: z.enum(['fix', 'consider']),
    topic: z.enum(Object.keys(TOPICS) as [Topic, ...Topic[]]),
    quote: z.string().max(600),
    issue: fitText(500),
    suggestion: fitOptText(800),
  }).strict(), 12),
}).strict();
export type LetterCheck = z.infer<typeof aiLetterCheckSchema>;

type Case = { received_at?: string | null; final_due?: string | null; extended_due?: string | null; holding_sent_at?: string | null; complainant_name: string | null; summary: string | null; desired_outcome: string | null; outcome: string | null; redress_amount: number | null; redress_currency: string | null; goodwill_amount: number | null; goodwill_currency: string | null; country_code: string | null };

/** Replaces the customer's full name and each part of it (3+ letters) with [CUSTOMER], then redacts identifiers. */
export function customerHider(complainantName: string | null | undefined) {
  const name = (complainantName ?? '').trim();
  const parts = name ? [name, ...name.split(/\s+/).filter(p => p.length >= 3)].sort((a, b) => b.length - a.length) : [];
  return (text: string) => {
    let out = text;
    for (const p of parts) out = out.replace(new RegExp(p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu'), '[CUSTOMER]');
    return redactMessage(out);
  };
}

/** Replace the customer's name everywhere, then the usual identifiers. Returns what is sent to the AI. */
export function prepareLetterCheck(c: Case, input: { kind: string; language: string; subject: string; body: string }) {
  const hide = customerHider(c.complainant_name);
  const letter = hide(`${input.subject}\n\n${input.body}`);
  const summary = hide(c.summary ?? '');
  const wanted = hide(c.desired_outcome ?? '');
  const money = (a: number | null, cur: string | null) => (a == null ? null : `${cur ?? ''} ${Number(a).toFixed(2)}`.trim());
  return {
    letter: letter.text,
    redactions: [letter, summary, wanted].reduce((n, r) => n + Object.values(r.redactions).reduce((x, y) => x + y, 0), 0),
    context: {
      letter_type: input.kind, letter_language: input.language, customer_country: c.country_code,
      complaint_summary: summary.text, outcome_customer_wants: wanted.text,
      received: c.received_at?.slice(0, 10) ?? null, final_response_due: c.final_due ?? null, extended_deadline_if_holding_letter: c.extended_due ?? null, holding_letter_already_sent: Boolean(c.holding_sent_at),
      recorded_outcome: c.outcome, redress: money(c.redress_amount, c.redress_currency), goodwill: money(c.goodwill_amount, c.goodwill_currency),
    },
  };
}

/** Keep only well-formed findings; a quote that is not an exact part of the letter sent is dropped, not trusted. */
export function validateLetterCheck(value: unknown, letterSent: string): LetterCheck {
  const r = aiLetterCheckSchema.parse(value);
  const clean = (s: string) => redactMessage(s).text;
  return {
    summary: clean(r.summary),
    findings: r.findings.map(f => ({ ...f, quote: f.quote && letterSent.includes(f.quote) ? f.quote : '', issue: clean(f.issue), suggestion: clean(f.suggestion) }))
      .sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'fix' ? -1 : 1)),
  };
}

/** Counts only, for the AI activity log and the timeline. */
export function letterCheckResult(kind: string, r: LetterCheck): Record<string, Json> {
  const topics: Record<string, number> = {};
  for (const f of r.findings) topics[f.topic] = (topics[f.topic] ?? 0) + 1;
  return { letter: kind, fix: r.findings.filter(f => f.severity === 'fix').length, consider: r.findings.filter(f => f.severity === 'consider').length, topics };
}

/** The checker is offered to people who can send letters on the case. */
export function canCheckLetter(role: string | null | undefined, userId: string, assignedTo: string | null | undefined) {
  return role === 'org_admin' || role === 'complaints_manager' || role === 'qa_reviewer' || (role === 'agent' && (!assignedTo || assignedTo === userId));
}
