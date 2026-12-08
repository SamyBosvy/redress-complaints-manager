// AI audit trail (0083) on the full local schema with the demo firm (PGlite).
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

describe('AI activity log (0083)',()=>{
  it('demo: one completed assessment row per ready-made AI triage, with no text',async()=>{
    const rows=(await db.query<{feature:string;status:string;model:string;input_sha256:string;sha:string;chars:number;len:number;result:Record<string,unknown>}>(
      `SELECT a.feature, a.status, a.model, a.input_sha256, t.message_sha256 sha, a.input_chars chars, length(t.message_redacted) len, a.result
       FROM public.ai_activity a JOIN public.complaint_triage t ON t.id=a.triage_id WHERE a.org_id=$1`,[org])).rows;
    expect(rows).toHaveLength(3);
    for(const r of rows){
      expect([r.feature,r.status,r.model]).toEqual(['triage_assessment','ok','openai/gpt-6-astra']);
      expect(r.input_sha256).toBe(r.sha);expect(r.chars).toBe(r.len);
      expect(Object.keys(r.result).sort()).toEqual(expect.arrayContaining(['confidence','needs_person','verdict']));
      expect(JSON.stringify(r.result)).not.toMatch(/quote|why/);
    }
  });
  it('nobody can change, delete or truncate the log',async()=>{
    await tx(async()=>{
      await db.exec('SAVEPOINT a');
      await expect(db.query("UPDATE public.ai_activity SET status='error' WHERE org_id=$1",[org])).rejects.toThrow(/cannot be changed/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await expect(db.query('DELETE FROM public.ai_activity WHERE org_id=$1',[org])).rejects.toThrow(/cannot be changed/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await expect(db.exec('TRUNCATE public.ai_activity')).rejects.toThrow(/cannot be changed/);
    });
  });
  it('Team Leads and Compliance read it; handlers and QA do not; no client can write it',async()=>{
    await tx(async()=>{
      const seen:Record<string,number>={};
      for(const [email] of accounts){
        await db.exec('RESET ROLE');await as(await uid(email));await db.exec('SET ROLE authenticated');
        seen[email]=(await one<{n:number}>('SELECT count(*)::int n FROM public.ai_activity')).n;
      }
      expect(seen).toEqual({'manager@demo.test':3,'agent@demo.test':0,'qa@demo.test':0,'readonly@demo.test':3});
      await db.exec('RESET ROLE');await as(await uid('manager@demo.test'));await db.exec('SET ROLE authenticated');
      await expect(db.query("INSERT INTO public.ai_activity(org_id,feature,status) VALUES($1,'triage_assessment','disabled')",[org])).rejects.toThrow(/permission denied/);
    });
  });
  it('a staff decision on an AI triage is recorded with agreement',async()=>{
    await tx(async()=>{
      const t=await one<{id:string}>("SELECT id FROM public.complaint_triage WHERE org_id=$1 AND verdict='not_complaint' AND decision='pending'",[org]);
      await as(await uid('manager@demo.test'));
      await db.query("UPDATE public.complaint_triage SET decision='not_complaint' WHERE id=$1",[t.id]);
      const r=await one<{status:string;user_id:string;result:Record<string,unknown>}>("SELECT status,user_id,result FROM public.ai_activity WHERE triage_id=$1 AND feature='human_review'",[t.id]);
      expect(r.status).toBe('recorded');expect(r.user_id).toBe(await uid('manager@demo.test'));
      expect(r.result).toEqual({decision:'not_complaint',ai_verdict:'not_complaint',agreed:true,reply_drafted:false});
      const c=await one<{id:string}>("SELECT id FROM public.complaint_triage WHERE org_id=$1 AND verdict='complaint' AND decision='pending' LIMIT 1",[org]);
      await db.query("UPDATE public.complaint_triage SET decision='dismissed' WHERE id=$1",[c.id]);
      expect((await one<{result:Record<string,unknown>}>("SELECT result FROM public.ai_activity WHERE triage_id=$1 AND feature='human_review'",[c.id])).result).toEqual({decision:'dismissed',ai_verdict:'complaint',reply_drafted:false});
    });
  });
  it('re-runs safely',async()=>{
    const sql=readFileSync(resolve(__dirname,'../../drizzle/migrations/0083_ai_audit_trail.sql'),'utf8');
    await db.exec(sql);await db.exec(sql);
    expect((await one<{n:number}>(`SELECT count(*)::int n FROM regexp_matches(pg_get_functiondef('public.demo_seed()'::regprocedure),'AI activity log: one row per ready-made','g')`)).n).toBe(1);
  });
});
