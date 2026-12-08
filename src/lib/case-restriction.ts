// Case-level restriction (upgrade 27, migration 0082).
//   A restricted complaint is visible only to Org Admins, Team Leads, the assigned handler and people given
//   access by name. The database (RLS + can_view_case) is the gate; these helpers only shape the UI.
import { queryOptions } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';

export type CaseAccess = Database['public']['Tables']['case_access']['Row'];
type Role = string | null | undefined;
type Member = { user_id: string; role: string; active?: boolean | null; name: string };

/** Only Team Leads and Org Admins restrict a case or give access. */
export const canManageRestriction = (role: Role) => role === 'org_admin' || role === 'complaints_manager';

/** Roles that see every restricted case without being named. */
export const seesAllRestricted = (role: Role) => canManageRestriction(role);

/** Form check mirroring set_case_restriction / grant_case_access. */
export function restrictionReasonProblem(reason: string, min = 10): string | null {
  const n = reason.trim().length;
  if (n < min) return `Give a reason of at least ${min} characters.`;
  if (n > 500) return 'Keep the reason under 500 characters.';
  return null;
}

/** People who could be given access by name: active members who would not already see the case. */
export function grantableMembers(members: readonly Member[], access: readonly Pick<CaseAccess, 'user_id'>[], assignedTo: string | null | undefined): Member[] {
  const named = new Set(access.map(a => a.user_id));
  return members
    .filter(m => m.active !== false && !seesAllRestricted(m.role) && m.user_id !== assignedTo && !named.has(m.user_id))
    .sort((a, b) => a.name.localeCompare(b.name, 'en'));
}

/** Who can see a restricted case, for the card: everyone with automatic access, then the named people. */
export function whoCanSee(members: readonly Member[], access: readonly Pick<CaseAccess, 'user_id'>[], assignedTo: string | null | undefined) {
  const named = new Set(access.map(a => a.user_id));
  const active = members.filter(m => m.active !== false);
  return {
    automatic: active.filter(m => seesAllRestricted(m.role) || m.user_id === assignedTo).sort((a, b) => a.name.localeCompare(b.name, 'en')),
    named: active.filter(m => named.has(m.user_id)).sort((a, b) => a.name.localeCompare(b.name, 'en')),
  };
}

export const caseAccessQuery = (orgId: string, caseId: string) => queryOptions({
  queryKey: ['case-access', orgId, caseId],
  queryFn: async () => {
    const { data, error } = await supabase.from('case_access').select('*').eq('org_id', orgId).eq('complaint_id', caseId).order('granted_at');
    if (error) throw error;
    return data;
  },
});

/** Ids of the restricted complaints this person can see (for the queue badge). */
export const restrictedCasesQuery = (orgId: string) => queryOptions({
  queryKey: ['restricted-cases', orgId],
  queryFn: async () => {
    const { data, error } = await supabase.from('complaints').select('id').eq('org_id', orgId).eq('restricted', true).limit(1000);
    if (error) throw error;
    return new Set(data.map(r => r.id));
  },
  staleTime: 60_000,
});

export const restrictionError = (e: unknown) => e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : 'Something went wrong.';
