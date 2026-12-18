// 0098: audit actor for server-written AI triage rows; Claire Fontaine's demo complaint is in French (PGlite).
// @vitest-environment node
import {afterAll,beforeAll,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import type {PGlite} from '@electric-sql/pglite';
import {fullSchema} from './full-schema';
let db:PGlite;
beforeAll(async()=>{
  db=await fullSchema();
  for(const [email,role] of [['manager@demo.test','complaints_manager'],['agent@demo.test','agent'],['qa@demo.test','qa_reviewer'],['readonly@demo.test','read_only']]){
    await db.query('INSERT INTO public.signup_allowlist(email) VALUES($1)',[email]);
    await db.query('INSERT INTO auth.users(email,email_confirmed_at) VALUES($1,now())',[email]);
    await db.query('INSERT INTO public.demo_accounts(email,role) VALUES($1,$2)',[email,role]);
  }
  await db.query('SELECT public.demo_reset_if_stale()');
},240000);
afterAll(async()=>{await db.close();});
it('the seeded French complaint is written in French',async()=>{
  const r=(await db.query<{summary:string;desired_outcome:string}>("SELECT summary,desired_outcome FROM public.complaints WHERE complainant_name='Claire Fontaine'")).rows;
  expect(r.length).toBeGreaterThan(0);
  for(const x of r){expect(x.summary).toMatch(/attestation de compte/);expect(x.desired_outcome).toBe('Le remboursement des 25 EUR.');}
});
it('a triage row changed by the server is audited under the person who ran it',async()=>{
  const t=(await db.query<{id:string;created_by:string|null}>("INSERT INTO public.complaint_triage SELECT (jsonb_populate_record(NULL::public.complaint_triage, to_jsonb(x) || jsonb_build_object('id', gen_random_uuid(), 'decision', 'pending', 'decided_by', NULL, 'decided_at', NULL))).* FROM public.complaint_triage x WHERE x.created_by IS NOT NULL LIMIT 1 RETURNING id,created_by")).rows[0];
  expect(t?.created_by).toBeTruthy();
  const a=(await db.query<{actor:string|null}>("SELECT actor FROM public.audit_log WHERE table_name='complaint_triage' AND row_id=$1 ORDER BY id DESC LIMIT 1",[t!.id])).rows[0];
  expect(a?.actor).toBe(t!.created_by);
});
it('re-runs cleanly',async()=>{
  await db.exec(readFileSync('drizzle/migrations/0098_click_through_fixes.sql','utf8'));
  const n=(await db.query<{n:number}>("SELECT count(*)::int n FROM pg_proc WHERE proname='audit_capture' AND prosrc LIKE '%complaint_triage%complaint_triage%'")).rows[0];
  expect(n?.n).toBe(0);
});
