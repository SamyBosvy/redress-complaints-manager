import { enumLabel } from '@/lib/format';
import { formatDateTime } from '@/lib/dates';
import {createFileRoute,Link} from '@tanstack/react-router';
import {useServerFn} from '@tanstack/react-start';
import {useQueryClient,useSuspenseQuery} from '@tanstack/react-query';
import {useState} from 'react';
import {toast} from 'sonner';
import {Button} from '@/components/ui/button';
import {Textarea} from '@/components/ui/textarea';
import {Badge} from '@/components/ui/badge';
import {Field,Pick} from '@/components/settings/controls';
import {membershipQuery,useMembership} from '@/lib/org';
import {CHANNELS,LANGUAGES,PRODUCTS,CATEGORIES} from '@/lib/complaints';
import {pageHead} from '@/lib/settings';
import {assessMessage,draftTriageReply} from '@/lib/triage.functions';
import {triageRoles,triageInput,replyBlockers} from '@/lib/triage';
import {recentTriageQuery,decideTriage,type TriageRow} from '@/lib/triage-query';

const TRIAGE_VERDICT:Record<string,string>={complaint:'Complaint',not_complaint:'Not a complaint',unsure:'Unsure'};
const TRIAGE_DECISION:Record<string,string>={pending:'Awaiting decision',logged:'Logged as complaint',not_complaint:'Marked not a complaint',dismissed:'Dismissed'};
export const Route=createFileRoute('/_authenticated/app/triage')({
  staticData: { sitemap: false },
  head:()=>pageHead('Triage','Advisory complaint identification and classification for Redress.'),
  loader:async({context})=>{const m=await context.queryClient.ensureQueryData(membershipQuery);if(m?.org&&m.role!=='read_only')await context.queryClient.ensureQueryData(recentTriageQuery(m.org.id));},
  component:TriagePage,
});
function TriagePage(){const m=useMembership();if(!m?.org||!triageRoles.some(r=>r===m.role))return <p className="text-muted-foreground">Triage is available to complaint handlers and QA reviewers.</p>;return <TriagePanel key={m.org.id} orgId={m.org.id} userId={m.user.id} manager={m.role==='org_admin'||m.role==='complaints_manager'} enabled={m.org.copilot_enabled}/>;}
function TriagePanel({orgId,userId,manager,enabled}:{orgId:string;userId:string;manager:boolean;enabled:boolean}){
  const [channel,setChannel]=useState('email');const [language,setLanguage]=useState('en');const [text,setText]=useState('');
  const [busy,setBusy]=useState(false);const [selected,setSelected]=useState<TriageRow|null>(null);const [decisionBusy,setDecisionBusy]=useState(false);
  const assess=useServerFn(assessMessage);const qc=useQueryClient();const {data:recent}=useSuspenseQuery(recentTriageQuery(orgId));
  const row=selected?(recent.find(r=>r.id===selected.id)??selected):null;
  async function submit(e:React.FormEvent){e.preventDefault();const parsed=triageInput.safeParse({orgId,channel,language,text});if(!parsed.success){toast.error('Enter a message between 1 and 20,000 characters.');return;}setBusy(true);try{const result=await assess({data:parsed.data});setSelected(result);await qc.invalidateQueries({queryKey:['triage',orgId]});}catch(error){toast.error(error instanceof Error?error.message:'Could not assess the message. Your text has been kept.');}finally{setBusy(false);}}
  async function decide(decision:'not_complaint'|'dismissed'){if(!row)return;setDecisionBusy(true);try{await decideTriage(orgId,row.id,decision);await qc.invalidateQueries({queryKey:['triage',orgId]});toast.success('Decision recorded.');}catch(error){toast.error(error instanceof Error?error.message:'Could not record the decision.');}finally{setDecisionBusy(false);}}
  return <div className="mx-auto max-w-5xl space-y-8"><header><h1 className="text-2xl font-semibold">Triage</h1><p className="mt-1 text-sm text-muted-foreground">{enabled?'AI and keyword rules':'Keyword rules only · AI is off'} · Advisory assessment</p></header>
    <form onSubmit={submit} className="space-y-4"><fieldset disabled={busy} className="space-y-4"><div className="grid gap-4 sm:grid-cols-2"><Field label="Channel"><Pick value={channel} onChange={setChannel} options={CHANNELS}/></Field><Field label="Message language"><Pick value={language} onChange={setLanguage} options={LANGUAGES}/></Field></div><Field label="Customer message"><Textarea rows={8} maxLength={20000} value={text} onChange={e=>setText(e.target.value)} aria-describedby="triage-redaction" required/></Field><div className="flex flex-wrap justify-between gap-2 text-sm text-muted-foreground"><p id="triage-redaction">Email addresses, IBANs, card numbers and numeric identifiers are removed. Names are not removed.</p><span className="tabular">{text.length.toLocaleString()} / 20,000</span></div></fieldset><Button disabled={busy||!text.trim()} type="submit">{busy?'Assessing message…':'Assess message'}</Button>{busy&&<p role="status" className="text-sm text-muted-foreground">Assessment in progress. Your message is kept until the assessment finishes.</p>}</form>
    {row&&<section aria-label="Assessment result" className="space-y-4 border-t pt-6"><div className="flex flex-wrap items-center gap-3"><h2 className="font-semibold">Assessment</h2><Badge variant="outline">{row.verdict==='complaint'?'Complaint':row.verdict==='unsure'?'Unsure':'Not a complaint'}</Badge><span className="text-sm">Confidence: {row.ai_status==='ok'?`${Math.round(row.confidence*100)}%`:'not assessed'}</span><span className="text-sm text-muted-foreground">{row.ai_status==='ok'?'AI + rules':row.ai_status==='error'?'AI unavailable · rules only':'Rules only'}</span></div>
      {row.needs_person&&<div role="alert" className="border-l-4 border-warning bg-warning/10 p-4"><h3 className="font-semibold">A person must handle this</h3><ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{row.needs_person_reasons.map(reason=><li key={reason}>{reason}</li>)}</ul></div>}
      <div className="space-y-3">{Array.isArray(row.reasons)&&row.reasons.map((reason,i)=>{if(!reason||typeof reason!=='object'||Array.isArray(reason))return null;return <blockquote key={i} className="border-l-2 pl-4"><p className="whitespace-pre-wrap break-words">“{String(reason['quote']??'')}”</p><p className="mt-1 text-sm text-muted-foreground">{String(reason['why']??'')}</p></blockquote>;})}</div>
      {Array.isArray(row.vulnerability_signals)&&row.vulnerability_signals.length>0&&<div><h3 className="font-semibold">Possible vulnerability</h3><ul className="list-disc pl-5 text-sm">{row.vulnerability_signals.map((signal,i)=><li key={i}>{String(signal)}</li>)}</ul></div>}
      <dl className="grid gap-3 text-sm sm:grid-cols-2"><div><dt className="text-muted-foreground">Suggested product</dt><dd>{row.suggested_product?PRODUCTS[row.suggested_product]:'No suggestion'}</dd></div><div><dt className="text-muted-foreground">Suggested category</dt><dd>{row.suggested_category?CATEGORIES[row.suggested_category]:'No suggestion'}</dd></div></dl>
      <ReplyDraft row={row} orgId={orgId} enabled={enabled} canAct={manager||row.created_by===userId} onSaved={item=>{setSelected(item);void qc.invalidateQueries({queryKey:['triage',orgId]});}}/>
      <details><summary className="cursor-pointer text-sm font-medium">Redacted message</summary><p className="mt-2 whitespace-pre-wrap break-words text-sm">{row.message_redacted}</p></details>
      {row.decision==='pending'&&(manager||row.created_by===userId)?<div className="flex flex-wrap gap-2"><Button asChild disabled={decisionBusy}><Link to="/app/new" search={{triage:row.id}}>Log as complaint</Link></Button><Button variant="outline" disabled={decisionBusy} onClick={()=>void decide('not_complaint')}>Not a complaint</Button><Button variant="ghost" disabled={decisionBusy} onClick={()=>void decide('dismissed')}>Dismiss</Button></div>:<p className="text-sm text-muted-foreground">Decision: {row.decision.replace('_',' ')}</p>}
    </section>}
    <section className="border-t pt-6"><h2 className="mb-3 font-semibold">Recent assessments</h2>{recent.length===0?<p className="text-sm text-muted-foreground">No assessments yet. Paste a customer message above to see whether it is a complaint; it then appears here so the team can log it or close it.</p>:<ul className="divide-y">{recent.map(item=><li key={item.id}><Button variant="ghost" className="h-auto min-h-12 w-full flex-wrap justify-between gap-2 rounded-none py-3 text-left" onClick={()=>setSelected(item)}><span>{formatDateTime(item.created_at)} · {CHANNELS[item.channel]}</span><span className="text-muted-foreground">{TRIAGE_VERDICT[item.verdict]??enumLabel(item.verdict)} · {TRIAGE_DECISION[item.decision]??enumLabel(item.decision)}</span></Button></li>)}</ul>}</section>
  </div>;
}
function ReplyDraft({row,orgId,enabled,canAct,onSaved}:{row:TriageRow;orgId:string;enabled:boolean;canAct:boolean;onSaved:(row:TriageRow)=>void}){
  const draft=useServerFn(draftTriageReply);const [busy,setBusy]=useState(false);
  if(row.reply_draft)return <DraftText text={row.reply_draft}/>;
  const blockers=replyBlockers(row,enabled);
  if(row.decision!=='pending'||!enabled)return null;
  if(blockers.length)return <p className="text-sm text-muted-foreground">No AI reply for this message: {blockers[0]}</p>;
  if(!canAct)return null;
  async function run(){setBusy(true);try{onSaved(await draft({data:{orgId,triageId:row.id}}));toast.success('Draft reply ready to check.');}catch(error){toast.error(error instanceof Error?error.message:'Could not draft a reply.');}finally{setBusy(false);}}
  return <div><Button variant="outline" disabled={busy} onClick={()=>void run()}>{busy?'Drafting…':'Draft a reply'}</Button><p className="mt-1 text-xs text-muted-foreground">One AI draft per message, for ordinary queries only. You check it and send it yourself.</p></div>;
}
function DraftText({text}:{text:string}){
  const [value,setValue]=useState(text);
  return <section aria-label="Draft reply" className="space-y-2 rounded-md border p-4"><h3 className="font-semibold">Draft reply (AI)</h3><p className="text-sm text-muted-foreground">Check and edit before sending. Fill in every [CHECK: …] and replace placeholders like [EMAIL]. Redress never sends this, and your edits here are not saved.</p><Textarea rows={10} value={value} onChange={e=>setValue(e.target.value)} aria-label="Draft reply text"/><Button variant="outline" onClick={()=>void navigator.clipboard.writeText(value).then(()=>toast.success('Reply copied.'),()=>toast.error('Could not copy. Select the text and copy it manually.'))}>Copy reply</Button></section>;
}
