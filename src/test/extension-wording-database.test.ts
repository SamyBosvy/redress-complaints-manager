// 0097: the 35-business-day / one-month extension is worded as exceptional, in rule sets and the demo seed (PGlite).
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
const bases=async()=>(await db.query<{legal_basis:string}>('SELECT DISTINCT legal_basis FROM public.rule_sets WHERE legal_basis IS NOT NULL')).rows.map(r=>r.legal_basis);
it('a freshly seeded demo firm uses the exceptional-circumstances wording',async()=>{
  const all=await bases();
  expect(all).toContain("PSD2 art. 101: 15 business days; up to 35 in exceptional circumstances beyond the firm's control, with a holding response");
  expect(all).toContain('RDL 19/2018 art. 69: 15 business days; up to one month in exceptional circumstances, with a holding response');
  expect(all.some(b=>b.includes('after a holding response')&&!b.includes('exceptional'))).toBe(false);
});
it('no function still writes the old wording, and the migration re-runs',async()=>{
  await db.exec(readFileSync('drizzle/migrations/0097_extension_wording.sql','utf8'));
  const old=(await db.query("SELECT count(*)::int n FROM pg_proc WHERE prosrc LIKE '%, 35 after a holding response%' OR prosrc LIKE '%, one month after a holding response%'")).rows[0] as {n:number};
  expect(old.n).toBe(0);
  await db.query('SELECT public.demo_reset_if_stale()');
  expect((await bases()).some(b=>b.includes('after a holding response')&&!b.includes('exceptional'))).toBe(false);
});
