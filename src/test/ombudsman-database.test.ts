// Ombudsman cases (0086) on the full local schema with the demo firm (PGlite).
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
const tx=async(fn:()=>Promise<void>)=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK');await db.exec('RESET ROLE');}};

describe('Ombudsman cases (0086)',()=>{
  it('demo: FOS investigation, FSPO and Banco de España cases linked to escalations, and an early FOS referral',async()=>{
    const rows=(await db.query<{n:string;body:string;referral:string;stage:string;linked:boolean;status:string}>(`SELECT c.complainant_name n, o.body_name body, o.referral_type referral, o.stage, o.adr_case_id IS NOT NULL linked, c.status
      FROM public.ombudsman_cases o JOIN public.complaints c ON c.id=o.complaint_id WHERE o.org_id=$1`,[org])).rows.sort((a,b)=>a.n.localeCompare(b.n,'en'));
    expect(rows.map(r=>[r.n,r.referral,r.stage,r.linked,r.status])).toEqual([
      ['Emily Carter','ready','investigation',true,'escalated_to_adr'],['Javier Martín','ready','referred',true,'escalated_to_adr'],
      ['Orla Fitzgerald','ready','investigation',true,'escalated_to_adr'],['Ruth Ellison','premature','referred',false,'under_investigation']]);
    expect(rows.map(r=>r.body)).toEqual(['Financial Ombudsman Service','Banco de España – Departamento de Conducta de Entidades','Financial Services and Pensions Ombudsman','Financial Ombudsman Service']);
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.complaint_events e JOIN public.ombudsman_cases o ON o.complaint_id=e.complaint_id WHERE o.org_id=$1 AND e.kind='ombudsman_case'",[org])).n).toBeGreaterThanOrEqual(7);
  });
  it('enforces the rules and mirrors file dates into the escalation record',async()=>{
    await tx(async()=>{
      await as(await uid('manager@demo.test'));
      const o=await one<{id:string;adr:string;complaint:string}>("SELECT o.id, o.adr_case_id adr, o.complaint_id complaint FROM public.ombudsman_cases o JOIN public.complaints c ON c.id=o.complaint_id WHERE o.org_id=$1 AND c.complainant_name='Orla Fitzgerald'",[org]);
      await db.exec('SAVEPOINT a');
      await expect(db.query("UPDATE public.ombudsman_cases SET file_sent_on=public.firm_date(org_id,now()) WHERE id=$1",[o.id])).rejects.toThrow(/check/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await expect(db.query("UPDATE public.ombudsman_cases SET adr_case_id=NULL WHERE id=$1",[o.id])).rejects.toThrow(/Record the escalation/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await expect(db.query("UPDATE public.ombudsman_cases SET received_on=public.firm_date(org_id,now())+1 WHERE id=$1",[o.id])).rejects.toThrow(/between the complaint/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await expect(db.query("INSERT INTO public.ombudsman_cases(org_id,complaint_id,body_name,reference,received_on,referral_type) SELECT org_id,complaint_id,'x',reference,received_on,'ready' FROM public.ombudsman_cases WHERE id=$1",[o.id])).rejects.toThrow(/duplicate|unique/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await db.query("UPDATE public.ombudsman_cases SET file_sha256=$2, file_items=4 WHERE id=$1",[o.id,'b'.repeat(64)]);
      const built=await one<{by:string|null;at:string|null}>('SELECT file_built_by by, file_built_at at FROM public.ombudsman_cases WHERE id=$1',[o.id]);
      expect(built.by).toBe(await uid('manager@demo.test'));expect(built.at).not.toBeNull();
      await db.query("UPDATE public.ombudsman_cases SET file_due=public.firm_date(org_id,now())+5, file_sent_on=public.firm_date(org_id,now()) WHERE id=$1",[o.id]);
      expect(await one('SELECT firm_response_due=public.firm_date(org_id,now())+5 due, firm_response_sent_on=public.firm_date(org_id,now()) sent FROM public.adr_cases WHERE id=$1',[o.adr])).toEqual({due:true,sent:true});
      await db.exec('SAVEPOINT b');
      await expect(db.query("UPDATE public.ombudsman_cases SET file_sha256=$2 WHERE id=$1",[o.id,'c'.repeat(64)])).rejects.toThrow(/already sent/);
      await db.exec('ROLLBACK TO SAVEPOINT b');
      await db.query("UPDATE public.ombudsman_cases SET stage='closed', closed_on=public.firm_date(org_id,now()) WHERE id=$1",[o.id]);
      await expect(db.query("UPDATE public.ombudsman_cases SET position_summary='x' WHERE id=$1",[o.id])).rejects.toThrow(/closed/);
    });
  });
  it('the escalation needs a final response; an early referral stays unlinked until then',async()=>{
    await tx(async()=>{
      await as(await uid('manager@demo.test'));
      const o=await one<{id:string}>("SELECT o.id FROM public.ombudsman_cases o JOIN public.complaints c ON c.id=o.complaint_id WHERE o.org_id=$1 AND c.complainant_name='Ruth Ellison'",[org]);
      await expect(db.query('SELECT public.ombudsman_record_escalation($1,$2)',[org,o.id])).rejects.toThrow(/final response/);
    });
  });
  it('only the handler, Team Leads and Org Admins write; Compliance reads',async()=>{
    await tx(async()=>{
      await db.exec('GRANT USAGE ON SCHEMA auth TO authenticated');
      await as(await uid('readonly@demo.test'));await db.exec('SET ROLE authenticated');
      expect((await one<{n:number}>('SELECT count(*)::int n FROM public.ombudsman_cases')).n).toBe(4);
      const r=await db.query("UPDATE public.ombudsman_cases SET position_summary='x'");
      expect(r.affectedRows).toBe(0);
      await db.exec('RESET ROLE');
    });
  });
  it('re-runs safely',async()=>{
    const sql=readFileSync(resolve(__dirname,'../../drizzle/migrations/0086_ombudsman_cases.sql'),'utf8');
    await db.exec(sql);await db.exec(sql);
    expect((await one<{n:number}>(`SELECT count(*)::int n FROM regexp_matches(pg_get_functiondef('public.demo_seed()'::regprocedure),'Ombudsman cases: intake, triage','g')`)).n).toBe(1);
  });
});
