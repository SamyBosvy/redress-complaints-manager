// Systemic-issue alerts (upgrade 23, migration 0078). UK FCA DISP 1.3.3R: identify and remedy recurring or
// systemic problems; DISP 1.3.3BG: identify root causes, prioritise, decide whether and how to correct them,
// report to senior people. The database (refresh_systemic_alerts) decides what is flagged; this file words it.
import { queryOptions } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';
import { CATEGORIES, PRODUCTS } from './complaints';
import type { QueueSearch } from './queue';

export type SystemicAlert = Database['public']['Tables']['systemic_alerts']['Row'];
export const DECISIONS = {
  remedy: 'Systemic: fix the cause (and check other products)',
  monitor: 'Keep watching',
  not_systemic: 'Not systemic',
} as const;
export type Decision = keyof typeof DECISIONS;

export const canRunSystemic = (role: string | null | undefined) => role === 'org_admin' || role === 'complaints_manager';
export const canSeeSystemic = (role: string | null | undefined) => canRunSystemic(role) || role === 'read_only';

/** "Fees and charges · Debit/credit card" or the root cause name. */
export function alertSubject(a: Pick<SystemicAlert, 'signal' | 'category' | 'product' | 'root_cause'>) {
  if (a.signal === 'root_cause') return `Root cause: ${a.root_cause ?? ''}`;
  const cat = CATEGORIES[a.category as keyof typeof CATEGORIES] ?? a.category ?? '';
  const prod = PRODUCTS[a.product as keyof typeof PRODUCTS] ?? a.product ?? '';
  return `${cat} · ${prod}`;
}

/** "4 complaints in 14 days (usually 0.5)". */
export function alertFigures(a: Pick<SystemicAlert, 'signal' | 'complaints' | 'window_days' | 'baseline'>) {
  const usual = Number(a.baseline);
  const what = a.signal === 'root_cause' ? 'closed with this root cause' : 'received';
  return `${a.complaints} ${a.complaints === 1 ? 'complaint' : 'complaints'} ${what} in ${a.window_days} days (usually ${usual === 0 ? 'none' : usual.toLocaleString('en-GB', { maximumFractionDigits: 2 })})`;
}

/** Queue filters that show the complaints behind an alert. Root causes need the managed root-cause id. */
export function alertQueueSearch(a: SystemicAlert, rootCauseIds: Record<string, string>): QueueSearch | null {
  if (a.signal === 'category') return { tab: 'all', category: a.category ?? undefined, product: a.product ?? undefined, received_from: a.window_from, received_to: a.window_to };
  const id = a.root_cause ? rootCauseIds[a.root_cause] : undefined;
  return id ? { tab: 'all', root_cause: id } : null;
}

export const systemicAlertsQuery = (orgId: string, run: boolean) => queryOptions({
  queryKey: ['systemic-alerts', orgId],
  queryFn: async () => {
    // Team Leads and Org Admins run the check first; Compliance only reads.
    if (run) { const { error } = await supabase.rpc('refresh_systemic_alerts', { _org: orgId }); if (error) throw error; }
    const { data, error } = await supabase.from('systemic_alerts').select('*').eq('org_id', orgId).order('reviewed_at', { ascending: false, nullsFirst: true }).order('last_detected', { ascending: false }).limit(50);
    if (error) throw error;
    return data;
  },
  staleTime: 5 * 60_000,
});

export async function reviewAlert(orgId: string, id: string, decision: Decision, note: string) {
  const { error } = await supabase.rpc('review_systemic_alert', { _org: orgId, _id: id, _decision: decision, _note: note.trim() });
  if (error) throw error;
}
