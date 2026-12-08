// Saved and shared queue views (0066) on the full local schema with the demo firm (PGlite).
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
const as=async(id:string)=>{await db.query("SELECT set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub:id,role:'authenticated'})]);await db.exec('SET LOCAL ROLE authenticated');};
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
  await db.exec('GRANT USAGE ON SCHEMA auth TO authenticated; GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO authenticated');
},240000);
afterAll(async()=>{await db.close();});
const tx=async(fn:()=>Promise<void>)=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK');}};
const insert=(name:string,search:object,shared=false)=>db.query('INSERT INTO public.queue_views(org_id,name,search,shared) VALUES($1,$2,$3,$4) RETURNING owner',[org,name,JSON.stringify(search),shared]);

describe('queue views (0066)',()=>{
  it('seeds two team views from the Team Lead, audited',async()=>{
    const lead=await uid('manager@demo.test');
    expect((await db.query<{n:string;s:boolean;o:string}>('SELECT name n,shared s,owner o FROM public.queue_views WHERE org_id=$1 ORDER BY name',[org])).rows).toEqual([{n:'Overdue – oldest first',s:true,o:lead},{n:'Vulnerable customers',s:true,o:lead}]);
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.audit_log WHERE table_name='queue_views'")).n).toBe(2);
  });
  it('personal views are private; shared views are visible to the firm',async()=>{
    const agent=await uid('agent@demo.test'), qa=await uid('qa@demo.test');
    await tx(async()=>{
      await as(agent);
      expect((await insert('My French cases',{tab:'mine',country:'FR'})).rows[0]).toEqual({owner:agent});
      await db.exec('RESET ROLE');
      await as(qa);
      const names=(await db.query<{name:string}>('SELECT name FROM public.queue_views ORDER BY name')).rows.map(r=>r.name);
      expect(names).toEqual(['Overdue – oldest first','Vulnerable customers']);
      // QA cannot delete or edit the Team Lead's shared views.
      expect((await db.query("DELETE FROM public.queue_views WHERE shared")).affectedRows??0).toBe(0);
      expect((await db.query("UPDATE public.queue_views SET name='x' WHERE shared")).affectedRows??0).toBe(0);
    });
  });
  it('only Team Leads and admins can share; owner is always the caller',async()=>{
    const agent=await uid('agent@demo.test'), lead=await uid('manager@demo.test');
    await tx(async()=>{
      await as(agent);
      await db.exec('SAVEPOINT a');
      await expect(insert('Team overdue',{tab:'overdue'},true)).rejects.toThrow(/Only Team Leads/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await expect(db.query("INSERT INTO public.queue_views(org_id,owner,name,search) VALUES($1,$2,'Spoof','{}') RETURNING owner",[org,lead])).resolves.toMatchObject({rows:[{owner:agent}]});
      await db.exec('SAVEPOINT b');
      await expect(db.query("UPDATE public.queue_views SET shared=true WHERE name='Spoof'")).rejects.toThrow(/Only Team Leads/);
      await db.exec('ROLLBACK TO SAVEPOINT b');
      await db.exec('RESET ROLE');
      await as(lead);
      expect((await db.query("DELETE FROM public.queue_views WHERE name='Vulnerable customers'")).affectedRows).toBe(1);
    });
  });
  it('refuses unknown filter keys, non-string values, duplicate names and other firms',async()=>{
    const agent=await uid('agent@demo.test');
    await tx(async()=>{
      await as(agent);
      for(const [name,search] of [['Ids',{report_ids:'a,b'}],['Page',{page:'2'}],['Num',{status:1}],['Arr',[]]] as const){
        await db.exec('SAVEPOINT a');
        await expect(insert(name,search)).rejects.toThrow(/queue_views_search_check/);
        await db.exec('ROLLBACK TO SAVEPOINT a');
      }
      await insert('Dupe',{});
      await db.exec('SAVEPOINT b');
      await expect(insert(' dupe ',{})).rejects.toThrow(/queue_views_owner_name/);
      await db.exec('ROLLBACK TO SAVEPOINT b');
      await expect(db.query("INSERT INTO public.queue_views(org_id,name) VALUES(gen_random_uuid(),'Other firm')")).rejects.toThrow();
    });
  });
  it('re-runs safely',async()=>{
    const sql=readFileSync(resolve(__dirname,'../../drizzle/migrations/0066_queue_views.sql'),'utf8');
    await db.exec(sql);await db.exec(sql);
    expect((await one<{n:number}>("SELECT count(*)::int n FROM regexp_matches(pg_get_functiondef('public.demo_seed()'::regprocedure),'Shared queue views from the Team Lead','g')")).n).toBe(1);
    expect((await one<{n:number}>('SELECT count(*)::int n FROM public.queue_views WHERE org_id=$1',[org])).n).toBe(2);
  });
});
