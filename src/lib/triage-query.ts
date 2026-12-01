import { queryOptions } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';
export type TriageRow=Database['public']['Tables']['complaint_triage']['Row'];
export const recentTriageQuery=(orgId:string)=>queryOptions({queryKey:['triage',orgId],queryFn:async()=>{
  const {data,error}=await supabase.from('complaint_triage').select('*').eq('org_id',orgId).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(20);if(error)throw error;return data;
}});
export const triagePrefillQuery=(orgId:string,id:string)=>queryOptions({queryKey:['triage-prefill',orgId,id],queryFn:async()=>{
  const {data,error}=await supabase.from('complaint_triage').select('*').eq('org_id',orgId).eq('id',id).eq('decision','pending').single();if(error)throw new Error('This assessment is unavailable or has already been decided.');return data;
}});
export async function decideTriage(orgId:string,id:string,decision:'logged'|'not_complaint'|'dismissed',complaintId:string|null=null){
  const {data,error}=await supabase.from('complaint_triage').update({decision,complaint_id:complaintId}).eq('org_id',orgId).eq('id',id).eq('decision','pending').select('id').single();
  if(error||!data)throw new Error('Could not record the decision; it may already have been decided.');
}