// Customer satisfaction from the status page (0096), checked in PGlite.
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
  org=(await one<{org_id:string}>('SELECT org_id FROM public.demo_state')).org_id;
},240000);
afterAll(async()=>{await db.close();});
const link=async(caseId:string)=>{const mgr=(await one<{id:string}>("SELECT id FROM auth.users WHERE email='manager@demo.test'")).id;await db.query("SELECT set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub:mgr,role:'authenticated'})]);const t=await one<{t:string}>('SELECT public.create_portal_link($1,$2) t',[org,caseId]);return t.t;};
describe('portal feedback (0096)',()=>{
  it('the demo has two answers',async()=>{
    expect((await db.query('SELECT rating FROM public.portal_feedback WHERE org_id=$1 ORDER BY rating',[org])).rows).toEqual([{rating:2},{rating:4}]);
  });
  it('only after the answer, once, 1 to 5; portal_view reports it',async()=>{
    await db.exec('BEGIN');
    try{
      const open=await one<{id:string}>("SELECT id FROM public.complaints WHERE org_id=$1 AND status='under_investigation' ORDER BY reference LIMIT 1",[org]);
      const t1=await link(open.id);
      await db.exec('SAVEPOINT a');
      await expect(db.query("SELECT public.portal_send_feedback($1,5,'')",[t1])).rejects.toThrow(/once we have answered/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      const done=await one<{id:string}>("SELECT id FROM public.complaints c WHERE org_id=$1 AND status='closed' AND NOT EXISTS (SELECT 1 FROM public.portal_feedback f WHERE f.complaint_id=c.id) ORDER BY reference LIMIT 1",[org]);
      const t2=await link(done.id);
      await db.exec('SAVEPOINT b');
      await expect(db.query("SELECT public.portal_send_feedback($1,6,'')",[t2])).rejects.toThrow(/1 to 5/);
      await db.exec('ROLLBACK TO SAVEPOINT b');
      expect((await one<{v:{feedback_given:boolean}}>('SELECT public.portal_view($1) v',[t2])).v.feedback_given).toBe(false);
      await db.query("SELECT public.portal_send_feedback($1,3,'  OK  ')",[t2]);
      expect(await one('SELECT rating, comment FROM public.portal_feedback WHERE complaint_id=$1',[done.id])).toEqual({rating:3,comment:'OK'});
      expect((await one<{v:{feedback_given:boolean}}>('SELECT public.portal_view($1) v',[t2])).v.feedback_given).toBe(true);
      await expect(db.query("SELECT public.portal_send_feedback($1,4,'')",[t2])).rejects.toThrow(/already/);
    }finally{await db.exec('ROLLBACK');}
  });
  it('re-running 0096 adds nothing',async()=>{
    const n=(await one<{n:number}>('SELECT count(*)::int n FROM public.portal_feedback')).n;
    await db.exec(readFileSync(resolve('drizzle/migrations/0096_portal_feedback.sql'),'utf8'));
    expect((await one<{n:number}>('SELECT count(*)::int n FROM public.portal_feedback')).n).toBe(n);
  });
});
