// Spain pack (0075) on the full local schema with the demo firm (PGlite).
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
const caseIn=async(cc:string,status:string)=>(await one<{id:string;final_due:string;extended_due:string}>("SELECT id,final_due::text,extended_due::text FROM public.complaints WHERE org_id=$1 AND country_code=$2 AND status=$3::complaint_status ORDER BY received_at LIMIT 1",[org,cc,status]));

describe('Spain pack (0075)',()=>{
  it('demo: one Spanish complaint has its clock paused',async()=>{
    const p=await one<{n:number;cc:string}>("SELECT count(*)::int n, min(c.country_code) cc FROM public.complaint_clock_pauses p JOIN public.complaints c ON c.id=p.complaint_id WHERE p.org_id=$1 AND p.ended_at IS NULL",[org]);
    expect(p).toEqual({n:1,cc:'ES'});
  });
  it('pausing and resuming moves the deadlines by the paused days (max 10); only Spain; one open pause',async()=>{
    const lead=await uid('manager@demo.test');
    await tx(async()=>{
      await as(lead);
      const es=(await one<{id:string;f:string;e:string;u:string;eu:string}>(`SELECT c.id,c.final_due::text f,c.extended_due::text e,r.final_unit u,r.extended_unit eu FROM public.complaints c JOIN public.rule_sets r ON r.id=c.rule_set_id
        WHERE c.org_id=$1 AND c.country_code='ES' AND c.status IN ('acknowledged','under_investigation') AND NOT EXISTS(SELECT 1 FROM public.complaint_clock_pauses p WHERE p.complaint_id=c.id) ORDER BY c.received_at LIMIT 1`,[org]));
      await db.query("SELECT public.pause_complaint_clock($1,$2,'Asked for the bank statement showing the charge.')",[org,es.id]);
      await db.exec('SAVEPOINT a');
      await expect(db.query("SELECT public.pause_complaint_clock($1,$2,'Asked for another document please.')",[org,es.id])).rejects.toThrow(/already paused/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      // Pretend the pause started 14 days ago: only 10 days count.
      await db.query("UPDATE public.complaint_clock_pauses SET started_at=now()-interval '14 days' WHERE complaint_id=$1 AND ended_at IS NULL",[es.id]);
      await db.query('SELECT public.resume_complaint_clock($1,$2)',[org,es.id]);
      const p=await one<{d:number}>("SELECT credited_days d FROM public.complaint_clock_pauses WHERE complaint_id=$1",[es.id]);
      expect(p.d).toBe(10);
      const after=await one<{f:string;e:string;f2:string;e2:string}>(`SELECT final_due::text f, extended_due::text e,
        public.pause_shift($1,'ES',$3::date,$5,10,(SELECT credited_business_days FROM public.complaint_clock_pauses WHERE complaint_id=$2))::text f2,
        public.pause_shift($1,'ES',$4::date,$6,10,(SELECT credited_business_days FROM public.complaint_clock_pauses WHERE complaint_id=$2))::text e2
        FROM public.complaints WHERE id=$2`,[org,es.id,es.f,es.e,es.u,es.eu]);
      expect([after.f,after.e]).toEqual([after.f2,after.e2]);
      expect(after.f>es.f).toBe(true);
      expect((await one<{n:number}>("SELECT count(*)::int n FROM public.complaint_events WHERE complaint_id=$1 AND kind IN ('clock_paused','clock_resumed')",[es.id])).n).toBe(2);
      await db.exec('SAVEPOINT b');
      await expect(db.query('SELECT public.resume_complaint_clock($1,$2)',[org,es.id])).rejects.toThrow(/not paused/);
      await db.exec('ROLLBACK TO SAVEPOINT b');
      const ie=await caseIn('IE','under_investigation');
      await expect(db.query("SELECT public.pause_complaint_clock($1,$2,'Asked for the bank statement.')",[org,ie.id])).rejects.toThrow(/Spanish complaints only/);
    });
  });
  it('recalculating keeps the paused days',async()=>{
    await tx(async()=>{
      await as(await uid('manager@demo.test'));
      const es=(await one<{id:string}>("SELECT c.id FROM public.complaints c WHERE c.org_id=$1 AND c.country_code='ES' AND c.status IN ('acknowledged','under_investigation') AND NOT EXISTS(SELECT 1 FROM public.complaint_clock_pauses p WHERE p.complaint_id=c.id) ORDER BY c.received_at LIMIT 1",[org]));
      const base=await one<{f:string}>('SELECT final_due::text f FROM public.complaints WHERE id=$1',[es.id]);
      await db.query("SELECT public.pause_complaint_clock($1,$2,'Asked for the bank statement showing the charge.')",[org,es.id]);
      await db.query("UPDATE public.complaint_clock_pauses SET started_at=now()-interval '3 days' WHERE complaint_id=$1",[es.id]);
      await db.query('SELECT public.resume_complaint_clock($1,$2)',[org,es.id]);
      const moved=await one<{f:string}>('SELECT final_due::text f FROM public.complaints WHERE id=$1',[es.id]);
      // An Org Admin recalculation must keep the 3 days.
      await db.query("UPDATE public.org_members SET role='org_admin' WHERE org_id=$1 AND user_id=$2",[org,await uid('manager@demo.test')]);
      await db.query("SELECT public.recalculate_complaint($1,$2,'Checking the deadline after the pause.')",[org,es.id]);
      expect((await one<{f:string}>('SELECT final_due::text f FROM public.complaints WHERE id=$1',[es.id])).f).toBe(moved.f);
      expect(moved.f>base.f).toBe(true);
    });
  });
  it('re-runs safely',async()=>{
    const sql=readFileSync(resolve(__dirname,'../../drizzle/migrations/0075_spain_pack.sql'),'utf8');
    await db.exec(sql);await db.exec(sql);
    const counts:Record<string,number>={};
    for(const [fn,text] of [['recalculate_complaint(uuid,uuid,text)','complaint_clock_pauses'],['demo_seed()','Spain: clock paused']] as const)
      counts[fn]=(await one<{n:number}>(`SELECT count(*)::int n FROM regexp_matches(pg_get_functiondef('public.${fn}'::regprocedure),$1,'g')`,[text])).n;
    expect(counts).toEqual({'recalculate_complaint(uuid,uuid,text)':4,'demo_seed()':1});
  });
});
