// Root cause → action → did it work (0093). The database guard is authoritative; this mirrors it for the UI
// and works out the before/after complaint rates the effectiveness review is based on.
import { queryOptions } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';

export type RootCauseAction = Database['public']['Tables']['root_cause_actions']['Row'];
export const EFFECTIVE_LABELS = { yes: 'Worked', partly: 'Partly worked', no: 'Did not work' } as const;
export const canManageActions = (role: string | null | undefined) => role === 'org_admin' || role === 'complaints_manager';

export const rootCauseActionsQuery = (org: string) => queryOptions({
  queryKey: ['root-cause-actions', org],
  queryFn: async () => {
    const [causes, actions, complaints] = await Promise.all([
      supabase.from('root_causes').select('id,name,active,sort_order').eq('org_id', org).order('sort_order'),
      supabase.from('root_cause_actions').select('*').eq('org_id', org).order('created_at', { ascending: false }),
      supabase.from('complaints').select('id,root_cause_id,received_at').eq('org_id', org).not('root_cause_id', 'is', null).limit(5000),
    ]);
    for (const r of [causes, actions, complaints]) if (r.error) throw r.error;
    return { causes: causes.data ?? [], actions: actions.data ?? [], complaints: complaints.data ?? [] };
  },
});

export type ActionState = 'open' | 'overdue' | 'awaiting_check' | 'check_due' | 'reviewed' | 'cancelled';
export function actionState(a: Pick<RootCauseAction, 'status' | 'due_on' | 'check_on' | 'reviewed_at'>, today: string): ActionState {
  if (a.status === 'cancelled') return 'cancelled';
  if (a.status === 'open') return a.due_on < today ? 'overdue' : 'open';
  if (a.reviewed_at) return 'reviewed';
  return a.check_on && a.check_on <= today ? 'check_due' : 'awaiting_check';
}
export const STATE_LABELS: Record<ActionState, string> = { open: 'Open', overdue: 'Overdue', awaiting_check: 'Done · check pending', check_due: 'Check due', reviewed: 'Reviewed', cancelled: 'Cancelled' };

const DAY = 86_400_000;
/** Complaints with this root cause per 30 days, in the same-length window before completion and since it. */
export function beforeAfter(complaints: readonly { root_cause_id: string | null; received_at: string }[], cause: string, doneOn: string, today: string) {
  const done = Date.parse(`${doneOn}T00:00:00Z`), now = Date.parse(`${today}T23:59:59Z`);
  const days = Math.max(1, Math.round((now - done) / DAY));
  const start = done - days * DAY;
  let before = 0, after = 0;
  for (const c of complaints) {
    if (c.root_cause_id !== cause) continue;
    const t = Date.parse(c.received_at);
    if (t >= start && t < done) before++; else if (t >= done && t <= now) after++;
  }
  const per30 = (n: number) => Math.round(n / days * 30 * 10) / 10;
  return { days, before, after, beforeRate: per30(before), afterRate: per30(after) };
}

/** Complaints per root cause over the last 90 days and the 90 before, to see where to act. */
export function causeTrend(complaints: readonly { root_cause_id: string | null; received_at: string }[], today: string) {
  const end = Date.parse(`${today}T23:59:59Z`), mid = end - 90 * DAY, start = mid - 90 * DAY;
  const out = new Map<string, { recent: number; prior: number }>();
  for (const c of complaints) {
    if (!c.root_cause_id) continue;
    const t = Date.parse(c.received_at), v = out.get(c.root_cause_id) ?? { recent: 0, prior: 0 };
    if (t > mid && t <= end) v.recent++; else if (t > start && t <= mid) v.prior++;
    out.set(c.root_cause_id, v);
  }
  return out;
}
