import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronDown, Circle, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useMembership, type Organisation } from '@/lib/org';
import { detectSetup, setupProgress, setupRole, setupHidden, saveSetupHidden, setupCompletion, setupExpanded, saveSetupExpanded } from '@/lib/onboarding';
import { onboardingQuery } from '@/lib/onboarding-query';
import { firmDate } from '@/lib/reopening';
import { useIsConfirmedRealSession } from '@/lib/demo-session';

export function SetupProgress({force=false}:{force?:boolean}){
 const m=useMembership();
 // Shared demo accounts are visitors, not a firm setting up: no checklist (and no flash while the check loads).
 const real=useIsConfirmedRealSession(m?.user.id);
 if(!m?.org||!setupRole(m.role)||(!force&&!real))return null;
 return <ProgressContent key={`${m.user.id}:${m.org.id}:${force}`} user={m.user.id} org={m.org} readOnly={setupRole(m.role)==='read'} force={force}/>;
}
function ProgressContent({user,org,readOnly,force}:{user:string;org:Organisation;readOnly:boolean;force:boolean}){
 const qc=useQueryClient();
 const [hidden,setHidden]=useState(false);
 const [ready,setReady]=useState(false);
 const [completeHidden,setCompleteHidden]=useState(false);
 const [expanded,setExpanded]=useState(force);
 const year=Number(firmDate(new Date().toISOString(),org.time_zone).slice(0,4));
 const {data,isError,isPending}=useQuery({...onboardingQuery(org,qc,year),enabled:ready&&(force||!hidden)});
 const steps=data?detectSetup(data,year):[];
 const progress=setupProgress(steps);
 useEffect(()=>{try{setHidden(force?false:setupHidden(window.localStorage,user,org.id));setExpanded(force||setupExpanded(window.localStorage,user,org.id));if(force)saveSetupHidden(window.localStorage,user,org.id,false);}catch{setHidden(false);}setReady(true);},[user,org.id,force]);
 useEffect(()=>{
  if(!data||!progress.complete||!ready||force||hidden)return;
  let show=false;try{show=setupCompletion(window.localStorage,user,org.id);}catch{/* Keep visible when storage is unavailable. */}
  if(!show)return;
  toast.success("You're set up");
  try{if(saveSetupHidden(window.localStorage,user,org.id,true)){setHidden(true);setCompleteHidden(true);}}catch{/* Keep showing on storage failure. */}
 },[data,progress.complete,ready,force,hidden,user,org.id]);
 function hide(){try{if(saveSetupHidden(window.localStorage,user,org.id,true))setHidden(true);else toast.error('Could not save your preference. The checklist will stay visible.');}catch{toast.error('Could not save your preference. The checklist will stay visible.');}}
 function toggle(){const next=!expanded;setExpanded(next);try{saveSetupExpanded(window.localStorage,user,org.id,next);}catch{/* Session-only when storage is unavailable. */}}
 if(!ready||hidden||completeHidden)return null;
 const nextStep=steps.find(x=>x.id===progress.next);
 // Slim one-line bar by default; the full list opens on demand (and always in the Setup progress dialog).
 if(!expanded)return <section aria-labelledby="setup-title" className="mb-4 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-card px-4 py-2.5 text-sm">
  <h2 id="setup-title" className="font-semibold">Get started</h2>
  {isPending?<span role="status" className="text-muted-foreground">Checking…</span>:isError?<span role="status" className="text-destructive">Could not check setup progress.</span>:<>
   <span role="status" className="tabular text-muted-foreground">{progress.done} of {progress.total} done</span>
   <progress aria-label="Setup progress" value={progress.done} max={progress.total} className="h-1.5 w-24 accent-primary"/>
   {nextStep&&<span className="min-w-0 truncate">Next: <span className="font-medium">{nextStep.label}</span></span>}
   {nextStep&&!readOnly&&<Button asChild size="sm" className="h-8"><Link to={nextStep.to} {...(nextStep.id==='complaint'?{search:{test:true}}:{})}>{nextStep.id==='complaint'?'Log a test complaint':'Do it'}</Link></Button>}
  </>}
  <span className="ml-auto flex items-center gap-1">
   <Button variant="ghost" size="sm" className="h-8" aria-expanded={false} onClick={toggle}>All steps<ChevronDown aria-hidden="true" className="h-4 w-4"/></Button>
   <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Hide checklist (reopen from your user menu → Setup progress)" title="Hide checklist" onClick={hide}><X aria-hidden="true" className="h-4 w-4"/></Button>
  </span>
 </section>;
 return <section aria-labelledby="setup-title" className="mb-6 min-w-0 rounded-lg border bg-card p-4 sm:p-5">
  <div className="flex flex-wrap items-center justify-between gap-2"><h2 id="setup-title" className="text-lg font-semibold">Get started</h2><div className="flex items-center gap-1">{!force&&<Button variant="ghost" size="sm" aria-expanded onClick={toggle}>Collapse<ChevronDown aria-hidden="true" className="h-4 w-4 rotate-180"/></Button>}{!force&&<Button variant="ghost" size="sm" onClick={hide}>Hide checklist</Button>}</div></div>
  {isPending?<p role="status" className="mt-3 text-sm text-muted-foreground">Checking setup progress…</p>:isError?<p role="status" className="mt-3 text-sm text-destructive">Could not check setup progress. <Button variant="link" onClick={()=>void qc.invalidateQueries({queryKey:['setup-progress',org.id]})}>Retry</Button></p>:<>
   <p role="status" aria-live="polite" className="mt-2 text-sm tabular">{progress.done} of {progress.total} done{readOnly?' · Read-only progress':''}</p>
   <progress aria-label="Setup progress" value={progress.done} max={progress.total} className="mt-2 h-2 w-full accent-primary"/>
   <ol className="mt-4 divide-y">{steps.map(step=><li key={step.id} aria-current={progress.next===step.id?'step':undefined} className={`flex min-w-0 flex-col gap-3 py-3 sm:flex-row sm:items-center ${progress.next===step.id?'border-l-2 border-primary pl-3':''}`}>
    <div className="flex min-w-0 flex-1 items-start gap-2">{step.done?<Check aria-label="Done" className="mt-0.5 h-4 w-4 shrink-0 text-success"/>:<Circle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground"/>}<div className="min-w-0"><p className="break-words text-sm font-medium">{step.label}{step.optional?' (optional)':''}</p><p className="mt-1 text-xs text-muted-foreground">{step.why}</p>{step.unknown&&<p className="mt-1 text-xs text-warning">Not available with your current access, or could not be checked.</p>}{step.date&&<p className="mt-1 text-xs text-muted-foreground">Detected {firmDate(step.date,org.time_zone)}</p>}</div></div>
    {!readOnly&&<Button asChild variant={progress.next===step.id?'default':'outline'} size="sm" className="max-w-full whitespace-normal"><Link to={step.to} {...(step.id==='complaint'?{search:{test:true}}:{})}>{step.id==='complaint'?'Log a test complaint':step.id==='form'?'Share link / embed snippet':step.done?'Review':'Open'}</Link></Button>}
   </li>)}</ol>
   {!force&&<p className="mt-3 text-xs text-muted-foreground">Hidden checklists come back from your user menu → Setup progress.</p>}
   <p className="mt-3 text-xs text-muted-foreground">Template language follows the firm’s home country (English where no supported local language applies). QA review is optional unless a changed approval or sampling setting is recorded.</p>
  </>}
 </section>;
}