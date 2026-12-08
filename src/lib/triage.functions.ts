import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { z } from 'zod';
import { triageInput,ruleSignals,redactMessage,mergeAssessment,optionalAi,replyBlockers,validateReply } from './triage';
import { inferTriage, TRIAGE_INSTRUCTIONS } from './triage.server';
import { inferReply, replyInstructions } from './triage-reply.server';
import { logAiActivity, sha256Hex } from './ai-activity.server';
import { AI_MODEL, assessmentResult, draftResult, redactionCount } from './ai-activity';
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
  const logBase={org_id:data.orgId,user_id:userId,feature:'triage_assessment',triage_id:id,input_sha256:await sha256Hex(redacted.text),input_chars:redacted.text.length,redactions:redactionCount(redacted.redactions)} as const;
  if(demoCapped)await logAiActivity(supabaseAdmin,{...logBase,status:'demo_cap',result:{}});
  if(aiOn){
    const roots:{id:string;name:string}[]=[];
    let rootError=false;
    for(let start=0;;start+=200){const {data:page,error}=await supabase.from('root_causes').select('id,name').eq('org_id',data.orgId).eq('active',true).order('id').range(start,start+199);if(error){rootError=true;break;}roots.push(...page);if(page.length<200)break;}
    // A concurrent Admin switch-off is honoured before any provider call.
    const {data:current,error:settingError}=await supabase.from('organisations').select('copilot_enabled').eq('id',data.orgId).single();
    const started=Date.now();
    const result=await optionalAi(!rootError&&!settingError&&current?.copilot_enabled===true,()=>inferTriage(redacted.text,data.language,roots),redacted.text,roots.map(r=>r.id));
    const durationMs=Date.now()-started;
    const status=rootError||settingError?'error':result.status;
    const merged=mergeAssessment(rules,result.ai,status);
    // Logged before finalising, so even an assessment that cannot be saved leaves its AI call on record.
    await logAiActivity(supabaseAdmin,{...logBase,status,...(status==='disabled'?{}:{model:AI_MODEL,prompt_sha256:await sha256Hex(TRIAGE_INSTRUCTIONS),duration_ms:durationMs}),result:status==='ok'?assessmentResult(merged):{}});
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
  if(await demoAiBlocked(supabase,supabaseAdmin,data.orgId,'draft')){await logAiActivity(supabaseAdmin,{org_id:data.orgId,user_id:userId,feature:'reply_draft',triage_id:row.id,status:'demo_cap',result:{}});throw new Error(DEMO_AI_LIMIT_MESSAGE);}
  const logBase={org_id:data.orgId,user_id:userId,feature:'reply_draft',triage_id:row.id,model:AI_MODEL,prompt_sha256:await sha256Hex(replyInstructions(org.legal_name,row.language)),input_sha256:await sha256Hex(row.message_redacted),input_chars:row.message_redacted.length} as const;
  let body:string;const started=Date.now();
  try{body=validateReply(await inferReply(row.message_redacted,row.language,org.legal_name));}
  catch{await logAiActivity(supabaseAdmin,{...logBase,status:'error',duration_ms:Date.now()-started,result:{}});throw new Error('The AI could not draft a reply. Please write it yourself.');}
  await logAiActivity(supabaseAdmin,{...logBase,status:'ok',duration_ms:Date.now()-started,result:draftResult(body)});
  const {data:saved,error}=await supabaseAdmin.from('complaint_triage').update({reply_draft:body,reply_drafted_at:new Date().toISOString()}).eq('id',row.id).eq('org_id',data.orgId).eq('decision','pending').eq('needs_person',false).is('reply_draft',null).select('*').single();
  if(error||!saved)throw new Error('Could not save the draft; the assessment may have been decided or already drafted.');
  return saved;
});
