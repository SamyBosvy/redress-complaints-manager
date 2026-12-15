// Scan fixes (0092): demo dispute timeline dates and signed-out access to staff functions (PGlite).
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
const check=async()=>{
  const rows=(await db.query<{late:boolean;early:boolean}>(`SELECT e.created_at >= o.created_at - interval '1 second' AS late, e.created_at < c.received_at AS early
    FROM public.complaint_events e JOIN public.complaints c ON c.id=e.complaint_id JOIN public.organisations o ON o.id=e.org_id
    WHERE e.org_id=$1 AND e.kind='payment_dispute'`,[org])).rows;
  expect(rows.length).toBeGreaterThanOrEqual(5);
  expect(rows.filter(r=>r.late)).toEqual([]);
  expect(rows.filter(r=>r.early)).toEqual([]);
};
describe('scan fixes (0092)',()=>{
  it('dispute timeline entries are dated with the case, not the reset',check);
  it('re-running 0092 changes nothing and a fresh reseed stays dated',async()=>{
    await db.exec(readFileSync(resolve('drizzle/migrations/0092_scan_fixes_2.sql'),'utf8'));
    await check();
    await db.query("UPDATE public.demo_state SET reset_at=now()-interval '25 hours'");
    await db.query('SELECT public.demo_reset_if_stale()');
    org=(await db.query<{org_id:string}>('SELECT org_id FROM public.demo_state')).rows[0]!.org_id;
    await check();
  });
  it('signed-out visitors cannot call date helpers or staff actions',async()=>{
    const r=(await db.query<{n:string;a:boolean}>(`SELECT p.proname n, has_function_privilege('anon',p.oid,'execute') a FROM pg_proc p JOIN pg_namespace s ON s.oid=p.pronamespace
      WHERE s.nspname='public' AND p.proname IN ('is_business_day','add_business_days','business_days_between','extended_due_date','firm_date','pause_shift','resolve_rule_set','create_organisation','grant_case_access','revoke_case_access','set_case_restriction','ombudsman_record_escalation')`)).rows;
    expect(r.length).toBeGreaterThanOrEqual(12);
    expect(r.filter(x=>x.a).map(x=>x.n)).toEqual([]);
    const pub=(await db.query<{a:boolean}>(`SELECT bool_and(has_function_privilege('anon',p.oid,'execute')) a FROM pg_proc p JOIN pg_namespace s ON s.oid=p.pronamespace WHERE s.nspname='public' AND p.proname IN ('public_form_details','submit_public_complaint','portal_view','portal_send_message')`)).rows[0];
    expect(pub?.a).toBe(true);
  });
  it('erasing a closed complaint that has an ombudsman case succeeds and removes the ombudsman record',async()=>{
    await db.exec('BEGIN');
    try{
      const c=(await db.query<{c:string}>('SELECT complaint_id c FROM public.ombudsman_cases WHERE org_id=$1 AND adr_case_id IS NOT NULL ORDER BY complaint_id LIMIT 1',[org])).rows[0]!.c;
      await db.exec('ALTER TABLE public.complaints DISABLE TRIGGER USER');
      await db.query("UPDATE public.complaints SET status='closed', closed_at=now()-interval '10 years', legal_hold=false WHERE id=$1",[c]);
      await db.exec('ALTER TABLE public.complaints ENABLE TRIGGER USER');
      await db.query('SELECT public.privacy_claim_case($1,$2,true)',[org,c]);
      await db.query("SELECT public.privacy_anonymise_case($1,$2,'Configured working-record retention period elapsed; historical audit retained.',$1,true)",[org,c]);
      const left=(await db.query<{o:number;a:number}>('SELECT (SELECT count(*)::int FROM public.ombudsman_cases WHERE complaint_id=$1) o,(SELECT count(*)::int FROM public.adr_cases WHERE complaint_id=$1) a',[c])).rows[0];
      expect(left).toEqual({o:0,a:0});
    }finally{await db.exec('ROLLBACK');}
  });
});
