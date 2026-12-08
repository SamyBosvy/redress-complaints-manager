// Ireland pack (0073/0074) on the full local schema with the demo firm (PGlite).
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
const caseOf=async(name:string)=>(await one<{id:string}>('SELECT id FROM public.complaints WHERE org_id=$1 AND complainant_name=$2',[org,name])).id;
const dueOf=async(id:string)=>(await one<{d:string|null}>('SELECT public.progress_update_due($1,$2)::text d',[org,id])).d;

describe('Ireland pack (0074)',()=>{
  it('demo: the Irish CPC rule requires updates every 20 working days; Niamh Keogh is on it',async()=>{
    expect((await one<{n:number}>("SELECT update_days n FROM public.rule_sets WHERE org_id=$1 AND legal_basis LIKE 'CPC 2025%'",[org])).n).toBe(20);
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.rule_sets WHERE org_id=$1 AND update_days IS NOT NULL",[org])).n).toBe(1);
    const agent=await uid('agent@demo.test');
    await tx(async()=>{
    await as(agent);
    const niamh=await caseOf('Niamh Keogh');
    const ack=await one<{d:string}>("SELECT public.add_business_days($1,'IE',public.firm_date($1,max(sent_at)),20)::text d FROM public.letters WHERE complaint_id=$2",[org,niamh]);
    expect(await dueOf(niamh)).toBe(ack.d);
    // Payment-services complaints have no update clock.
    expect(await dueOf(await caseOf('Siobhán Kelly'))).toBeNull();
    });
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.templates WHERE org_id=$1 AND kind='progress_update' AND language='en'",[org])).n).toBe(1);
  });
  it('a sent progress update restarts the clock; none after the final response',async()=>{
    const agent=await uid('agent@demo.test');
    await tx(async()=>{
      await as(agent);
      const niamh=await caseOf('Niamh Keogh');
      await db.query("INSERT INTO public.letters(org_id,complaint_id,kind,language,subject,body) VALUES($1,$2,'progress_update','en','Update','We are still working on it.')",[org,niamh]);
      expect(await dueOf(niamh)).toBe((await one<{d:string}>("SELECT public.add_business_days($1,'IE',public.firm_date($1,now()),20)::text d",[org])).d);
      const closed=(await one<{id:string}>("SELECT id FROM public.complaints WHERE org_id=$1 AND status='closed' LIMIT 1",[org])).id;
      await expect(db.query("INSERT INTO public.letters(org_id,complaint_id,kind,language,subject,body) VALUES($1,$2,'progress_update','en','Update','x')",[org,closed])).rejects.toThrow(/only be sent while the complaint is open/);
    });
  });
  it('re-runs safely',async()=>{
    for(const f of ['0073_progress_update_kind.sql','0074_ireland_pack.sql']){const sql=readFileSync(resolve(__dirname,'../../drizzle/migrations/'+f),'utf8');await db.exec(sql);await db.exec(sql);}
    const counts:Record<string,number>={};
    for(const [fn,text] of [['letters_guard()','A progress update can only be sent'],['demo_seed()','Niamh Keogh'],['seed_templates(uuid)','progress_update']] as const)
      counts[fn]=(await one<{n:number}>(`SELECT count(*)::int n FROM regexp_matches(pg_get_functiondef('public.${fn}'::regprocedure),$1,'g')`,[text])).n;
    expect(counts).toEqual({'letters_guard()':1,'demo_seed()':2,'seed_templates(uuid)':1});
  });
});
