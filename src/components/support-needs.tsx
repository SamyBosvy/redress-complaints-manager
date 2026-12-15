import { DateInput } from '@/components/date-input';
import { formatDateTime } from '@/lib/dates';
import { useState } from 'react';
import { useQuery, useQueryClient, queryOptions } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { ADJUSTMENTS, DRIVERS, SUPPORT_TEXT, supportAccess, vulnerabilitySchema, reviewDue } from '@/lib/vulnerability';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { TableSkeleton } from '@/components/table-skeleton';
import { toast } from 'sonner';
import type { Database } from '@/integrations/supabase/types';
type Row=Database['public']['Tables']['complaint_vulnerability']['Row'];
export function SupportNeeds({org,id,role,user,assigned,locked,zone,onSaved}:{org:string;id:string;role:string|null;user:string;assigned:string|null|undefined;locked:boolean;zone:string;onSaved:()=>Promise<unknown>}){
 const access=supportAccess(role,user,assigned);
 const q=useQuery(queryOptions({queryKey:['support-needs',org,id],enabled:access.read,queryFn:async()=>{const {data,error}=await supabase.from('complaint_vulnerability').select('*').eq('org_id',org).eq('complaint_id',id).maybeSingle();if(error)throw error;return data;}}));
 const [open,setOpen]=useState(false);
 if(!access.read)return null;
 const row=q.data??null;
 const drivers=(row?.drivers??[]).map(k=>DRIVERS[k as keyof typeof DRIVERS]??k);
 const adjustments=(row?.adjustments??[]).map(k=>ADJUSTMENTS[k as keyof typeof ADJUSTMENTS]??k);
 const recorded=drivers.length>0||adjustments.length>0||Boolean(row?.adjustments_note);
 const writable=access.write&&!locked;
 const toggleLabel=open?'Hide':writable?(recorded?'Edit':'Add support needs'):recorded?'Show details':null;
 // Collapsed by default: one line saying what is recorded, so the case page isn't dominated by empty checkboxes.
 return <section aria-labelledby={`support-${id}`} className="rounded-lg border bg-card p-5">
  <div className="flex flex-wrap items-start justify-between gap-3">
   <div className="min-w-0"><h2 id={`support-${id}`} className="text-sm font-semibold">Support needs</h2>
    {q.isPending?null:q.isError?<p role="alert" className="mt-1 text-sm text-destructive">Support needs could not be loaded.</p>:<p className="mt-1 text-sm text-muted-foreground">{recorded?[drivers.length?`Drivers: ${drivers.join(', ')}`:null,adjustments.length?`Adjustments: ${adjustments.join(', ')}`:null].filter(Boolean).join(' · ')||'Support note recorded':'No support needs recorded.'}{row?.review_by&&reviewDue(row.review_by,zone)?<span className="ml-2 rounded bg-warning/10 px-2 py-0.5 text-xs text-warning">Review due</span>:null}</p>}
   </div>
   {!q.isPending&&!q.isError&&toggleLabel&&<Button type="button" variant="outline" size="sm" aria-expanded={open} aria-controls={`support-body-${id}`} onClick={()=>setOpen(o=>!o)}>{toggleLabel}</Button>}
  </div>
  {q.isPending?<div className="mt-3"><TableSkeleton columns={2}/></div>:null}
  {open&&!q.isPending&&!q.isError&&<div id={`support-body-${id}`} className="mt-4 border-t pt-4"><SupportEditor key={`${id}:${row?.assessed_at??'new'}`} row={row} org={org} id={id} writable={writable} zone={zone} onSaved={async()=>{await q.refetch();await onSaved();setOpen(false);}}/></div>}
 </section>;
}
function SupportEditor({row,org,id,writable,zone,onSaved}:{row:Row|null;org:string;id:string;writable:boolean;zone:string;onSaved:()=>Promise<unknown>}){
 const qc=useQueryClient();const [busy,setBusy]=useState(false);
 const [v,setV]=useState({drivers:row?.drivers??[],adjustments:row?.adjustments??[],adjustments_note:row?.adjustments_note??'',customer_consented:row?.customer_consented??false,review_by:row?.review_by??''});
 const toggle=(field:'drivers'|'adjustments',key:string,checked:boolean)=>setV(p=>({...p,[field]:checked?[...p[field],key]:p[field].filter(x=>x!==key)}));
 async function save(){const p=vulnerabilitySchema.safeParse({...v,review_by:v.review_by||null,source:'agent'});if(!p.success){toast.error('Check support needs and the 500-character note limit.');return;}setBusy(true);const {error}=await supabase.from('complaint_vulnerability').upsert({...p.data,org_id:org,complaint_id:id},{onConflict:'complaint_id'});setBusy(false);if(error){toast.error('Support needs could not be saved. The case may be locked.');return;}await onSaved();await qc.invalidateQueries({queryKey:['my-day',org]});await qc.invalidateQueries({queryKey:['regulatory-report',org]});toast.success('Support needs saved.');}
 return <div className="space-y-4">{reviewDue(v.review_by,zone)&&<span className="rounded bg-warning/10 px-2 py-1 text-xs text-warning">Review due</span>}<fieldset disabled={!writable||busy}><legend className="mb-2 text-sm font-medium">Drivers</legend><div className="flex flex-wrap gap-3">{Object.entries(DRIVERS).map(([key,label])=><label key={key} className="flex items-center gap-2 rounded border px-3 py-2 text-sm"><Checkbox checked={v.drivers.includes(key)} onCheckedChange={x=>toggle('drivers',key,x===true)}/>{label}</label>)}</div></fieldset><fieldset disabled={!writable||busy}><legend className="mb-2 text-sm font-medium">Adjustments</legend><div className="grid gap-3 sm:grid-cols-2">{Object.entries(ADJUSTMENTS).map(([key,label])=><label key={key} className="flex items-center gap-2 text-sm"><Checkbox checked={v.adjustments.includes(key)} onCheckedChange={x=>toggle('adjustments',key,x===true)}/>{label}</label>)}</div></fieldset><label className="block space-y-2 text-sm"><span>Support note</span><Textarea disabled={!writable||busy} maxLength={500} value={v.adjustments_note} onChange={e=>setV(p=>({...p,adjustments_note:e.target.value}))} aria-describedby="needs-hint"/></label><p id="needs-hint" className="text-xs text-muted-foreground">{SUPPORT_TEXT.supportHint}</p><label className="flex items-start gap-3 text-sm"><Checkbox disabled={!writable||busy} checked={v.customer_consented} onCheckedChange={x=>setV(p=>({...p,customer_consented:x===true}))}/>Customer agreed we record their support needs</label><label className="block space-y-2 text-sm"><span>Review by (optional)</span><DateInput disabled={!writable||busy} value={v.review_by} onChange={e=>setV(p=>({...p,review_by:e.target.value}))}/></label>{row&&<p className="text-xs text-muted-foreground">Source: {row.source} · Assessed {formatDateTime(row.assessed_at,zone)}</p>}{writable&&<Button disabled={busy} onClick={()=>void save()}>Save support needs</Button>}</div>;
}
