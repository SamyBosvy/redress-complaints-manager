import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

// UI hint only: hides account controls for shared demo accounts. The database
// (migration 0045) is what actually refuses the changes.
export function useIsDemoSession(user: string | undefined): boolean {
  const q = useQuery({
    queryKey: ['demo-session', user],
    enabled: !!user,
    staleTime: Infinity,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('is_demo_session');
      if (error) throw error;
      return data === true;
    },
  });
  return q.data === true;
}
