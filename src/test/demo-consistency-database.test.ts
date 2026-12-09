// Demo data consistency (0091), checked on the seeded demo firm in local PostgreSQL (PGlite).
// @vitest-environment node
import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import type {PGlite} from '@electric-sql/pglite';
import {fullSchema} from './full-schema';
let db:PGlite;
let org='';
beforeAll(async()=>{
  db=await fullSchema();
  for(const [email,role] of [['manager@demo.test','complaints_manager'],['agent@demo.test','agent'],['qa@demo.test','qa_reviewer'],['readonly@demo.test','read_only']]){
    await db.query('INSERT INTO public.signup_allowlist(email) VALUES($1)',[email]);
    await db.query('INSERT INTO auth.users(email,email_confirmed_at) VALUES($1,now())',[email]);
    await db.query('INSERT INTO public.demo_accounts(email,role) VALUES($1,$2)',[email,role]);
  }
  await db.query('SELECT public.demo_reset_if_stale()');
  org=(await db.query<{org_id:string}>('SELECT org_id FROM public.demo_state')).rows[0]!.org_id;
},240000);
afterAll(async()=>{await db.close();});
describe('demo consistency (0091)',()=>{
  const check=async()=>{
    const amount=(await db.query<{a:string}>("SELECT p.amount::text a FROM public.payment_disputes p JOIN public.complaints c ON c.id=p.complaint_id WHERE c.org_id=$1 AND c.complainant_name='Antoine Dubois'",[org])).rows;
    expect(amount.map(r=>Number(r.a))).toEqual([2300]);
    const ev=(await db.query<{t:string;r:string}>("SELECT e.detail->>'text' t,a.adr_reference r FROM public.complaint_events e JOIN public.adr_cases a ON a.complaint_id=e.complaint_id JOIN public.ombudsman_cases oc ON oc.adr_case_id=a.id WHERE e.org_id=$1 AND e.kind='adr_escalated'",[org])).rows;
    expect(ev.length).toBeGreaterThan(0);
    for(const r of ev) expect(r.t).toBe(`Escalated to ADR (ref ${r.r})`);
  };
  it('the seeded unauthorised payment and ADR timeline match the case',check);
  it('re-running 0091 changes nothing and a fresh reseed stays consistent',async()=>{
    await db.exec(readFileSync(resolve('drizzle/migrations/0091_demo_consistency.sql'),'utf8'));
    await check();
    await db.query("UPDATE public.demo_state SET reset_at=now()-interval '25 hours'");
    await db.query('SELECT public.demo_reset_if_stale()');
    org=(await db.query<{org_id:string}>('SELECT org_id FROM public.demo_state')).rows[0]!.org_id;
    await check();
  });
});
