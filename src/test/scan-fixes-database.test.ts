// Fixes from the 9 Dec 2026 scan (0087), checked on the seeded demo firm in local PostgreSQL (PGlite).
// @vitest-environment node
import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import type {PGlite} from '@electric-sql/pglite';
import {fullSchema} from './full-schema';
let db:PGlite;
let org='';
const accounts=[['manager@demo.test','complaints_manager'],['agent@demo.test','agent'],['qa@demo.test','qa_reviewer'],['readonly@demo.test','read_only']] as const;
const one=async<T>(sql:string,p:unknown[]=[])=>(await db.query<T>(sql,p)).rows[0] as T;
const actAs=(email:string)=>db.query("SELECT set_config('request.jwt.claims',json_build_object('sub',(SELECT id FROM auth.users WHERE email=$1),'role','authenticated')::text,false)",[email]);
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
describe('scan fixes (0087)',()=>{
  it('logs a QA-approved final response with the letter\'s own type and language, not "final"',async()=>{
    const rows=(await db.query<{t:string;l:string}>("SELECT detail->>'template' t,detail->>'language' l FROM public.complaint_events WHERE org_id=$1 AND kind='letter_sent' AND detail->>'qa'='approved'",[org])).rows;
    expect(rows.length).toBeGreaterThan(5);
    for(const r of rows){expect(r.t).toMatch(/^final_(upheld|partially_upheld|not_upheld)$/);expect(r.l).toBe('en');}
  });
  it('a repeat systemic-issue check with nothing new writes nothing (no audit row per page view)',async()=>{
    await actAs('manager@demo.test');
    await db.query('SELECT public.refresh_systemic_alerts($1)',[org]);
    const before=(await one<{n:number}>("SELECT count(*)::int n FROM public.audit_log WHERE org_id=$1 AND table_name='systemic_alerts'",[org])).n;
    await db.query('SELECT public.refresh_systemic_alerts($1)',[org]);
    await db.query('SELECT public.refresh_systemic_alerts($1)',[org]);
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.audit_log WHERE org_id=$1 AND table_name='systemic_alerts'",[org])).n).toBe(before);
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.systemic_alerts WHERE org_id=$1 AND reviewed_at IS NULL",[org])).n).toBe(1);
  });
  it('Workload lists a Team Lead who handles complaints, as well as every Complaints Manager',async()=>{
    await actAs('manager@demo.test');
    const rows=(await db.query<{agent_name:string;open_cases:number}>('SELECT agent_name,open_cases::int FROM public.workload_summary($1)',[org])).rows;
    const lead=(await one<{n:number}>("SELECT count(*)::int n FROM public.complaints c JOIN auth.users u ON u.id=c.assigned_to WHERE c.org_id=$1 AND u.email='manager@demo.test' AND c.status<>'closed'",[org])).n;
    expect(lead).toBeGreaterThan(0);
    expect(rows.length).toBe(3); // Complaints Manager, Team Lead, Unassigned
    expect(rows.map(r=>r.open_cases).reduce((a,b)=>a+b,0)).toBe((await one<{n:number}>("SELECT count(*)::int n FROM public.complaints WHERE org_id=$1 AND status<>'closed'",[org])).n);
  });
  it('demo: ombudsman file dates on business days, ADR record carries the ombudsman reference, no stale QA notifications',async()=>{
    await db.query("SELECT set_config('request.jwt.claims','',false)");
    const due=(await db.query<{c:string;ok:boolean}>("SELECT c.country_code c,public.is_business_day(o.org_id,c.country_code,o.file_due) ok FROM public.ombudsman_cases o JOIN public.complaints c ON c.id=o.complaint_id WHERE o.org_id=$1 AND o.file_due IS NOT NULL AND c.country_code IN ('IE','ES')",[org])).rows;
    expect(due).toHaveLength(2);for(const d of due)expect(d.ok,d.c).toBe(true);
    expect((await db.query("SELECT 1 FROM public.ombudsman_cases o JOIN public.adr_cases a ON a.id=o.adr_case_id WHERE o.org_id=$1 AND a.adr_reference IS DISTINCT FROM o.reference",[org])).rows).toHaveLength(0);
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.notifications n WHERE n.org_id=$1 AND n.kind IN ('qa_pending','qa_sample') AND NOT EXISTS(SELECT 1 FROM public.qa_reviews q WHERE q.complaint_id=n.complaint_id AND q.status::text='pending')",[org])).n).toBe(0);
  });
  it('re-runs safely',async()=>{
    const sql=readFileSync(resolve(__dirname,'../../drizzle/migrations/0087_scan_fixes.sql'),'utf8');
    await db.exec(sql);await db.exec(sql);
    expect((await one<{n:number}>("SELECT count(*)::int n FROM regexp_matches(pg_get_functiondef('public.demo_seed()'::regprocedure),'Scan fixes \\(0087\\)','g')")).n).toBe(1);
  });
});
