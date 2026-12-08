import { queryOptions } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

/** Complaints whose clock is paused right now (Spain, art. 29 quater.2): one small org-wide read shared by the
 *  queue, My day and the case page, so a paused complaint never shows a running countdown. */
export const openPausesQuery = (orgId: string) => queryOptions({
  queryKey: ['open-pauses', orgId],
  enabled: !!orgId,
  queryFn: async () => {
    const { data, error } = await supabase.from('complaint_clock_pauses').select('complaint_id').eq('org_id', orgId).is('ended_at', null);
    if (error) throw error;
    return new Set((data ?? []).map(r => r.complaint_id));
  },
});
