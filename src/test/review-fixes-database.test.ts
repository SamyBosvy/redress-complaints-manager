// Fixes from the 24 Dec 2026 code review (0101) on the full local schema with the demo firm (PGlite).
// Never touches the hosted database.
// @vitest-environment node
import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import type {PGlite} from '@electric-sql/pglite';
import {fullSchema} from './full-schema';
let db:PGlite;
const accounts=[['manager@demo.test','complaints_manager'],['agent@demo.test','agent'],['qa@demo.test','qa_reviewer'],['readonly@demo.test','read_only']] as const;
const rows=async<T>(sql:string,p:unknown[]=[])=>(await db.query<T>(sql,p)).rows;
const one=async<T>(sql:string,p:unknown[]=[])=>(await rows<T>(sql,p))[0] as T;
let org='';
const ids:Record<string,string>={};
const as=async(who:string|null)=>{
  await db.exec('RESET ROLE');
  await db.query("SELECT set_config('request.jwt.claims',$1,true)",[who?JSON.stringify({sub:ids[`${who}@demo.test`],role:'authenticated'}):'']);
  if(who)await db.exec('SET ROLE authenticated');
};
const tx=async(fn:()=>Promise<void>)=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK');await db.exec('RESET ROLE');}};
const refused=async(sql:string,p:unknown[],message:RegExp)=>{await db.exec('SAVEPOINT s');await expect(db.query(sql,p)).rejects.toThrow(message);await db.exec('ROLLBACK TO SAVEPOINT s');};
const add=(received:string,country='IE',extra:Record<string,string>={})=>{
  const row:Record<string,string>={org_id:org,channel:'email',country_code:country,language:'en',complainant_name:'Test Person',product:'card',category:'fees_and_charges',summary:'Test',received_at:received,assigned_to:ids['agent@demo.test']!,...extra};
  const keys=Object.keys(row);
  return one<{id:string;reference:string;final_due:string}>(`INSERT INTO public.complaints(${keys.join(',')}) VALUES(${keys.map((_,i)=>`$${i+1}`).join(',')}) RETURNING id,reference,final_due::text`,Object.values(row));
};
beforeAll(async()=>{
  db=await fullSchema();
  await db.exec('GRANT USAGE ON SCHEMA auth TO authenticated');
  for(const [email,role] of accounts){
    await db.query('INSERT INTO public.signup_allowlist(email) VALUES($1)',[email]);
    await db.query('INSERT INTO auth.users(email,email_confirmed_at) VALUES($1,now())',[email]);
    await db.query('INSERT INTO public.demo_accounts(email,role) VALUES($1,$2)',[email,role]);
  }
  await db.query('SELECT public.demo_reset_if_stale()');
  org=(await one<{org_id:string}>('SELECT org_id FROM public.demo_state')).org_id;
  for(const r of await rows<{id:string;email:string}>('SELECT id,email FROM auth.users'))ids[r.email]=r.id;
},240000);
afterAll(async()=>{await db.close();});

describe('Review fixes (0101)',()=>{
  it('can run twice',async()=>{await tx(async()=>{const sql=readFileSync(resolve(__dirname,'../../drizzle/migrations/0101_review_fixes.sql'),'utf8');await db.exec(sql);await db.exec(sql);});});
  it('correcting a received date into another year does not block new complaints',async()=>{await tx(async()=>{
    await as('manager');
    const a=await add('2026-02-01T10:00:00Z');
    await db.query("SELECT public.edit_complaint_details($1,$2,$3,'Corrected the received date')",[org,a.id,JSON.stringify({received_at:'2025-12-30T10:00:00Z'})]);
    const b=await add('2026-02-02T10:00:00Z'),c=await add('2025-06-01T10:00:00Z');
    expect(Number(b.reference.slice(-6))).toBe(Number(a.reference.slice(-6))+1);
    expect(c.reference).toBe('RDR-2025-000001');
  });});
  it('a complaint logged as closed needs its closing date',async()=>{await tx(async()=>{
    await as('manager');
    await db.exec('SAVEPOINT a');
    await expect(add('2026-06-01','IE',{status:'closed'})).rejects.toThrow(/needs its closing date/);
    await db.exec('ROLLBACK TO SAVEPOINT a');
    await expect(add('2026-06-01','IE',{status:'closed',closed_at:'2026-05-01'})).rejects.toThrow(/between receipt and today/);
    await db.exec('ROLLBACK TO SAVEPOINT a');
    const c=await add('2026-06-01','IE',{status:'closed',closed_at:'2026-06-20'});
    expect(await one('SELECT closed_at::date::text d FROM public.complaints WHERE id=$1',[c.id])).toEqual({d:'2026-06-20'});
    const open=await add('2026-06-01','IE',{closed_at:'2026-06-20'});
    expect(await one('SELECT closed_at d FROM public.complaints WHERE id=$1',[open.id])).toEqual({d:null});
  });});
  it('sends deadline notices on the deadline in force and only while a clock runs',async()=>{await tx(async()=>{
    await db.exec('DELETE FROM public.notifications');
    await db.query('SELECT public.notification_deadline_job()');
    const wrong=await rows(`SELECT c.reference,c.status,n.kind FROM public.notifications n JOIN public.complaints c ON c.id=n.complaint_id JOIN public.complaint_queue q ON q.id=c.id
      WHERE n.kind IN ('deadline_overdue','deadline_at_risk') AND c.org_id=$1 AND (c.status IN ('closed','final_response_sent','escalated_to_adr')
        OR (n.kind='deadline_overdue' AND q.current_due>=public.firm_date(c.org_id,now()) AND NOT (c.status='received' AND c.ack_due<public.firm_date(c.org_id,now()))))`,[org]);
    expect(wrong).toEqual([]);
    const missed=await rows(`SELECT c.reference FROM public.complaint_queue c WHERE c.org_id=$1 AND c.status IN ('received','acknowledged','under_investigation','holding_response_sent','pending_qa','reopened') AND c.current_due<public.firm_date(c.org_id,now())
      AND NOT EXISTS(SELECT 1 FROM public.complaint_clock_pauses p WHERE p.complaint_id=c.id AND p.ended_at IS NULL)
      AND NOT EXISTS(SELECT 1 FROM public.notifications n WHERE n.complaint_id=c.id AND n.kind='deadline_overdue')`,[org]);
    expect(missed).toEqual([]);
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.notifications WHERE kind='deadline_overdue'")).n).toBeGreaterThan(0);
  });});
  it('a paused clock is overdue only once the credited days are used up',async()=>{await tx(async()=>{
    const p=await one<{c:string}>("SELECT complaint_id c FROM public.complaint_clock_pauses WHERE org_id=$1 AND ended_at IS NULL",[org]);
    await db.query("UPDATE public.complaint_clock_pauses SET started_at=now()-interval '5 days' WHERE complaint_id=$1",[p.c]);
    const kinds=async(daysAgo:number)=>{await db.exec('DELETE FROM public.notifications');await db.query("UPDATE public.complaints SET final_due=current_date-$2::int,ack_due=current_date+5 WHERE id=$1",[p.c,daysAgo]);await db.query('SELECT public.notification_deadline_job()');return (await rows<{kind:string}>("SELECT DISTINCT kind FROM public.notifications WHERE complaint_id=$1",[p.c])).map(r=>r.kind);};
    expect(await kinds(1)).toEqual([]);
    expect(await kinds(20)).toEqual(['deadline_overdue']);
  });});
  it('editing a Spanish case keeps the paused days; moving it to another country drops them',async()=>{await tx(async()=>{
    await as('manager');
    const c=await add(new Date(Date.now()-5*86400000).toISOString(),'ES');
    await db.query("SELECT public.pause_complaint_clock($1,$2,'Asked for the bank statement.')",[org,c.id]);
    await as(null);await db.query("UPDATE public.complaint_clock_pauses SET started_at=now()-interval '4 days' WHERE complaint_id=$1",[c.id]);await as('manager');
    await db.query('SELECT public.resume_complaint_clock($1,$2)',[org,c.id]);
    const dates=()=>one<{f:string;e:string}>('SELECT final_due::text f,extended_due::text e FROM public.complaints WHERE id=$1',[c.id]);
    const moved=await dates();
    expect(moved.f>c.final_due).toBe(true);
    const edit=(patch:object)=>db.query("SELECT public.edit_complaint_details($1,$2,$3,'Corrected after a check')",[org,c.id,JSON.stringify(patch)]);
    await edit({product:'direct_debit'});
    expect(await dates()).toEqual(moved);
    await edit({country_code:'IE'});
    await as(null);
    const plain=await one<{d:{final_due:string;extended_due:string}}>("SELECT public.complaint_deadlines_from(org_id,country_code,product::text,received_at,NULL) d FROM public.complaints WHERE id=$1",[c.id]);
    expect(await dates()).toEqual({f:plain.d.final_due,e:plain.d.extended_due});
  });});
  it('refuses direct changes to deadlines, closing dates and a closed outcome, for every role',async()=>{await tx(async()=>{
    for(const who of ['agent','qa','manager']){
      await as(who);
      const open=await one<{id:string}>("SELECT id FROM public.complaints WHERE org_id=$1 AND status='under_investigation' AND (assigned_to=$2 OR $3) LIMIT 1",[org,ids['agent@demo.test'],false]);
      for(const set of ["final_due='2030-01-01'","extended_due='2030-01-01'","ack_due='2030-01-01'","closed_at=now()","rule_set_id=NULL"])await refused(`UPDATE public.complaints SET ${set} WHERE id=$1`,[open.id],/set by Redress/);
      await refused("UPDATE public.complaints SET holding_sent_at=now(),holding_reason='x' WHERE id=$1",[open.id],/sending the holding letter/);
      await db.query("UPDATE public.complaints SET priority='high',outcome='upheld' WHERE id=$1",[open.id]);
      const closed=await one<{id:string}>("SELECT id FROM public.complaints WHERE org_id=$1 AND status='closed' AND assigned_to=$2 LIMIT 1",[org,ids['agent@demo.test']]);
      await refused("UPDATE public.complaints SET redress_amount=1,redress_currency='EUR',redress_none=false WHERE id=$1",[closed.id],/closed: reopen it/);
      await refused("UPDATE public.complaints SET closed_at='2026-01-01' WHERE id=$1",[closed.id],/set by Redress/);
    }
  });});
  it('still lets the app send a holding letter, close and reopen',async()=>{await tx(async()=>{
    await as('agent');
    const c=await one<{id:string;status:string}>("SELECT id FROM public.complaints WHERE org_id=$1 AND status='under_investigation' AND assigned_to=$2 AND holding_sent_at IS NULL AND country_code='IE' AND product<>'other' LIMIT 1",[org,ids['agent@demo.test']]);
    await db.query("SELECT public.send_letter($1,$2,'holding',NULL,'en','Update','We need more time.','Waiting for the merchant')",[org,c.id]);
    expect(await one("SELECT status::text s,holding_sent_at IS NOT NULL h,holding_reason r FROM public.complaints WHERE id=$1",[c.id])).toEqual({s:'holding_response_sent',h:true,r:'Waiting for the merchant'});
    await as('manager');
    const rc=await one<{id:string}>('SELECT id FROM public.root_causes WHERE org_id=$1 AND active LIMIT 1',[org]);
    await db.query("UPDATE public.complaints SET status='closed',outcome='withdrawn',withdrawal_reason='Customer withdrew it',root_cause_id=$2,adr_rights_given=true,redress_none=true,goodwill_none=true,redress_amount=NULL,redress_currency=NULL,goodwill_amount=NULL,goodwill_currency=NULL WHERE id=$1",[c.id,rc.id]);
    expect(await one("SELECT closed_at IS NOT NULL c FROM public.complaints WHERE id=$1",[c.id])).toEqual({c:true});
    await db.query("SELECT public.reopen_complaint($1,$2,'new_evidence','The customer sent new evidence')",[org,c.id]);
    expect(await one("SELECT status::text s,closed_at FROM public.complaints WHERE id=$1",[c.id])).toEqual({s:'reopened',closed_at:null});
  });});
  it('Compliance sees no audit entry of a restricted case until it is named on it',async()=>{await tx(async()=>{
    const c=await one<{id:string}>('SELECT id FROM public.complaints WHERE org_id=$1 AND restricted LIMIT 1',[org]);
    const seen=async()=>(await one<{n:number}>("SELECT count(*)::int n FROM public.audit_log WHERE (table_name='complaints' AND row_id=$1) OR after->>'complaint_id'=$1 OR before->>'complaint_id'=$1",[c.id])).n;
    await as('manager');const all=await seen();expect(all).toBeGreaterThan(0);
    await as('readonly');expect(await seen()).toBe(0);
    expect((await one<{n:number}>('SELECT count(*)::int n FROM public.audit_log')).n).toBeGreaterThan(0);
    await as('manager');await db.query("SELECT public.grant_case_access($1,$2,$3,'Compliance review of the case')",[org,c.id,ids['readonly@demo.test']]);
    await as('readonly');expect(await seen()).toBeGreaterThanOrEqual(all);
  });});
  it('erasure leaves none of the customer\'s details or free text, nor copies them into the audit log',async()=>{await tx(async()=>{
    const c=(await add('2026-06-01','GB',{complainant_name:'ZZSECRET Name',summary:'ZZSECRET summary',customer_ref:'ZZSECRET-1'})).id;
    const put=(table:string,row:Record<string,unknown>)=>{const r:Record<string,unknown>={org_id:org,complaint_id:c,...row};const k=Object.keys(r);return db.query(`INSERT INTO public.${table}(${k.join(',')}) VALUES(${k.map((_,i)=>`$${i+1}`).join(',')})`,Object.values(r));};
    await db.exec('ALTER TABLE public.payment_disputes DISABLE TRIGGER payment_dispute_guard');
    await put('payment_disputes',{kind:'unauthorised',notified_on:'2026-06-01',withheld:true,withheld_grounds:'ZZSECRET grounds for suspicion',reported_to:'Police',reported_on:'2026-06-02',note:'ZZSECRET note'});
    await db.exec('ALTER TABLE public.payment_disputes ENABLE TRIGGER payment_dispute_guard');
    await db.exec("ALTER TABLE public.app_scam_claims DISABLE TRIGGER USER");
    await put('app_scam_claims',{claimed_on:'2026-06-01',last_payment_on:'2026-05-30',amount_lost:100,due_on:'2026-06-08',final_due:'2026-07-20',clock_stopped:true,stop_reason:'ZZSECRET stop reason'});
    await db.exec("ALTER TABLE public.app_scam_claims ENABLE TRIGGER USER");
    await put('complaint_reopenings',{reopened_by:ids['manager@demo.test'],reason_category:'other',reason:'ZZSECRET reopening',deadline_mode:'restart',previous_status:'closed'});
    await put('reopen_requests',{requested_by:ids['agent@demo.test'],category:'other',reason:'ZZSECRET request',status:'rejected',decision_note:'ZZSECRET decision'});
    await put('complaint_clock_pauses',{reason:'ZZSECRET pause',started_at:'2026-06-02',ended_at:'2026-06-03',credited_days:1,credited_business_days:1});
    await put('case_access',{user_id:ids['qa@demo.test'],reason:'ZZSECRET access'});
    const programme=await one<{id:string}>("SELECT id FROM public.remediation_programmes WHERE org_id=$1 LIMIT 1",[org]);
    await put('remediation_customers',{programme_id:programme.id,customer_name:'ZZSECRET Name',customer_ref:'ZZSECRET-1',currency:'GBP',amount_owed:5,note:'ZZSECRET remediation'});
    const event=(kind:string,detail:object)=>put('complaint_events',{kind,detail:JSON.stringify(detail)});
    await event('details_edited',{reason:'ZZSECRET',changes:{complainant_name:{old:'ZZSECRET a',new:'b'},product:{old:'card',new:'other'}}});
    await event('reopened',{text:'Reopened: other — ZZSECRET',reason:'ZZSECRET',deadline_mode:'restart'});
    await event('reopen_requested',{text:'Reopening requested: ZZSECRET'});
    await event('quick_resolution_recorded',{note:'ZZSECRET',country:'GB'});
    await event('classification_changed',{reason:'ZZSECRET',changes:{unregulated_note:{old:null,new:'ZZSECRET'},regulated:{old:true,new:false}}});
    await event('outcome',{before:{outcome:null},after:{outcome:'withdrawn',withdrawal_reason:'ZZSECRET'}});
    await event('app_claim',{text:'APP scam claim recorded'});
    await db.exec('ALTER TABLE public.complaints DISABLE TRIGGER USER');
    await db.query("UPDATE public.complaints SET status='closed',closed_at='2026-07-01',withdrawal_reason='ZZSECRET',quick_resolution=true,quick_accepted_at='2026-06-02',quick_acceptance_note='ZZSECRET accepted',regulated=false,unregulated_reason='other',unregulated_note='ZZSECRET',restricted=true,restricted_reason='ZZSECRET restriction' WHERE id=$1",[c]);
    await db.exec('ALTER TABLE public.complaints ENABLE TRIGGER USER');
    const last=(await one<{m:string}>('SELECT max(id)::text m FROM public.audit_log')).m;
    // Outside an erasure these records stay locked.
    await refused("UPDATE public.complaint_reopenings SET reason='changed reason' WHERE complaint_id=$1",[c],/append-only/);
    await refused("UPDATE public.payment_disputes SET note=NULL WHERE complaint_id=$1",[c],/read-only/);
    await db.query('SELECT public.privacy_claim_case($1,$2,false)',[org,c]);
    await db.query("SELECT public.privacy_anonymise_case($1,$2,'Erasure request under Article 17',$3)",[org,c,ids['manager@demo.test']]);
    const tables=(await rows<{t:string}>("SELECT DISTINCT c.table_name t FROM information_schema.columns c JOIN information_schema.tables t ON t.table_name=c.table_name AND t.table_schema=c.table_schema AND t.table_type='BASE TABLE' WHERE c.table_schema='public' AND c.column_name='complaint_id'")).map(r=>r.t);
    expect(tables.length).toBeGreaterThan(10);
    const left:string[]=[];
    for(const t of tables)if((await one<{n:number}>(`SELECT count(*)::int n FROM public.${t} x WHERE x.complaint_id=$1 AND to_jsonb(x)::text LIKE '%ZZSECRET%'`,[c])).n)left.push(t);
    if((await one<{n:number}>("SELECT count(*)::int n FROM public.complaints x WHERE id=$1 AND to_jsonb(x)::text LIKE '%ZZSECRET%'",[c])).n)left.push('complaints');
    expect(left).toEqual([]);
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.audit_log WHERE id>$1::bigint AND (before::text LIKE '%ZZSECRET%' OR after::text LIKE '%ZZSECRET%')",[last])).n).toBe(0);
    expect(await one("SELECT detail->'changes' d FROM public.complaint_events WHERE complaint_id=$1 AND kind='details_edited'",[c])).toEqual({d:{product:{old:'card',new:'other'}}});
    expect(await one("SELECT detail->>'text' t FROM public.complaint_events WHERE complaint_id=$1 AND kind='app_claim'",[c])).toEqual({t:'APP scam claim recorded'});
    await refused("UPDATE public.complaint_reopenings SET reason='changed reason' WHERE complaint_id=$1",[c],/append-only/);
  });});
});
