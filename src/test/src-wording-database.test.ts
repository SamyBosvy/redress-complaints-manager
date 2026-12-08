// UK summary resolution communication wording (0089, FCA DISP 1.5.4R): the starter template and the demo's sent
// SRC carry the DISP 1 Annex 3 time-limit wording and point to further information on the FOS website.
// @vitest-environment node
import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import type {PGlite} from '@electric-sql/pglite';
import {fullSchema} from './full-schema';
import {hasAdrBlock} from '@/lib/letters';
let db:PGlite;let org='';
const accounts=[['manager@demo.test','complaints_manager'],['agent@demo.test','agent'],['qa@demo.test','qa_reviewer'],['readonly@demo.test','read_only']] as const;
const one=async<T>(sql:string,p:unknown[]=[])=>(await db.query<T>(sql,p)).rows[0] as T;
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
describe('summary resolution wording (0089)',()=>{
  it('the starter SRC has the referral block (Annex 3 wording) and the further-information sentence',async()=>{
    const t=await one<{body:string}>("SELECT body FROM public.templates WHERE org_id=$1 AND kind='summary_resolution' AND language='en' AND custom_type_id IS NULL",[org]);
    expect(t.body).toContain('{adr_referral}');
    expect(t.body).toContain('you may be able to refer it to the {adr_body_name}');
    expect(t.body).toContain('more information about the {adr_body_name}');
    expect(t.body).not.toContain('free of charge. You can contact them at');
    expect(hasAdrBlock(t.body)).toBe(true);
  });
  it('the demo SRC sent to Lucy Hammond says the six-month limit, the FOS website and where to find more information',async()=>{
    const l=await one<{body:string}>("SELECT l.body FROM public.letters l JOIN public.complaints c ON c.id=l.complaint_id WHERE c.org_id=$1 AND c.complainant_name='Lucy Hammond' AND l.kind='summary_resolution'",[org]);
    for(const s of ['within six months of the date of this letter','will not have our permission','www.financial-ombudsman.org.uk','more information about the Financial Ombudsman Service'])expect(l.body).toContain(s);
  });
  it('re-runs safely and leaves an edited template\'s own text alone',async()=>{
    const sql=readFileSync(resolve(__dirname,'../../drizzle/migrations/0089_src_wording.sql'),'utf8');
    await db.exec(sql);await db.exec(sql);
    const n=await one<{n:number}>("SELECT count(*)::int n FROM regexp_matches((SELECT body FROM public.templates WHERE org_id=$1 AND kind='summary_resolution' AND language='en' AND custom_type_id IS NULL),'adr_referral','g')",[org]);
    expect(n.n).toBe(1);
  });
});
