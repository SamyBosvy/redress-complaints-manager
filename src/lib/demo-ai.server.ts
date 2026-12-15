import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { DEMO_AI_DAILY } from './demo';

type Client = SupabaseClient<Database>;

// True when the caller is a shared demo account and its firm has used today's
// AI allowance. Real accounts are never capped here. If the demo check itself
// fails, AI is skipped (keyword rules still run), so the cap fails closed.
export async function demoAiBlocked(user: Client, admin: Client, orgId: string, kind: keyof typeof DEMO_AI_DAILY): Promise<boolean> {
  const { data: demo, error: demoError } = await user.rpc('is_demo_session');
  if (demoError) return true;
  if (demo !== true) return false;
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  let count: number | null; let error: unknown;
  const feature = { check: 'letter_check', summary: 'case_summary', themes: 'themes', translate: 'translation' }[kind as 'check' | 'summary' | 'themes' | 'translate'];
  if (feature) {
    ({ count, error } = await admin.from('ai_activity').select('id', { count: 'exact', head: true }).eq('org_id', orgId).eq('feature', feature).in('status', ['ok', 'error']).gte('occurred_at', since));
  } else {
    let query = admin.from('complaint_triage').select('id', { count: 'exact', head: true }).eq('org_id', orgId);
    query = kind === 'assess' ? query.gte('created_at', since).in('ai_status', ['ok', 'error']) : query.gte('reply_drafted_at', since);
    ({ count, error } = await query);
  }
  if (error) return true;
  return (count ?? 0) >= DEMO_AI_DAILY[kind];
}
