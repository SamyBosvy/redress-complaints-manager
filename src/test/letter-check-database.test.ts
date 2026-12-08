// AI letter check (0084) on the full local schema with the demo firm (PGlite).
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

describe('AI letter check (0084)',()=>{
  const log=(id:string,user:string,status='ok',result='{"letter":"final_response","fix":1,"consider":2,"topics":{"jargon":2,"tone":1}}')=>db.query(`INSERT INTO public.ai_activity(org_id,user_id,feature,complaint_id,model,input_sha256,input_chars,status,result) VALUES($1,$2,'letter_check',$3,'openai/gpt-6-astra',repeat('a',64),900,$4,$5::jsonb)`,[org,user,id,status,result]);
  it('a completed check adds a timeline event with counts only; a failed one does not',async()=>{
    await tx(async()=>{
      const id=(await one<{id:string}>("SELECT id FROM public.complaints WHERE org_id=$1 AND complainant_name='Oliver Bennett'",[org])).id;
      const agent=await uid('agent@demo.test');
      await log(id,agent);await log(id,agent,'error','{"letter":"final_response"}');
      const ev=(await db.query<{actor:string;detail:unknown}>("SELECT actor,detail FROM public.complaint_events WHERE complaint_id=$1 AND kind='ai_letter_check'",[id])).rows;
      expect(ev).toEqual([{actor:agent,detail:{letter:'final_response',fix:1,consider:2}}]);
    });
  });
  it('needs a complaint, and checks on a restricted case stay hidden from people who cannot see it',async()=>{
    await tx(async()=>{
      await db.exec('SAVEPOINT a');
      await expect(db.query("INSERT INTO public.ai_activity(org_id,feature,status,model) VALUES($1,'letter_check','ok','m')",[org])).rejects.toThrow(/letter_check_case/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      const tomasz=(await one<{id:string}>("SELECT id FROM public.complaints WHERE org_id=$1 AND complainant_name='Tomasz Kamiński'",[org])).id;
      const oliver=(await one<{id:string}>("SELECT id FROM public.complaints WHERE org_id=$1 AND complainant_name='Oliver Bennett'",[org])).id;
      await log(tomasz,await uid('manager@demo.test'));await log(oliver,await uid('agent@demo.test'));
      const count=async(email:string)=>{await db.exec('RESET ROLE');await as(await uid(email));await db.exec('SET ROLE authenticated');const n=(await one<{n:number}>("SELECT count(*)::int n FROM public.ai_activity WHERE feature='letter_check'")).n;await db.exec('RESET ROLE');return n;};
      expect(await count('manager@demo.test')).toBe(2);
      expect(await count('readonly@demo.test')).toBe(1);
    });
  });
  it('re-runs safely',async()=>{
    const sql=readFileSync(resolve(__dirname,'../../drizzle/migrations/0084_ai_letter_check.sql'),'utf8');
    await db.exec(sql);await db.exec(sql);
    expect((await one<{n:number}>("SELECT count(*)::int n FROM pg_constraint WHERE conname='ai_activity_feature_check'")).n).toBe(1);
  });
});
