// Several deadline regimes per country (0072) on the full local schema with the demo firm (PGlite).
// Never touches the hosted database.
// @vitest-environment node
import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import type {PGlite} from '@electric-sql/pglite';
import {fullSchema} from './full-schema';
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
const tx=async(fn:()=>Promise<void>)=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK');}};
const due=async(cc:string,product:string,received:string)=>(await one<{d:Record<string,string>}>('SELECT public.complaint_deadlines($1,$2,$3,$4::timestamptz) d',[org,cc,product,received])).d;

describe('deadline regimes (0072)',()=>{
  it('counts final deadlines in weeks, months and calendar days',async()=>{
    expect((await one<{d:string}>("SELECT public.extended_due_date($1,'GB','2027-01-04',8,'calendar_weeks')::text d",[org])).d).toBe('2027-03-01');
    expect((await one<{d:string}>("SELECT public.extended_due_date($1,'PL','2027-01-04',30,'calendar_days')::text d",[org])).d).toBe('2027-02-03');
    expect((await one<{d:string}>("SELECT public.extended_due_date($1,'FR','2027-01-04',2,'calendar_months')::text d",[org])).d).toBe('2027-03-04');
  });
  it('demo: payment products keep PSD2 timing, product "other" gets the national rule',async()=>{
    const r='2027-01-04 10:00+00';
    expect(await due('GB','card',r)).toMatchObject({final_due:'2027-01-25',extended_due:'2027-02-22'});
    expect(await due('GB','other',r)).toMatchObject({final_due:'2027-03-01',extended_due:'2027-03-01'});
    expect(await due('IE','other',r)).toMatchObject({final_due:'2027-03-02'}); // St Brigid's Day 1 Feb skipped
    expect(await due('FR','other',r)).toMatchObject({final_due:'2027-03-04'});
    expect(await due('ES','other',r)).toMatchObject({final_due:'2027-02-04'});
    expect(await due('PL','other',r)).toMatchObject({final_due:'2027-02-03',extended_due:'2027-03-05'});
    expect(await due('NL','other',r)).toMatchObject({final_due:'2027-01-25'});
    const ruth=await one<{p:string;n:string;s:string}>("SELECT c.product::text p,r.name n,c.status::text s FROM public.complaints c JOIN public.rule_sets r ON r.id=c.rule_set_id WHERE c.org_id=$1 AND c.complainant_name='Ruth Ellison'",[org]);
    expect(ruth).toEqual({p:'other',n:'UK – other complaints (8 weeks)',s:'under_investigation'});
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.rule_sets WHERE org_id=$1 AND legal_basis IS NULL",[org])).n).toBe(0);
  });
  it('new complaints get the regime at insert; units are checked',async()=>{
    const agent=await uid('agent@demo.test');
    await tx(async()=>{
      await as(agent);
      const c=await one<{f:string;e:string;r:string}>(`INSERT INTO public.complaints(org_id,received_at,channel,country_code,language,complainant_name,complainant_email,product,category,summary)
        VALUES($1,'2027-01-04 10:00+00','email','FR','fr','Test','t@example.com','other','customer_service','Rewards points missing.') RETURNING final_due::text f, extended_due::text e, ack_due::text r`,[org]);
      expect(c).toEqual({f:'2027-03-04',e:'2027-03-04',r:'2027-01-18'});
      await db.exec('SAVEPOINT a');
      await expect(db.query("INSERT INTO public.rule_sets(org_id,name,ack_days,final_days,final_unit,extended_days,extended_unit) VALUES($1,'Bad',1,60,'calendar_weeks',60,'calendar_weeks')",[org])).rejects.toThrow(/rule_sets_extended_unit_check/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await expect(db.query("INSERT INTO public.rule_sets(org_id,name,ack_days,final_days,final_unit,extended_days,extended_unit) VALUES($1,'Bad',1,1,'fortnights',1,'business_days')",[org])).rejects.toThrow(/rule_sets_extended_unit_check/);
    });
  });
  it('re-runs safely',async()=>{
    const sql=readFileSync(resolve(__dirname,'../../drizzle/migrations/0072_deadline_regimes.sql'),'utf8');
    await db.exec(sql);await db.exec(sql);
    for(const [fn,text] of [['complaints_before_insert()','d, r\\.final_days, r\\.final_unit'],['complaint_deadlines(uuid,text,text,timestamp with time zone)','r\\.final_unit'],['reopen_deadlines(uuid,uuid,text)','r\\.final_unit'],['demo_seed()','Second deadline regime per country']] as const)
      expect((await one<{n:number}>(`SELECT count(*)::int n FROM regexp_matches(pg_get_functiondef('public.${fn}'::regprocedure),$1,'g')`,[text])).n).toBe(1);
  });
});
