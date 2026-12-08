// Ombudsman cases (upgrade 32, migration 0086): intake, triage and case files for complaints the ombudsman
//   refers to the firm (FOS UK, FSPO IE, Banco de España ES, or the country's configured ADR body).
//   Deadlines are entered as the ombudsman gives them; the only rule computed here is the FOS proactive
//   settlement window: an offer counts as proactively settled if made within 14 days of the FOS telling the
//   business it moved the complaint to investigation (financial-ombudsman.org.uk, "Time limits for businesses").
import { queryOptions } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';
import { adrScheme } from './letters';

export type OmbudsmanCase = Database['public']['Tables']['ombudsman_cases']['Row'];
export const STAGES = { referred: 'New referral', jurisdiction: 'Jurisdiction check', investigation: 'Investigation', view: 'View / assessment', final_decision: 'Final decision', closed: 'Closed' } as const;
export type Stage = keyof typeof STAGES;
export const REFERRALS = { premature: 'Firm to answer first', ready: 'Ombudsman dealing with it' } as const;

export const canManageOmbudsman = (role: string | null | undefined, userId: string, assignedTo: string | null | undefined) =>
  role === 'org_admin' || role === 'complaints_manager' || (role === 'agent' && !!assignedTo && assignedTo === userId);
export const canSeeOmbudsman = (role: string | null | undefined) => role === 'org_admin' || role === 'complaints_manager' || role === 'agent' || role === 'read_only';

type Triage = { status: string | null; holding_sent_at: string | null; final_due: string | null; extended_due: string | null };
/** Has the firm had its chance to answer? Final response sent or closed, or the deadline in force has passed → the ombudsman can deal with it. */
export function suggestReferral(c: Triage, today: string): { type: keyof typeof REFERRALS; why: string } {
  if (c.status === 'final_response_sent' || c.status === 'closed' || c.status === 'escalated_to_adr') return { type: 'ready', why: 'The final response has been sent.' };
  const due = c.holding_sent_at ? c.extended_due : c.final_due;
  if (due && due < today) return { type: 'ready', why: `No final response yet and the deadline (${due}) has passed.` };
  return { type: 'premature', why: 'No final response yet and the firm is still within its time limit: answer it as a complaint first and tell the ombudsman.' };
}

export type DueState = { label: string; tone: 'muted' | 'warning' | 'destructive' | 'success' };
const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const addDays = (d: string, n: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

/** Where the case file stands against the ombudsman's date. */
export function fileState(o: Pick<OmbudsmanCase, 'file_due' | 'file_sent_on' | 'stage'>, today: string): DueState {
  if (o.file_sent_on) return o.file_due && o.file_sent_on > o.file_due ? { label: 'File sent late', tone: 'destructive' } : { label: 'File sent', tone: 'success' };
  if (o.stage === 'closed') return { label: 'Closed', tone: 'muted' };
  if (!o.file_due) return { label: 'No file date yet', tone: 'muted' };
  const left = days(today, o.file_due);
  if (left < 0) return { label: `File overdue by ${-left} day${left === -1 ? '' : 's'}`, tone: 'destructive' };
  if (left === 0) return { label: 'File due today', tone: 'destructive' };
  if (left <= 3) return { label: `File due in ${left} day${left === 1 ? '' : 's'}`, tone: 'warning' };
  return { label: `File due in ${left} days`, tone: 'muted' };
}

/** FOS only: last day for a proactive settlement offer (14 days after the FOS says the case moved to investigation). */
export function settlementWindow(body: string, investigationOn: string | null, today: string): { ends: string; open: boolean; daysLeft: number } | null {
  if (adrScheme(body) !== 'fos' || !investigationOn) return null;
  const ends = addDays(investigationOn, 14);
  return { ends, open: today <= ends, daysLeft: days(today, ends) };
}

export type FileInput = {
  positionSummary: string; finalSent: boolean; ackSent: boolean; correspondence: number; firmDocuments: number;
  outcome: string | null; redressRecorded: boolean; notesIncluded: boolean;
};
export type CheckItem = { label: string; ok: boolean; required: boolean; fix: string };
/** Redress's own checklist for a complete business file (not an ombudsman form). */
export function fileChecklist(f: FileInput): CheckItem[] {
  const upheld = f.outcome === 'upheld' || f.outcome === 'partially_upheld';
  return [
    { label: 'Position summary', ok: f.positionSummary.trim().length >= 200, required: true, fix: 'Write the firm\'s position (at least 200 characters): what happened, what you decided and why, what you offered.' },
    { label: 'Final response letter', ok: f.finalSent, required: true, fix: 'Send the final response first, or explain in the position summary why there is none.' },
    { label: 'Acknowledgement letter', ok: f.ackSent, required: false, fix: 'No acknowledgement was sent; say so in the position summary.' },
    { label: 'Customer correspondence attached', ok: f.correspondence > 0, required: true, fix: 'Attach the customer\'s complaint and any emails or chat transcripts (category "Correspondence").' },
    { label: 'Firm records attached (terms, statements, logs)', ok: f.firmDocuments > 0, required: false, fix: 'Attach the terms and conditions, statements or system records you rely on (category "Firm document").' },
    { label: 'Redress recorded', ok: !upheld || f.redressRecorded, required: upheld, fix: 'The complaint is upheld: record what was paid or offered on the Outcome card.' },
    { label: 'Internal notes included', ok: f.notesIncluded, required: false, fix: 'Include notes if they show how the complaint was investigated.' },
  ];
}
export const fileBlockers = (items: CheckItem[]) => items.filter(i => i.required && !i.ok);

export const ombudsmanCasesQuery = (orgId: string) => queryOptions({
  queryKey: ['ombudsman-cases', orgId],
  queryFn: async () => {
    const { data, error } = await supabase.from('ombudsman_cases').select('*').eq('org_id', orgId).order('received_on', { ascending: false }).limit(1000);
    if (error) throw error;
    const ids = [...new Set(data.map(d => d.complaint_id))];
    const { data: cs, error: e2 } = ids.length ? await supabase.from('complaints').select('id,reference,complainant_name,status,country_code,assigned_to').in('id', ids) : { data: [], error: null };
    if (e2) throw e2;
    return data.map(o => ({ ...o, complaint: (cs ?? []).find(c => c.id === o.complaint_id) ?? null }));
  },
});
export const caseOmbudsmanQuery = (orgId: string, caseId: string) => queryOptions({
  queryKey: ['ombudsman-cases', orgId, caseId],
  queryFn: async () => {
    const { data, error } = await supabase.from('ombudsman_cases').select('*').eq('org_id', orgId).eq('complaint_id', caseId).order('received_on', { ascending: false });
    if (error) throw error;
    return data;
  },
});

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource)), b => b.toString(16).padStart(2, '0')).join('');
}
export const safeFileName = (s: string) => s.replace(/[^\p{L}\p{N}._ -]+/gu, '_').replace(/\s+/g, ' ').trim().slice(0, 120) || 'file';
