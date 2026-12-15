// Root cause actions (0093): action → done with evidence → effectiveness review, checked in PGlite.
// @vitest-environment node
import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import type {PGlite} from '@electric-sql/pglite';
import {fullSchema} from './full-schema';
let db:PGlite; let org='';
const one=async<T,>(sql:string,p:unknown[]=[])=>(await db.query<T>(sql,p)).rows[0] as T;
beforeAll(async()=>{
  db=await fullSchema();
  for(const [email,role] of [['manager@demo.test','complaints_manager'],['agent@demo.test','agent'],['qa@demo.test','qa_reviewer'],['readonly@demo.test','read_only']]){
    await db.query('INSERT INTO public.signup_allowlist(email) VALUES($1)',[email]);
    await db.query('INSERT INTO auth.users(email,email_confirmed_at) VALUES($1,now())',[email]);
    await db.query('INSERT INTO public.demo_accounts(email,role) VALUES($1,$2)',[email,role]);
  }
  await db.query('SELECT public.demo_reset_if_stale()');
  // As on the hosted database, signed-in users may call auth.uid().
  await db.exec('GRANT USAGE ON SCHEMA auth TO authenticated; GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO authenticated');
  org=(await one<{org_id:string}>('SELECT org_id FROM public.demo_state')).org_id;
},240000);
afterAll(async()=>{await db.close();});
const as=async(email:string)=>{const u=await one<{id:string}>('SELECT id FROM auth.users WHERE email=$1',[email]);await db.query("SELECT set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:u.id,role:'authenticated'})]);await db.exec('SET ROLE authenticated');return u.id;};
describe('root cause actions (0093)',()=>{
  it('the demo has a reviewed, a waiting and an open action',async()=>{
    const r=(await db.query<{status:string;reviewed:boolean}>('SELECT status, reviewed_at IS NOT NULL reviewed FROM public.root_cause_actions WHERE org_id=$1 ORDER BY status, reviewed_at NULLS LAST',[org])).rows;
    expect(r).toEqual([{status:'done',reviewed:true},{status:'done',reviewed:false},{status:'open',reviewed:false}]);
  });
  it('Team Leads add and finish actions; done needs evidence; reviews wait for the check date and then lock',async()=>{
    await db.exec('BEGIN');
    try{
      const lead=await as('manager@demo.test');
      const cause=(await one<{id:string}>("SELECT id FROM public.root_causes WHERE org_id=$1 AND name='Communication failure'",[org])).id;
      const a=(await one<{id:string;created_by:string}>("INSERT INTO public.root_cause_actions(org_id,root_cause_id,title,action,owner,due_on) VALUES($1,$2,'Clearer letters','Rewrite the fee paragraph in plain English.',$3,current_date+7) RETURNING id, created_by",[org,cause,lead]));
      expect(a.created_by).toBe(lead);
      await db.exec('SAVEPOINT s1');
      await expect(db.query("UPDATE public.root_cause_actions SET status='done' WHERE id=$1",[a.id])).rejects.toThrow(/evidence/);
      await db.exec('ROLLBACK TO SAVEPOINT s1');
      await db.query("UPDATE public.root_cause_actions SET status='done', evidence='New paragraph live in template v7.' WHERE id=$1",[a.id]);
      const d=await one<{gap:number}>('SELECT check_on-done_on gap FROM public.root_cause_actions WHERE id=$1',[a.id]);
      expect(d.gap).toBe(90);
      await db.exec('SAVEPOINT s2');
      await expect(db.query("UPDATE public.root_cause_actions SET effective='yes', effectiveness_note='Fewer complaints since then.' WHERE id=$1",[a.id])).rejects.toThrow(/check date/);
      await db.exec('ROLLBACK TO SAVEPOINT s2');
      await db.exec('SAVEPOINT s3');
      await expect(db.query("UPDATE public.root_cause_actions SET status='open' WHERE id=$1",[a.id])).rejects.toThrow(/reopened/);
      await db.exec('ROLLBACK TO SAVEPOINT s3');
      await db.exec('RESET ROLE');
      const reviewed=(await one<{id:string}>('SELECT id FROM public.root_cause_actions WHERE org_id=$1 AND reviewed_at IS NOT NULL',[org])).id;
      await expect(db.query("UPDATE public.root_cause_actions SET title='Changed title here' WHERE id=$1",[reviewed])).rejects.toThrow(/locked/);
    }finally{await db.exec('ROLLBACK');await db.exec('RESET ROLE');}
  });
  it('a Complaints Manager cannot add actions and nothing is deleted',async()=>{
    await db.exec('BEGIN');
    try{
      await as('agent@demo.test');
      const cause=(await one<{id:string}>('SELECT id FROM public.root_causes WHERE org_id=$1 LIMIT 1',[org])).id;
      await expect(db.query("INSERT INTO public.root_cause_actions(org_id,root_cause_id,title,action,due_on) VALUES($1,$2,'Something to do','Change the process today.',current_date)",[org,cause])).rejects.toThrow();
    }finally{await db.exec('ROLLBACK');await db.exec('RESET ROLE');}
    await db.exec('SET ROLE authenticated');
    await expect(db.exec('DELETE FROM public.root_cause_actions')).rejects.toThrow();
    await db.exec('RESET ROLE');
  });
  it('re-running 0093 adds nothing',async()=>{
    const before=(await one<{n:number}>('SELECT count(*)::int n FROM public.root_cause_actions')).n;
    await db.exec(readFileSync(resolve('drizzle/migrations/0093_root_cause_actions.sql'),'utf8'));
    expect((await one<{n:number}>('SELECT count(*)::int n FROM public.root_cause_actions')).n).toBe(before);
  });
});
