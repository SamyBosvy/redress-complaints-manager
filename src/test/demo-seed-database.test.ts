// Runs every repository migration in local PostgreSQL (PGlite), then seeds the
// demo firm through the app's real triggers. Never touches the hosted database.
// @vitest-environment node
import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import type {PGlite} from '@electric-sql/pglite';
import {fullSchema,migrationFiles} from './full-schema';
import {publicHolidays} from '@/lib/public-holidays';
let db:PGlite;
const accounts=[['manager@demo.test','complaints_manager'],['agent@demo.test','agent'],['qa@demo.test','qa_reviewer'],['readonly@demo.test','read_only']] as const;
const one=async<T>(sql:string,p:unknown[]=[])=>(await db.query<T>(sql,p)).rows[0] as T;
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
describe('demo seed (0047)',()=>{
  it('creates one fictional firm with the four demo members and no Org Admin',async()=>{
    expect((await one<{n:string}>('SELECT legal_name n FROM public.organisations WHERE id=$1',[org])).n).toContain('Northwind');
    const m=(await db.query<{role:string}>('SELECT role::text FROM public.org_members WHERE org_id=$1 AND active ORDER BY role',[org])).rows.map(r=>r.role);
    expect(m.sort()).toEqual(['agent','complaints_manager','qa_reviewer','read_only']);
    expect((await one<{q:number;c:boolean}>('SELECT qa_sample_pct q,copilot_enabled c FROM public.organisations WHERE id=$1',[org]))).toEqual({q:10,c:true});
  });
  it('seeds 44 complaints across every state (40 + fast-resolution 0070 + 8-week 0072 + Irish update 0074 + French postmark 0076 examples)',async()=>{
    const rows=(await db.query<{status:string;n:number}>('SELECT status::text,count(*)::int n FROM public.complaints WHERE org_id=$1 GROUP BY 1',[org])).rows;
    const by=Object.fromEntries(rows.map(r=>[r.status,r.n]));
    expect(Object.values(by).reduce((a,b)=>a+b,0)).toBe(44);
    for(const s of ['received','acknowledged','under_investigation','holding_response_sent','pending_qa','final_response_sent','closed','escalated_to_adr'])expect(by[s]??0).toBeGreaterThan(0);
  });
  it('serves the UK too: FOS, England & Wales holidays, five UK customers (0067)',async()=>{
    expect(await one("SELECT adr_name FROM public.org_countries WHERE org_id=$1 AND country_code='GB'",[org])).toEqual({adr_name:'Financial Ombudsman Service'});
    const want=[...await publicHolidays('GB',2026),...await publicHolidays('GB',2027)].filter(h=>h.date>='2026-08-01'&&h.date<='2027-12-31').map(h=>h.date);
    expect((await db.query<{d:string}>("SELECT holiday_date::text d FROM public.holidays WHERE org_id=$1 AND country_code='GB' ORDER BY 1",[org])).rows.map(r=>r.d)).toEqual(want);
    expect((await db.query<{n:string}>("SELECT complainant_name n FROM public.complaints WHERE org_id=$1 AND country_code='GB' ORDER BY 1",[org])).rows.map(r=>r.n)).toEqual(['Charlotte Evans','Emily Carter','Harry Collins','James Whitfield','Lucy Hammond','Oliver Bennett','Ruth Ellison']);
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.complaints WHERE org_id=$1",[org])).n).toBe(44);
    expect(await one("SELECT redress_currency c FROM public.complaints WHERE org_id=$1 AND complainant_name='Harry Collins'",[org])).toEqual({c:'GBP'});
    const sql=readFileSync(resolve(__dirname,'../../drizzle/migrations/0067_demo_uk.sql'),'utf8');
    await db.exec(sql);await db.exec(sql);
    expect((await db.query<{n:number}>("SELECT count(*)::int n FROM regexp_matches(pg_get_functiondef('public.demo_seed()'::regprocedure),'Financial Ombudsman Service','g')")).rows[0]!.n).toBe(5); // 1 from 0067, 4 in the fast-resolution letter (0070, fuller DISP 1.5.4R wording from 0089)
  });
  it('records complaints about how the firm handled vulnerability, only through Edit details (0068)',async()=>{
    expect((await db.query<{n:string}>("SELECT complainant_name n FROM public.complaints WHERE org_id=$1 AND vulnerability_failure",[org])).rows).toEqual([{n:'Lotte Bakker'}]);
    const c=await one<{id:string}>("SELECT id FROM public.complaints WHERE org_id=$1 AND complainant_name='Lotte Bakker'",[org]);
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.complaint_events WHERE complaint_id=$1 AND kind='details_edited' AND detail->'changes' ? 'vulnerability_failure'",[c.id])).n).toBe(1);
    const lead=(await one<{id:string}>("SELECT id FROM auth.users WHERE email='manager@demo.test'")).id;
    await db.exec('BEGIN');
    try{
      await db.query("SELECT set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub:lead,role:'authenticated'})]);
      await db.exec('SAVEPOINT a');
      await expect(db.query('UPDATE public.complaints SET vulnerability_failure=false WHERE id=$1',[c.id])).rejects.toThrow(/Edit details/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await db.query("SELECT public.edit_complaint_details($1,$2,'{\"vulnerability_failure\": false}'::jsonb,'Reviewed: the delay was not about her needs.')",[org,c.id]);
      expect(await one('SELECT vulnerability_failure f FROM public.complaints WHERE id=$1',[c.id])).toEqual({f:false});
    }finally{await db.exec('ROLLBACK');}
    const sql=readFileSync(resolve(__dirname,'../../drizzle/migrations/0068_vulnerability_failure.sql'),'utf8');
    await db.exec(sql);await db.exec(sql);
    expect((await db.query<{n:number}>("SELECT count(*)::int n FROM regexp_matches(pg_get_functiondef('public.edit_complaint_details(uuid,uuid,jsonb,text)'::regprocedure),'vulnerability_failure','g')")).rows[0]!.n).toBe(3);
  });
  it('always has two overdue acknowledgements, whatever the weekday (0055)',async()=>{
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.complaints WHERE org_id=$1 AND status='received' AND ack_due<public.firm_date(org_id,now())",[org])).n).toBe(2);
  });
  it('includes Ireland\'s 28 Dec 2026 substitute holiday (0056)',async()=>{
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.holidays WHERE org_id=$1 AND country_code='IE' AND holiday_date='2026-12-28'",[org])).n).toBe(1);
  });
  it('has every IE, FR, PL, NL and ES public holiday from 1 Aug 2026 (0087) to 31 Dec 2027, the same list the app loads (0057)',async()=>{
    for(const cc of ['IE','FR','PL','NL','ES']){
      const want=[...(await publicHolidays(cc,2026)),...(await publicHolidays(cc,2027))].map(h=>h.date).filter(d=>d>='2026-08-01').sort();
      const got=(await db.query<{d:string}>("SELECT holiday_date::text d FROM public.holidays WHERE org_id=$1 AND country_code=$2 ORDER BY 1",[org,cc])).rows.map(r=>r.d);
      expect(got,cc).toEqual(want);
    }
  });
  it('adds the 2027 dates to the current demo firm and re-runs safely (0057)',async()=>{
    await db.query("DELETE FROM public.holidays WHERE org_id=$1 AND holiday_date>'2027-04-01'",[org]);
    const sql=readFileSync(resolve(__dirname,'../../drizzle/migrations/0057_demo_seed_holidays_2027.sql'),'utf8');
    await db.exec(sql);await db.exec(sql);
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.holidays WHERE org_id=$1 AND country_code='IE' AND holiday_date='2027-05-03'",[org])).n).toBe(1);
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.holidays WHERE org_id=$1 AND holiday_date>'2027-04-01'",[org])).n).toBe(32);
  });
  it('gives the demo firm fictional identity details for the letter footer (0058)',async()=>{
    expect(await one("SELECT registered_office,company_number,regulator,regulator_reference FROM public.organisations WHERE id=$1",[org])).toEqual({registered_office:'2 Example Quay, Dublin 1, Ireland',company_number:'DEMO-000000',regulator:'Central Bank of Ireland',regulator_reference:'DEMO-C00000'});
    const sql=readFileSync(resolve(__dirname,'../../drizzle/migrations/0058_firm_identity.sql'),'utf8');
    await db.exec(sql);await db.exec(sql);
    await expect(db.query("UPDATE public.organisations SET company_number=repeat('9',51) WHERE id=$1",[org])).rejects.toThrow(/Invalid organisation settings/);
    await expect(db.query("UPDATE public.organisations SET registered_office=repeat('x',501) WHERE id=$1",[org])).rejects.toThrow(/Invalid organisation settings/);
  });
  it('erases a closed case whose final letter had a QA review, keeps the review, and skips legal holds (0060)',async()=>{
    // Runs in a transaction that is rolled back, so later tests see the untouched seed.
    await db.exec('BEGIN');
    try{
    const pick=await one<{c:string}>("SELECT q.complaint_id c FROM public.qa_reviews q WHERE q.org_id=$1 AND q.letter_id IS NOT NULL ORDER BY q.complaint_id LIMIT 1",[org]);
    expect(pick?.c).toBeTruthy();
    const held=await one<{c:string}>("SELECT id c FROM public.complaints WHERE org_id=$1 AND status='closed' AND id<>$2 ORDER BY reference LIMIT 1",[org,pick.c]);
    // Not claimed for erasure: the review's letter link stays locked.
    await db.exec('SAVEPOINT locked');
    await expect(db.query("UPDATE public.qa_reviews SET letter_id=NULL WHERE complaint_id=$1",[pick.c])).rejects.toThrow(/Review identity cannot change/);
    await db.exec('ROLLBACK TO SAVEPOINT locked');
    await db.exec('ALTER TABLE public.complaints DISABLE TRIGGER USER');
    await db.query("UPDATE public.complaints SET status='closed', closed_at=now()-interval '10 years' WHERE id=$1",[pick.c]);
    await db.query("UPDATE public.complaints SET closed_at=now()-interval '10 years', legal_hold=true WHERE id=$1",[held.c]);
    await db.exec('ALTER TABLE public.complaints ENABLE TRIGGER USER');
    expect((await db.query('SELECT org_id FROM public.privacy_retention_candidates()')).rows).toEqual([{org_id:org}]);
    await db.query('SELECT public.privacy_claim_case($1,$2,true)',[org,pick.c]);
    await db.query("SELECT public.privacy_anonymise_case($1,$2,'Configured working-record retention period elapsed; historical audit retained.',$1,true)",[org,pick.c]);
    expect(await one("SELECT complainant_name n,complainant_email e,anonymised_at IS NOT NULL a FROM public.complaints WHERE id=$1",[pick.c])).toEqual({n:'Anonymised complainant',e:null,a:true});
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.letters WHERE complaint_id=$1",[pick.c])).n).toBe(0);
    expect((await one<{n:number;l:number}>("SELECT count(*)::int n,count(letter_id)::int l FROM public.qa_reviews WHERE complaint_id=$1",[pick.c]))).toEqual({n:(await one<{n:number}>("SELECT count(*)::int n FROM public.qa_reviews WHERE complaint_id=$1",[pick.c])).n,l:0});
    expect(await one("SELECT anonymised_at IS NULL kept FROM public.complaints WHERE id=$1",[held.c])).toEqual({kept:true});
    expect((await db.query('SELECT org_id FROM public.privacy_retention_candidates()')).rows).toEqual([]);
    const sql=readFileSync(resolve(__dirname,'../../drizzle/migrations/0060_erasure_detaches_qa_letter.sql'),'utf8');
    await db.exec(sql);await db.exec(sql);
    }finally{await db.exec('ROLLBACK');}
  });
  it('lets Compliance (read-only) add a note and tag the team, but change nothing else (0061)',async()=>{
    const uid=async(email:string)=>(await one<{id:string}>('SELECT id FROM auth.users WHERE email=$1',[email])).id;
    const ro=await uid('readonly@demo.test'), lead=await uid('manager@demo.test'), qa=await uid('qa@demo.test');
    const c=await one<{id:string;summary:string;status:string}>("SELECT id,summary,status::text FROM public.complaints WHERE org_id=$1 AND status='under_investigation' ORDER BY reference LIMIT 1",[org]);
    // In a rolled-back transaction so the note and its notifications don't leak into later tests.
    await db.exec('BEGIN');
    try{
      await db.exec('GRANT USAGE ON SCHEMA auth TO authenticated; GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO authenticated');
      await db.query("SELECT set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub:ro,role:'authenticated'})]);
      await db.exec('SET LOCAL ROLE authenticated');
      const e=await one<{id:string}>("SELECT public.add_note_with_mentions($1,'Please check the timeline before closing.',$2::uuid[]) id",[c.id,[lead,qa]]);
      expect(e.id).toBeTruthy();
      expect((await db.query("UPDATE public.complaints SET summary='changed', status='closed' WHERE id=$1",[c.id])).affectedRows??0).toBe(0);
      await db.exec('RESET ROLE');
      expect(await one("SELECT summary,status::text status FROM public.complaints WHERE id=$1",[c.id])).toEqual({summary:c.summary,status:c.status});
      expect((await one<{n:number}>("SELECT count(*)::int n FROM public.note_mentions WHERE complaint_id=$1 AND mentioned_by=$2",[c.id,ro])).n).toBe(2);
    }finally{await db.exec('ROLLBACK');}
    const sql=readFileSync(resolve(__dirname,'../../drizzle/migrations/0061_compliance_notes.sql'),'utf8');
    await db.exec(sql);await db.exec(sql);
  });
  it('covers Spain: Banco de España, one-month extended deadline, Spanish letters (0062)',async()=>{
    expect(await one("SELECT adr_name FROM public.org_countries WHERE org_id=$1 AND country_code='ES'",[org])).toEqual({adr_name:'Banco de España – Departamento de Conducta de Entidades'});
    const es=(await db.query<{r:string;e:string;f:string}>("SELECT to_char(received_at AT TIME ZONE 'Europe/Dublin','YYYY-MM-DD') r, extended_due::text e, final_due::text f FROM public.complaints WHERE org_id=$1 AND country_code='ES' ORDER BY reference",[org])).rows;
    expect(es).toHaveLength(3);
    for(const c of es){const d=new Date(c.r+'T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+1);expect(c.e).toBe(d.toISOString().slice(0,10));expect(c.f<c.e).toBe(true);}
    // Other countries keep 35 business days.
    const ie=await one<{e:string;f:string}>("SELECT extended_due::text e, final_due::text f FROM public.complaints WHERE org_id=$1 AND country_code='IE' ORDER BY reference LIMIT 1",[org]);
    expect((await one<{d:string}>("SELECT public.add_business_days($1,'IE',(SELECT firm_date($1,received_at) FROM public.complaints WHERE org_id=$1 AND country_code='IE' ORDER BY reference LIMIT 1),35)::text d",[org])).d).toBe(ie.e);
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.templates WHERE org_id=$1 AND language='es'",[org])).n).toBe(7);
    expect((await one<{b:string}>("SELECT body b FROM public.templates WHERE org_id=$1 AND language='es' AND kind='final_not_upheld'",[org])).b).toContain('ante {adr_body_name}');
    await expect(db.query("UPDATE public.rule_sets SET extended_days=13 WHERE org_id=$1 AND extended_unit='calendar_months'",[org])).rejects.toThrow(/rule_sets_extended_unit_check/);
    const sql=readFileSync(resolve(__dirname,'../../drizzle/migrations/0062_spain.sql'),'utf8');
    await db.exec(sql);await db.exec(sql);
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.rule_set_assignments WHERE org_id=$1 AND country_code='ES'",[org])).n).toBe(2); // all products + "other" (0072)
  });
  it('gives the demo firm a 3-day internal target and refuses silly values (0063)',async()=>{
    expect((await one<{n:number}>('SELECT internal_target_days n FROM public.organisations WHERE id=$1',[org])).n).toBe(3);
    await expect(db.query('UPDATE public.organisations SET internal_target_days=31 WHERE id=$1',[org])).rejects.toThrow(/internal_target_days_check/);
    const sql=readFileSync(resolve(__dirname,'../../drizzle/migrations/0063_internal_target.sql'),'utf8');
    await db.exec(sql);await db.exec(sql);
    expect((await db.query<{n:number}>("SELECT count(*)::int n FROM regexp_matches(pg_get_functiondef('public.demo_seed()'::regprocedure),'internal_target_days','g')")).rows[0]!.n).toBe(1);
  });
  it('puts each case on its intended calendar day, even just after midnight (0064)',async()=>{
    const bad=await one<{n:number}>("SELECT count(*)::int n FROM public.complaints c WHERE c.org_id=$1 AND c.received_at>now()",[org]);
    expect(bad.n).toBe(0);
    const sql=readFileSync(resolve(__dirname,'../../drizzle/migrations/0064_demo_seed_received_dates.sql'),'utf8');
    await db.exec(sql);await db.exec(sql);
  });
  it('keeps the case history in the past and in order',async()=>{
    expect((await one<{n:number}>('SELECT count(*)::int n FROM public.complaint_events WHERE org_id=$1 AND created_at>now()',[org])).n).toBe(0);
    expect((await one<{n:number}>('SELECT count(*)::int n FROM public.letters WHERE org_id=$1 AND sent_at>now()',[org])).n).toBe(0);
    expect((await one<{n:number}>(`SELECT count(*)::int n FROM public.complaints c WHERE org_id=$1 AND EXISTS(SELECT 1 FROM public.letters l WHERE l.complaint_id=c.id AND l.sent_at<c.received_at)`,[org])).n).toBe(0);
  });
  it('shows four-eyes QA, ADR, vulnerability and AI triage examples',async()=>{
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.qa_reviews WHERE org_id=$1 AND kind='approval' AND status='pending'",[org])).n).toBeGreaterThanOrEqual(3);
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.qa_reviews WHERE org_id=$1 AND status='returned'",[org])).n).toBe(1);
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.qa_reviews q JOIN public.letters l ON l.id=q.letter_id WHERE q.org_id=$1 AND q.status='approved' AND q.reviewer=l.sent_by",[org])).n).toBe(0);
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.adr_cases WHERE org_id=$1",[org])).n).toBe(4); // 2 from 0047 + Orla Fitzgerald and Javier Martín escalated by the ombudsman cases (0086)
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.complaints WHERE org_id=$1 AND vulnerable",[org])).n).toBe(4); // 3 + Emily Carter (UK, 0077)
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.complaint_triage WHERE org_id=$1 AND ai_status='ok' AND created_at<now()-interval '24 hours'",[org])).n).toBe(3);
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.complaints WHERE org_id=$1 AND status='closed' AND root_cause_id IS NULL",[org])).n).toBe(0);
  });
  it('leaves only actionable notifications unread',async()=>{
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.notifications n JOIN public.complaints c ON c.id=n.complaint_id WHERE n.org_id=$1 AND n.read_at IS NULL AND c.status<>'pending_qa' AND n.kind<>'customer_message'",[org])).n).toBe(0); // the portal message (0079) is actionable
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.notifications WHERE org_id=$1 AND read_at IS NULL",[org])).n).toBeGreaterThan(0);
  });
  it('flags the demo firm public form only (0049)',async()=>{
    const form=(await one<{id:string}>('SELECT id FROM public.public_complaint_forms WHERE org_id=$1',[org])).id;
    expect((await one<{d:boolean}>('SELECT public.is_demo_form($1) d',[form])).d).toBe(true);
    const other=(await one<{id:string}>("INSERT INTO public.organisations(legal_name,created_by) VALUES('Real firm',gen_random_uuid()) RETURNING id")).id;
    const otherForm=(await one<{id:string}>('SELECT id FROM public.public_complaint_forms WHERE org_id=$1',[other])).id;
    expect((await one<{d:boolean}>('SELECT public.is_demo_form($1) d',[otherForm])).d).toBe(false);
    expect((await one<{a:boolean;s:boolean}>("SELECT has_function_privilege('anon','public.is_demo_form(uuid)','EXECUTE') a, has_function_privilege('service_role','public.is_demo_form(uuid)','EXECUTE') s"))).toEqual({a:false,s:true});
  });
  it('restores the caller identity afterwards',async()=>{
    expect((await one<{c:string|null}>("SELECT nullif(current_setting('request.jwt.claims',true),'') c")).c).toBeNull();
  });
  it('builds a fresh firm on the next stale reset',async()=>{
    // The Spain test above re-ran 0062, which put back its own demo_seed; re-apply the later patches first.
    // 0100 only adds a lookup function with a plain CREATE (nothing to do with the demo seed), so it is not re-run.
    for(const f of migrationFiles().filter(f=>f>'0062'&&!f.startsWith('0100_')))await db.exec(readFileSync(resolve(__dirname,'../../drizzle/migrations/'+f),'utf8'));
    await db.exec("UPDATE public.demo_state SET reset_at=now()-interval '25 hours'");
    await db.query('SELECT public.demo_reset_if_stale()');
    const next=(await one<{org_id:string}>('SELECT org_id FROM public.demo_state')).org_id;
    expect(next).not.toBe(org);
    expect((await one<{n:number}>('SELECT count(*)::int n FROM public.complaints WHERE org_id=$1',[next])).n).toBe(44);
    expect((await one<{n:number}>('SELECT count(*)::int n FROM public.org_members WHERE org_id=$1 AND active',[org])).n).toBe(0);
  });
});
