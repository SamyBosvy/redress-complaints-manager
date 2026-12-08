// Regulated vs unregulated complaints (0065) on the full local schema with the demo firm (PGlite).
// Never touches the hosted database.
// @vitest-environment node
import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import type {PGlite} from '@electric-sql/pglite';
import {fullSchema} from './full-schema';
import {COUNTRIES} from '@/lib/countries';
import {adrEligibility,COMPLAINANT_TYPES} from '@/lib/regulation';
let db:PGlite;
const accounts=[['manager@demo.test','complaints_manager'],['agent@demo.test','agent'],['qa@demo.test','qa_reviewer'],['readonly@demo.test','read_only']] as const;
const one=async<T>(sql:string,p:unknown[]=[])=>(await db.query<T>(sql,p)).rows[0] as T;
const uid=async(email:string)=>(await one<{id:string}>('SELECT id FROM auth.users WHERE email=$1',[email])).id;
const as=async(id:string)=>{await db.query("SELECT set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub:id,role:'authenticated'})]);};
let org='';
beforeAll(async()=>{
  db=await fullSchema();
  for(const [email,role] of accounts){
    await db.query('INSERT INTO public.signup_allowlist(email) VALUES($1)',[email]);
    await db.query('INSERT INTO auth.users(email,email_confirmed_at) VALUES($1,now())',[email]);
    await db.query('INSERT INTO public.demo_accounts(email,role) VALUES($1,$2)',[email,role]);
  }
  await db.query('SELECT public.demo_reset_if_stale()');
  org=(await one<{org_id:string}>('SELECT org_id FROM public.demo_state')).org_id;
},240000);
afterAll(async()=>{await db.close();});
// Each test runs in a rolled-back transaction so the seed stays untouched.
const tx=async(fn:()=>Promise<void>)=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK');}};
const caseOf=async(name:string)=>one<{id:string;status:string;country_code:string}>("SELECT id,status::text,country_code FROM public.complaints WHERE org_id=$1 AND complainant_name=$2",[org,name]);
const classify=(id:string,regulated:boolean,type:string,why:string|null,note:string|null,reason='Checked the product and the customer.')=>db.query('SELECT public.set_complaint_classification($1,$2,$3,$4,$5,$6,$7)',[org,id,regulated,type,why,note,reason]);

describe('regulated vs unregulated (0065)',()=>{
  it('SQL ombudsman eligibility matches the app for every country and complainant type',async()=>{
    for(const cc of Object.keys(COUNTRIES))for(const t of Object.keys(COMPLAINANT_TYPES)){
      expect([cc,t,(await one<{e:string}>('SELECT public.adr_eligibility($1,$2) e',[cc,t])).e]).toEqual([cc,t,adrEligibility(cc,t as keyof typeof COMPLAINANT_TYPES)]);
    }
  });
  it('defaults every complaint to regulated consumer, and the demo shows one unregulated case and one with no route',async()=>{
    const rows=(await db.query<{n:string;r:boolean;t:string;w:string|null}>("SELECT complainant_name n,regulated r,complainant_type t,unregulated_reason w FROM public.complaints WHERE org_id=$1 AND (NOT regulated OR complainant_type<>'consumer') ORDER BY 1",[org])).rows;
    // Carmen Ruiz (0087): a shop owner, so a micro-enterprise.
    expect(rows).toEqual([{n:'Carmen Ruiz',r:true,t:'micro_enterprise',w:null},{n:'Gráinne Nolan',r:false,t:'consumer',w:'outside_regulated_services'},{n:'Magdalena Wójcik',r:true,t:'micro_enterprise',w:null}]);
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.complaint_events WHERE org_id=$1 AND kind='classification_changed'",[org])).n).toBe(2);
    expect((await one<{r:boolean;t:string}>("SELECT regulated r,complainant_type t FROM public.complaint_queue WHERE org_id=$1 AND complainant_name='Gráinne Nolan'",[org]))).toEqual({r:false,t:'consumer'});
  });
  it('changes only through the action, with a reason, by the handler or a Team Lead',async()=>{
    const c=await caseOf('Élodie Bernard');
    const [agent,lead,qa,ro]=await Promise.all(['agent@demo.test','manager@demo.test','qa@demo.test','readonly@demo.test'].map(uid));
    await tx(async()=>{
      await db.exec('GRANT USAGE ON SCHEMA auth TO authenticated; GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO authenticated');
      await as(lead!);
      await db.exec('SAVEPOINT a');
      await expect(db.query("UPDATE public.complaints SET regulated=false,unregulated_reason='not_a_customer' WHERE id=$1",[c.id])).rejects.toThrow(/Change classification/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await expect(classify(c.id,false,'consumer','other',null)).rejects.toThrow(/classification_check/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await expect(classify(c.id,false,'consumer','not_a_customer',null,'short')).rejects.toThrow(/10 characters/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      for(const who of [qa,ro]){await as(who!);await expect(classify(c.id,false,'consumer','not_a_customer',null)).rejects.toThrow(/cannot change/);await db.exec('ROLLBACK TO SAVEPOINT a');}
      await as(agent!);
      await classify(c.id,false,'consumer','not_a_customer','Payer was a third party, not our customer.');
      expect(await one('SELECT regulated r,unregulated_reason w,unregulated_note n FROM public.complaints WHERE id=$1',[c.id])).toEqual({r:false,w:'not_a_customer',n:'Payer was a third party, not our customer.'});
      const e=await one<{d:{reason:string;changes:Record<string,{old:unknown;new:unknown}>}}>("SELECT detail d FROM public.complaint_events WHERE complaint_id=$1 AND kind='classification_changed'",[c.id]);
      expect(e.d.changes['regulated']).toEqual({old:true,new:false});
      // Back to regulated clears the reason and note.
      await classify(c.id,true,'consumer','not_a_customer','ignored');
      expect(await one('SELECT regulated r,unregulated_reason w,unregulated_note n FROM public.complaints WHERE id=$1',[c.id])).toEqual({r:true,w:null,n:null});
    });
  });
  it('refuses an ombudsman escalation when there is no route, and keeps the route once escalated',async()=>{
    const lead=await uid('manager@demo.test');
    const closed=await one<{id:string}>("SELECT c.id FROM public.complaints c WHERE c.org_id=$1 AND c.status='closed' AND c.country_code='FR' AND NOT EXISTS(SELECT 1 FROM public.adr_cases a WHERE a.complaint_id=c.id) ORDER BY reference LIMIT 1",[org]);
    await tx(async()=>{
      await as(lead);
      await classify(closed.id,true,'sole_trader',null,null,'Customer is a self-employed florist.');
      await db.exec('SAVEPOINT a');
      await expect(db.query("INSERT INTO public.adr_cases(org_id,complaint_id,adr_body_name,escalated_on) VALUES($1,$2,'x',public.firm_date($1,now()))",[org,closed.id])).rejects.toThrow(/no ombudsman route/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await classify(closed.id,true,'consumer',null,null,'Confirmed a personal account after all.');
      await db.query("INSERT INTO public.adr_cases(org_id,complaint_id,adr_body_name,escalated_on) VALUES($1,$2,'x',public.firm_date($1,now()))",[org,closed.id]);
      await expect(classify(closed.id,false,'consumer','outside_regulated_services',null,'Trying to close the route afterwards.')).rejects.toThrow(/must keep an ombudsman route/);
    });
  });
  it('closes without ADR rights when there is no route, and refuses a final letter that offers a referral',async()=>{
    const lead=await uid('manager@demo.test');
    const c=await one<{id:string;cc:string}>("SELECT id,country_code cc FROM public.complaints WHERE org_id=$1 AND status='final_response_sent' ORDER BY reference LIMIT 1",[org]);
    expect(c?.id).toBeTruthy();
    const close="UPDATE public.complaints SET status='closed',adr_rights_given=false,redress_none=(redress_amount IS NULL),goodwill_none=(goodwill_amount IS NULL),outcome=coalesce(outcome,'not_upheld'),root_cause_id=coalesce(root_cause_id,(SELECT id FROM public.root_causes WHERE org_id=$1 AND active LIMIT 1)) WHERE id=$2";
    await tx(async()=>{
      await as(lead);
      await db.exec('SAVEPOINT a');
      // Regulated consumer: ADR rights still required.
      await expect(db.query(close,[org,c.id])).rejects.toThrow(/Confirm ADR referral rights/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await classify(c.id,false,'consumer','outside_regulated_services',null,'Not a payment service after review.');
      // Its final letter (seeded) still offers the ombudsman referral, so closing is refused.
      await expect(db.query(close,[org,c.id])).rejects.toThrow(/must not offer a referral/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await classify(c.id,false,'consumer','outside_regulated_services',null,'Not a payment service after review.');
      const adr=(await one<{a:string}>('SELECT adr_name a FROM public.org_countries WHERE org_id=$1 AND country_code=$2',[org,c.cc])).a;
      await db.exec('ALTER TABLE public.letters DISABLE TRIGGER USER');
      await db.query("UPDATE public.letters SET body=replace(body,$2,'an ombudsman') WHERE complaint_id=$1",[c.id,adr]);
      await db.exec('ALTER TABLE public.letters ENABLE TRIGGER USER');
      await db.query(close,[org,c.id]);
      expect((await one<{s:string}>('SELECT status::text s FROM public.complaints WHERE id=$1',[c.id])).s).toBe('closed');
    });
  });
  it('re-runs safely',async()=>{
    const sql=readFileSync(resolve(__dirname,'../../drizzle/migrations/0065_regulated_complaints.sql'),'utf8');
    await db.exec(sql);await db.exec(sql);
    for(const [fn,text] of [['complaints_status_guard()','adr_route_open'],['adr_guard()','adr_route_open'],['demo_seed()','Regulated vs unregulated examples']] as const)
      expect((await one<{n:number}>(`SELECT count(*)::int n FROM regexp_matches(pg_get_functiondef('public.${fn}'::regprocedure),$1,'g')`,[text])).n).toBe(fn==='complaints_status_guard()'?3:1); // 3 = two from 0065, one in the fast lane (0070)
  });
});
