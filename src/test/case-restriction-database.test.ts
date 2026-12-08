// Case-level restriction (0082) on the full local schema with the demo firm (PGlite).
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
const caseOf=async(name:string)=>(await one<{id:string}>('SELECT id FROM public.complaints WHERE org_id=$1 AND complainant_name=$2',[org,name])).id;
/** What one person sees of a case, through RLS. */
const sees=async(email:string,id:string)=>{
  await db.exec('RESET ROLE');await as(await uid(email));await db.exec('SET ROLE authenticated');
  const n=async(sql:string)=>(await one<{n:number}>(sql,[id])).n;
  const r={
    complaint:await n('SELECT count(*)::int n FROM public.complaints WHERE id=$1'),
    queue:await n('SELECT count(*)::int n FROM public.complaint_queue WHERE id=$1'),
    events:await n('SELECT count(*)::int n FROM public.complaint_events WHERE complaint_id=$1'),
    letters:await n('SELECT count(*)::int n FROM public.letters WHERE complaint_id=$1'),
  };
  await db.exec('RESET ROLE');
  return r;
};

describe('Case restriction (0082)',()=>{
  it('demo: Tomasz Kamiński is restricted, the QA reviewer is named, others cannot see it',async()=>{
    const id=await caseOf('Tomasz Kamiński');
    const c=await one<{restricted:boolean;reason:string}>('SELECT restricted, restricted_reason reason FROM public.complaints WHERE id=$1',[id]);
    expect(c.restricted).toBe(true);expect(c.reason).toMatch(/member of our staff/);
    expect((await one<{n:number}>('SELECT count(*)::int n FROM public.complaints WHERE org_id=$1 AND restricted',[org])).n).toBe(1);
    await tx(async()=>{
      const lead=await sees('manager@demo.test',id);
      expect(lead.complaint).toBe(1);expect(lead.queue).toBe(1);expect(lead.events).toBeGreaterThan(0);
      const qa=await sees('qa@demo.test',id);
      expect(qa.complaint).toBe(1);expect(qa.events).toBe(lead.events);expect(qa.letters).toBe(lead.letters);
      for(const who of ['agent@demo.test','readonly@demo.test']) expect(await sees(who,id)).toEqual({complaint:0,queue:0,events:0,letters:0});
    });
  });
  it('agents and Compliance still see every other complaint',async()=>{
    await tx(async()=>{
      await as(await uid('readonly@demo.test'));await db.exec('SET ROLE authenticated');
      const seen=(await one<{n:number}>('SELECT count(*)::int n FROM public.complaints WHERE org_id=$1',[org])).n;
      await db.exec('RESET ROLE');
      const all=(await one<{n:number}>('SELECT count(*)::int n FROM public.complaints WHERE org_id=$1',[org])).n;
      expect(seen).toBe(all-1);
    });
  });
  it('only Team Leads and Org Admins restrict; a reason is needed; columns cannot be changed directly',async()=>{
    await tx(async()=>{
      const id=await caseOf('Oliver Bennett');
      await as(await uid('agent@demo.test'));
      await db.exec('SAVEPOINT a');
      await expect(db.query("SELECT public.set_case_restriction($1,$2,true,'Names a member of staff')",[org,id])).rejects.toThrow(/Only Team Leads/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await as(await uid('manager@demo.test'));
      await db.exec('SAVEPOINT b');
      await expect(db.query("SELECT public.set_case_restriction($1,$2,true,'short')",[org,id])).rejects.toThrow(/reason of 10/);
      await db.exec('ROLLBACK TO SAVEPOINT b');
      await expect(db.query('UPDATE public.complaints SET restricted=true, restricted_reason=$2 WHERE id=$1',[id,'Names a member of staff'])).rejects.toThrow(/Use Restrict access/);
      await db.exec('ROLLBACK TO SAVEPOINT b');
      await expect(db.query("SELECT public.grant_case_access($1,$2,$3,'Needs to see it')",[org,id,await uid('agent@demo.test')])).rejects.toThrow(/Restrict the complaint first/);
      await db.exec('ROLLBACK TO SAVEPOINT b');
      await db.query("SELECT public.set_case_restriction($1,$2,true,'Customer is a member of staff')",[org,id]);
      expect((await one<{n:number}>("SELECT count(*)::int n FROM public.complaint_events WHERE complaint_id=$1 AND kind='restriction'",[id])).n).toBe(1);
      // Oliver's handler is the agent, so the agent still sees it; Compliance does not until named.
      expect((await sees('agent@demo.test',id)).complaint).toBe(1);
      expect((await sees('readonly@demo.test',id)).complaint).toBe(0);
      await as(await uid('manager@demo.test'));
      await db.query("SELECT public.grant_case_access($1,$2,$3,'Compliance review')",[org,id,await uid('readonly@demo.test')]);
      expect((await sees('readonly@demo.test',id)).complaint).toBe(1);
      await as(await uid('manager@demo.test'));
      await db.query('SELECT public.revoke_case_access($1,$2,$3)',[org,id,await uid('readonly@demo.test')]);
      expect((await sees('readonly@demo.test',id)).complaint).toBe(0);
      await as(await uid('manager@demo.test'));
      await db.query("SELECT public.grant_case_access($1,$2,$3,'Compliance review')",[org,id,await uid('readonly@demo.test')]);
      await db.query("SELECT public.set_case_restriction($1,$2,false,'Staff review finished')",[org,id]);
      expect((await one<{n:number}>('SELECT count(*)::int n FROM public.case_access WHERE complaint_id=$1',[id])).n).toBe(0);
      expect((await sees('readonly@demo.test',id)).complaint).toBe(1);
      expect((await one<{n:number}>("SELECT count(*)::int n FROM public.complaint_events WHERE complaint_id=$1 AND kind IN ('restriction','case_access')",[id])).n).toBe(5);
    });
  });
  it('an agent who is not the handler cannot change or write to a restricted unassigned case',async()=>{
    await tx(async()=>{
      const id=await caseOf('Julien Moreau');
      await as(await uid('manager@demo.test'));
      await db.query("SELECT public.set_case_restriction($1,$2,true,'Under legal review by the firm')",[org,id]);
      await db.exec('GRANT USAGE ON SCHEMA auth TO authenticated'); // the existing update policy calls auth.uid(), as on the hosted database
      await as(await uid('agent@demo.test'));await db.exec('SET ROLE authenticated');
      const r=await db.query("UPDATE public.complaints SET summary='changed by agent' WHERE id=$1",[id]);
      expect(r.affectedRows).toBe(0);
      await db.exec('RESET ROLE');
      expect((await one<{p:string}>('SELECT summary p FROM public.complaints WHERE id=$1',[id])).p).not.toBe('changed by agent');
    });
  });
  it('notifications and mentions follow the restriction',async()=>{
    const id=await caseOf('Tomasz Kamiński');
    const r=await one<{ro:boolean;qa:boolean;agent:boolean;lead:boolean}>('SELECT public.can_read_mention_case($1,$2,$3) ro, public.can_read_mention_case($1,$2,$4) qa, public.can_read_mention_case($1,$2,$5) agent, public.can_read_mention_case($1,$2,$6) lead',
      [org,id,await uid('readonly@demo.test'),await uid('qa@demo.test'),await uid('agent@demo.test'),await uid('manager@demo.test')]);
    expect(r).toEqual({ro:false,qa:true,agent:false,lead:true});
  });
  it('re-runs safely',async()=>{
    const sql=readFileSync(resolve(__dirname,'../../drizzle/migrations/0082_case_restriction.sql'),'utf8');
    await db.exec(sql);await db.exec(sql);
    expect((await one<{n:number}>(`SELECT count(*)::int n FROM regexp_matches(pg_get_functiondef('public.demo_seed()'::regprocedure),'Case restriction: a complaint naming','g')`)).n).toBe(1);
  });
});
