import { createFileRoute } from '@tanstack/react-router';
import { queryOptions, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { ComplaintImport } from '@/components/complaint-import';
import { supabase } from '@/integrations/supabase/client';
import { membershipQuery, useMembership } from '@/lib/org';
import { canImport } from '@/lib/import';
import { pageHead } from '@/lib/settings';

const importMembersQuery = (orgId: string) => queryOptions({
  queryKey: ['import-members', orgId],
  queryFn: async () => {
    try {
      // Members list readable by every member (the directory RPC is Org Admin only, so Team Leads got nothing).
      const { data: rows, error } = await supabase.from('org_members').select('user_id, role, active').eq('org_id', orgId);
      if (error) return null;
      const { data: profiles, error: profileError } = rows.length ? await supabase.from('profiles').select('id, email').in('id', rows.map(r => r.user_id)) : { data: [], error: null };
      if (profileError) return null;
      return rows.map(r => ({ user_id: r.user_id, role: r.role, active: r.active, email: profiles?.find(p => p.id === r.user_id)?.email ?? null }));
    } catch { return null; }
  },
});
export const Route = createFileRoute('/_authenticated/app/settings/import')({
  staticData: { sitemap: false },
  loader: async ({ context }) => {
    const membership = await context.queryClient.ensureQueryData(membershipQuery);
    if (membership?.org && canImport(membership.role)) await context.queryClient.ensureQueryData(importMembersQuery(membership.org.id));
  },
  head: () => pageHead('Import complaints', 'Map and validate existing complaint files before importing them into your firm.'),
  component: ImportPage,
});
function ImportPage() {
  const membership = useMembership();
  if (!membership?.org || !canImport(membership.role)) return <p>Only Org Admins and Team Leads can import complaints.</p>;
  return <ImportContent orgId={membership.org.id} userId={membership.user.id} />;
}
function ImportContent({ orgId, userId }: { orgId: string; userId: string }) {
  const { data: members } = useSuspenseQuery(importMembersQuery(orgId));
  const queryClient = useQueryClient();
  return <ComplaintImport key={orgId} orgId={orgId} userId={userId} members={members} insert={rows => supabase.from('complaints').insert(rows.map(row=>({...row,assignment_source:'import'})))} onComplete={() => { void queryClient.invalidateQueries({ queryKey: ['queue'] }); void queryClient.invalidateQueries({queryKey:['workload',orgId]}); }} />;
}