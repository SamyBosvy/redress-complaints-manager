// AI case summary and themes (0085) on the full local schema with the demo firm (PGlite).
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
const tx=async(fn:()=>Promise<void>)=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK');await db.exec('RESET ROLE');}};

describe('AI case summary and themes (0085)',()=>{
  it('a completed case summary adds a timeline event; themes need no complaint; summaries do',async()=>{
    await tx(async()=>{
      const id=(await one<{id:string}>("SELECT id FROM public.complaints WHERE org_id=$1 AND complainant_name='Oliver Bennett'",[org])).id;
      const ro=await uid('readonly@demo.test');
      await db.query(`INSERT INTO public.ai_activity(org_id,user_id,feature,complaint_id,model,status,result) VALUES($1,$2,'case_summary',$3,'m','ok','{"done":2,"outstanding":3,"watch":1}')`,[org,ro,id]);
      expect((await db.query("SELECT actor,detail FROM public.complaint_events WHERE complaint_id=$1 AND kind='ai_case_summary'",[id])).rows).toEqual([{actor:ro,detail:{outstanding:3}}]);
      await db.query(`INSERT INTO public.ai_activity(org_id,user_id,feature,model,status,result) VALUES($1,$2,'themes','m','ok','{"themes":2,"complaints":40}')`,[org,ro]);
      await db.exec('SAVEPOINT a');
      await expect(db.query("INSERT INTO public.ai_activity(org_id,feature,status,model) VALUES($1,'case_summary','ok','m')",[org])).rejects.toThrow(/summary_case/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      // Letter checks still add their own event.
      await db.query(`INSERT INTO public.ai_activity(org_id,user_id,feature,complaint_id,model,status,result) VALUES($1,$2,'letter_check',$3,'m','ok','{"letter":"holding","fix":0,"consider":1}')`,[org,ro,id]);
      expect((await one<{n:number}>("SELECT count(*)::int n FROM public.complaint_events WHERE complaint_id=$1 AND kind='ai_letter_check'",[id])).n).toBe(1);
    });
  });
  it('re-runs safely',async()=>{
    const sql=readFileSync(resolve(__dirname,'../../drizzle/migrations/0085_ai_summary_themes.sql'),'utf8');
    await db.exec(sql);await db.exec(sql);
    expect((await one<{n:number}>("SELECT count(*)::int n FROM pg_constraint WHERE conname IN ('ai_activity_feature_check','ai_activity_summary_case')")).n).toBe(2);
  });
});
