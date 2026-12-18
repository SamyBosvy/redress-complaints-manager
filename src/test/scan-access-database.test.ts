// Access tightening (0099) on the full local schema with the demo firm (PGlite).
// Never touches the hosted database.
// @vitest-environment node
import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import type {PGlite} from '@electric-sql/pglite';
import {fullSchema} from './full-schema';
let db:PGlite;
const accounts=[['manager@demo.test','complaints_manager'],['agent@demo.test','agent'],['qa@demo.test','qa_reviewer'],['readonly@demo.test','read_only']] as const;
const one=async<T>(sql:string,p:unknown[]=[])=>(await db.query<T>(sql,p)).rows[0] as T;
const count=async(table:string)=>Number((await one<{n:string}>(`SELECT count(*) n FROM public.${table}`)).n);
let org='';
const ids:Record<string,string>={};
const login=async(email:string)=>{await db.exec('RESET ROLE');await db.query("SELECT set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:ids[email],role:'authenticated'})]);await db.exec('SET ROLE authenticated');};
beforeAll(async()=>{
  db=await fullSchema();
  for(const [email,role] of accounts){
    await db.query('INSERT INTO public.signup_allowlist(email) VALUES($1)',[email]);
    await db.query('INSERT INTO auth.users(email,email_confirmed_at) VALUES($1,now())',[email]);
    await db.query('INSERT INTO public.demo_accounts(email,role) VALUES($1,$2)',[email,role]);
  }
  await db.query("INSERT INTO public.signup_allowlist(email) VALUES('outsider@other.test')");
  await db.query("INSERT INTO auth.users(email,email_confirmed_at) VALUES('outsider@other.test',now())");
  await db.query('SELECT public.demo_reset_if_stale()');
  org=(await one<{org_id:string}>('SELECT org_id FROM public.demo_state')).org_id;
  for(const r of (await db.query<{id:string;email:string}>('SELECT id,email FROM auth.users')).rows)ids[r.email]=r.id;
},240000);
afterAll(async()=>{await db.close();});

describe('Access tightening (0099)',()=>{
  it('QA reviewers cannot read remediation, ombudsman cases or systemic alerts',async()=>{
    await login('qa@demo.test');
    expect([await count('remediation_customers'),await count('remediation_programmes'),await count('ombudsman_cases'),await count('systemic_alerts')]).toEqual([0,0,0,0]);
  });
  it('Complaints Managers read ombudsman cases but not remediation or systemic alerts',async()=>{
    await login('agent@demo.test');
    expect(await count('ombudsman_cases')).toBeGreaterThan(0);
    expect([await count('remediation_customers'),await count('remediation_programmes'),await count('systemic_alerts')]).toEqual([0,0,0]);
  });
  it('Team Leads and Compliance still read all of them',async()=>{
    for(const email of ['manager@demo.test','readonly@demo.test']){
      await login(email);
      for(const t of ['remediation_customers','remediation_programmes','ombudsman_cases','systemic_alerts'])expect(await count(t),`${email} ${t}`).toBeGreaterThan(0);
    }
  });
  it('date helpers answer members only',async()=>{
    const q=`SELECT public.firm_date($1,now()) f, public.add_business_days($1,'IE','2026-12-21',5) a, public.business_days_between($1,'IE','2026-12-21','2026-12-31') b, public.extended_due_date($1,'IE','2026-12-21',35,'business_days') e, public.extended_due_date($1,'IE','2026-12-21',1,'calendar_months') m`;
    await login('outsider@other.test');
    expect(await one(q,[org])).toEqual({f:null,a:null,b:null,e:null,m:null});
    await expect(db.query("SELECT public.is_business_day($1,'IE','2026-12-25')",[org])).rejects.toThrow(/permission denied/);
    await login('agent@demo.test');
    const r=await one<Record<string,unknown>>(q,[org]);
    expect(Object.values(r).every(v=>v!==null)).toBe(true);
    expect(r['b']).toBe(6); // 22, 23, 24, 29, 30, 31 Dec: Christmas Day and the 28 Dec substitute are days off in Ireland
  });
});
