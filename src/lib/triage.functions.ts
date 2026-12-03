import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { z } from 'zod';
import { triageInput,ruleSignals,redactMessage,mergeAssessment,optionalAi,replyBlockers,validateReply } from './triage';
import { inferTriage } from './triage.server';
import { inferReply } from './triage-reply.server';
import { demoAiBlocked } from './demo-ai.server';
import { DEMO_AI_LIMIT_MESSAGE, withDemoCapReason } from './demo';

export const assessMessage=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((input:unknown)=>triageInput.parse(input)).handler(async({data,context})=>{
  const {supabase,userId}=context;
  const {data:allowed,error:permissionError}=await supabase.rpc('has_org_role',{_org:data.orgId,_roles:['org_admin','complaints_manager','agent','qa_reviewer']});
  if(permissionError||!allowed)throw new Error('An active triage membership in this firm is required.');
  const {data:org,error:orgError}=await supabase.from('organisations').select('copilot_enabled').eq('id',data.orgId).single();
  if(orgError||!org)throw new Error('Could not read the firm settings.');
  const {supabaseAdmin}=await import('@/integrations/supabase/client.server');
  // Shared demo accounts get a small daily AI allowance; past it, keyword rules only.
  const demoCapped=org.copilot_enabled&&await demoAiBlocked(supabase,supabaseAdmin,data.orgId,'assess');
  const aiOn=org.copilot_enabled&&!demoCapped;
  const redacted=redactMessage(data.text);const rules=ruleSignals(data.text);
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(data.text))),byte=>byte.toString(16).padStart(2,'0')).join('');
  const base=mergeAssessment(rules,null,aiOn?'error':'disabled');
  const initial=demoCapped?withDemoCapReason(base):base;
  const {data:id,error:reserveError}=await supabaseAdmin.rpc('reserve_triage',{_org:data.orgId,_user:userId,_channel:data.channel,_language:data.language,_message:redacted.text,_hash:hash,_redactions:redacted.redactions,_rules:rules,_assessment:initial});
  if(reserveError||!id)throw new Error(reserveError?.message.startsWith('Limit reached:')?reserveError.message:'Could not save the assessment.');
  if(aiOn){
    const roots:{id:string;name:string}[]=[];
    let rootError=false;
    for(let start=0;;start+=200){const {data:page,error}=await supabase.from('root_causes').select('id,name').eq('org_id',data.orgId).eq('active',true).order('id').range(start,start+199);if(error){rootError=true;break;}roots.push(...page);if(page.length<200)break;}
    // A concurrent Admin switch-off is honoured before any provider call.
    const {data:current,error:settingError}=await supabase.from('organisations').select('copilot_enabled').eq('id',data.orgId).single();
    const result=await optionalAi(!rootError&&!settingError&&current?.copilot_enabled===true,()=>inferTriage(redacted.text,data.language,roots),redacted.text,roots.map(r=>r.id));
    const status=rootError||settingError?'error':result.status;
    const merged=mergeAssessment(rules,result.ai,status);
    const {error}=await supabaseAdmin.from('complaint_triage').update(merged).eq('id',id).eq('org_id',data.orgId).eq('decision','pending');
    // Rules already persisted if a concurrent archive or decision prevents finalisation.
    if(error)console.warn('Triage finalisation unavailable');
  }
  const {data:row,error}=await supabase.from('complaint_triage').select('*').eq('id',id).eq('org_id',data.orgId).single();
  if(error||!row)throw new Error('Assessment saved, but it could not be read back. Open recent assessments.');
  return row;
});
const replyInput=z.object({orgId:z.string().uuid(),triageId:z.string().uuid()}).strict();
/** Copilot part 2: one advisory reply draft for an assessment that needs no person. Nothing is sent. */
export const draftTriageReply=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((input:unknown)=>replyInput.parse(input)).handler(async({data,context})=>{
  const {supabase,userId}=context;
  const {data:manager}=await supabase.rpc('has_org_role',{_org:data.orgId,_roles:['org_admin','complaints_manager']});
  const {data:handler}=await supabase.rpc('has_org_role',{_org:data.orgId,_roles:['agent','qa_reviewer']});
  const {data:row,error:rowError}=await supabase.from('complaint_triage').select('*').eq('id',data.triageId).eq('org_id',data.orgId).single();
  if(rowError||!row)throw new Error('This assessment is unavailable.');
  if(!manager&&!(handler&&row.created_by===userId))throw new Error('Only the person who ran this assessment, or a manager, can draft a reply.');
  const {data:org,error:orgError}=await supabase.from('organisations').select('copilot_enabled,legal_name').eq('id',data.orgId).single();
  if(orgError||!org)throw new Error('Could not read the firm settings.');
  const blockers=replyBlockers(row,org.copilot_enabled);
  if(blockers.length)throw new Error(blockers[0]);
  const {supabaseAdmin}=await import('@/integrations/supabase/client.server');
  if(await demoAiBlocked(supabase,supabaseAdmin,data.orgId,'draft'))throw new Error(DEMO_AI_LIMIT_MESSAGE);
  let body:string;
  try{body=validateReply(await inferReply(row.message_redacted,row.language,org.legal_name));}
  catch{throw new Error('The AI could not draft a reply. Please write it yourself.');}
  const {data:saved,error}=await supabaseAdmin.from('complaint_triage').update({reply_draft:body,reply_drafted_at:new Date().toISOString()}).eq('id',row.id).eq('org_id',data.orgId).eq('decision','pending').eq('needs_person',false).is('reply_draft',null).select('*').single();
  if(error||!saved)throw new Error('Could not save the draft; the assessment may have been decided or already drafted.');
  return saved;
});
