// Acknowledgement content checks (0071) on the full local schema with the demo firm (PGlite).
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
const caseOf=async(name:string)=>(await one<{id:string}>('SELECT id FROM public.complaints WHERE org_id=$1 AND complainant_name=$2',[org,name])).id;
const ack=(id:string,body:string)=>db.query("INSERT INTO public.letters(org_id,complaint_id,kind,language,subject,body) VALUES($1,$2,'acknowledgement','en','Your complaint',$3)",[org,id,body]);
const URL='https://northwind-payments.example/complaints';

describe('acknowledgement content (0071)',()=>{
  it('demo: the firm has a procedure link; acknowledgements link to it and Irish ones name the FSPO',async()=>{
    expect(await one('SELECT complaints_procedure_url u FROM public.organisations WHERE id=$1',[org])).toEqual({u:URL});
    const rows=(await db.query<{cc:string;b:string}>("SELECT c.country_code cc,l.body b FROM public.letters l JOIN public.complaints c ON c.id=l.complaint_id WHERE l.org_id=$1 AND l.kind='acknowledgement'",[org])).rows;
    expect(rows.length).toBeGreaterThan(20);
    for(const r of rows)expect(r.b).toContain(URL);
    for(const r of rows.filter(r=>r.cc==='IE'))expect(r.b).toContain('Financial Services and Pensions Ombudsman');
    const t=await one<{b:string}>("SELECT body b FROM public.templates WHERE org_id=$1 AND kind='acknowledgement' AND language='en'",[org]);
    expect(t.b).toContain('{complaints_procedure_url}');
    expect(t.b).toContain('{adr_body_name}');
  });
  it('refuses a UK, Irish or French acknowledgement without the procedure link, and an Irish one without the ombudsman',async()=>{
    const agent=await uid('agent@demo.test');
    await tx(async()=>{
      await as(agent);
      const gb=await caseOf('Oliver Bennett'),ie=await caseOf('Eoin Walsh'),pl=await caseOf('Tomasz Kamiński'),unreg=await caseOf('Gráinne Nolan');
      await db.exec('SAVEPOINT a');
      await expect(ack(gb,'We received your complaint.')).rejects.toThrow(/complaints procedure/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await expect(ack(ie,`We received it. See ${URL}.`)).rejects.toThrow(/Irish acknowledgement/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await ack(gb,`We received it. See ${URL.toUpperCase()}.`);
      await ack(ie,`We received it. See ${URL}. You can go to the Financial Services and Pensions Ombudsman.`);
      await ack(unreg,`We received it. See ${URL}.`); // unregulated: no ombudsman route
      await ack(pl,'Otrzymaliśmy reklamację.'); // no Polish rule
      // A firm without a link is not blocked by the database (the app still lists the gap).
      await db.query('UPDATE public.organisations SET complaints_procedure_url=NULL WHERE id=$1',[org]);
      await ack(gb,'We received your complaint.');
      await expect(db.query("UPDATE public.organisations SET complaints_procedure_url='not a link' WHERE id=$1",[org])).rejects.toThrow(/procedure_url_check/);
    });
  });
  it('re-runs safely',async()=>{
    const sql=readFileSync(resolve(__dirname,'../../drizzle/migrations/0071_ack_rules.sql'),'utf8');
    await db.exec(sql);await db.exec(sql);
    for(const [fn,text] of [['letters_guard()','must link to the firm'],['demo_seed()','Complaints procedure page \\(acknowledgement'],['seed_templates(uuid)','You can read how we handle complaints']] as const)
      expect((await one<{n:number}>(`SELECT count(*)::int n FROM regexp_matches(pg_get_functiondef('public.${fn}'::regprocedure),$1,'g')`,[text])).n).toBe(1);
  });
});
