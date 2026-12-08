// Systemic issues (0078) on the full local schema with the demo firm (PGlite).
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

describe('Systemic issues (0078)',()=>{
  it('demo: one open alert (card fees) and one reviewed example',async()=>{
    const rows=(await db.query<{signal:string;category:string|null;product:string|null;complaints:number;decision:string|null}>("SELECT signal,category,product,complaints,decision FROM public.systemic_alerts WHERE org_id=$1 ORDER BY reviewed_at NULLS FIRST",[org])).rows;
    expect(rows).toEqual([{signal:'category',category:'fees_and_charges',product:'card',complaints:4,decision:null},{signal:'root_cause',category:null,product:null,complaints:3,decision:'remedy'}]);
  });
  it('only Team Leads and Org Admins run and review; a review needs a decision and a note; one open alert per group',async()=>{
    await tx(async()=>{
      await as(await uid('agent@demo.test'));
      await db.exec('SAVEPOINT a');
      await expect(db.query('SELECT public.refresh_systemic_alerts($1)',[org])).rejects.toThrow(/Team Leads and Org Admins/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await as(await uid('manager@demo.test'));
      await db.exec('SAVEPOINT b');
      expect((await one<{n:number}>('SELECT public.refresh_systemic_alerts($1) n',[org])).n).toBe(1);
      expect((await one<{n:number}>("SELECT count(*)::int n FROM public.systemic_alerts WHERE org_id=$1",[org])).n).toBe(2);
      const a=await one<{id:string}>("SELECT id FROM public.systemic_alerts WHERE org_id=$1 AND reviewed_at IS NULL",[org]);
      await expect(db.query("SELECT public.review_systemic_alert($1,$2,'remedy','short')",[org,a.id])).rejects.toThrow(/at least 10/);
      await db.exec('ROLLBACK TO SAVEPOINT b');
      await expect(db.query("SELECT public.review_systemic_alert($1,$2,'ignore','A long enough note here.')",[org,a.id])).rejects.toThrow(/Choose a decision/);
      await db.exec('ROLLBACK TO SAVEPOINT b');
      await db.query("SELECT public.review_systemic_alert($1,$2,'monitor','Fee wording changed on 1 Dec; watching for two more weeks.')",[org,a.id]);
      await expect(db.query("SELECT public.review_systemic_alert($1,$2,'monitor','Fee wording changed on 1 Dec; again.')",[org,a.id])).rejects.toThrow(/not open/);
      await db.exec('ROLLBACK TO SAVEPOINT b');
      // Still a spike: a new open alert is raised for the same group.
      expect((await one<{n:number}>('SELECT public.refresh_systemic_alerts($1) n',[org])).n).toBe(1);
    });
  });
  it('a new cluster is flagged and notifies the Org Admin, not the Team Lead who ran the check',async()=>{
    await tx(async()=>{
      const lead=await uid('manager@demo.test');
      await db.query("INSERT INTO public.signup_allowlist(email) VALUES('admin@demo.test')");
      await db.query("INSERT INTO auth.users(email,email_confirmed_at) VALUES('admin@demo.test',now())");
      const admin=await uid('admin@demo.test');
      await db.query("INSERT INTO public.org_members(org_id,user_id,role,active) VALUES($1,$2,'org_admin',true)",[org,admin]);
      await as(lead);
      for(let i=0;i<3;i++) await db.query("INSERT INTO public.complaints(org_id,received_at,channel,country_code,language,complainant_name,vulnerable,product,category,summary) VALUES($1,now()-interval '1 day','email','IE','en','Test '||$2,false,'direct_debit','data_protection','Data shared with the wrong person')",[org,i]);
      expect((await one<{n:number}>('SELECT public.refresh_systemic_alerts($1) n',[org])).n).toBe(2);
      const n=await db.query<{user_id:string;title:string}>("SELECT user_id,title FROM public.notifications WHERE org_id=$1 AND kind='systemic_issue'",[org]);
      expect(n.rows.map(r=>r.user_id)).toEqual([admin]);
      expect(n.rows[0]!.title).toBe('Possible systemic issue: 3 complaints about data protection (direct debit) in 14 days');
    });
  });
  it('re-runs safely',async()=>{
    const sql=readFileSync(resolve(__dirname,'../../drizzle/migrations/0078_systemic_issues.sql'),'utf8');
    await db.exec(sql);await db.exec(sql);
    expect((await one<{n:number}>(`SELECT count(*)::int n FROM regexp_matches(pg_get_functiondef('public.demo_seed()'::regprocedure),'Systemic issues \\(DISP','g')`)).n).toBe(1);
  });
});
