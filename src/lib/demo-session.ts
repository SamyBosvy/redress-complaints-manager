import { queryOptions, useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

// UI hint only: hides account and trial/billing controls for shared demo
// accounts. The database (migrations 0045+) is what actually refuses changes.
export const demoSessionQuery = (user: string | undefined) => queryOptions({
  queryKey: ['demo-session', user],
  enabled: !!user,
  staleTime: Infinity,
  queryFn: async () => {
    const { data, error } = await supabase.rpc('is_demo_session');
    if (error) throw error;
    return data === true;
  },
});

export function useIsDemoSession(user: string | undefined): boolean {
  return useQuery(demoSessionQuery(user)).data === true;
}

/** True only once the check has answered "not a demo account". */
export function useIsConfirmedRealSession(user: string | undefined): boolean {
  return useQuery(demoSessionQuery(user)).data === false;
}
