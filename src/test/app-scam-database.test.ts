// UK APP scam reimbursement claims (0094), checked in PGlite.
// @vitest-environment node
import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import type {PGlite} from '@electric-sql/pglite';
import {fullSchema} from './full-schema';
let db:PGlite; let org='';
const one=async<T,>(sql:string,p:unknown[]=[])=>(await db.query<T>(sql,p)).rows[0] as T;
beforeAll(async()=>{
  db=await fullSchema();
  for(const [email,role] of [['manager@demo.test','complaints_manager'],['agent@demo.test','agent'],['qa@demo.test','qa_reviewer'],['readonly@demo.test','read_only']]){
    await db.query('INSERT INTO public.signup_allowlist(email) VALUES($1)',[email]);
    await db.query('INSERT INTO auth.users(email,email_confirmed_at) VALUES($1,now())',[email]);
    await db.query('INSERT INTO public.demo_accounts(email,role) VALUES($1,$2)',[email,role]);
  }
  await db.query('SELECT public.demo_reset_if_stale()');
  org=(await one<{org_id:string}>('SELECT org_id FROM public.demo_state')).org_id;
},240000);
afterAll(async()=>{await db.close();});
describe('APP scam claims (0094)',()=>{
  it('the demo claim is reimbursed in full with no excess, half owed by the receiving firm, and dated with the case',async()=>{
    const r=await one<{d:string;amt:string;contrib:string;excess:string;late:boolean;ev:number;stale:number}>(`SELECT a.decision d,a.reimbursed_amount::text amt,a.contribution_due::text contrib,a.excess::text excess,a.decided_on>a.final_due late,
      (SELECT count(*)::int FROM public.complaint_events e WHERE e.complaint_id=a.complaint_id AND e.kind='app_claim') ev,
      (SELECT count(*)::int FROM public.complaint_events e JOIN public.organisations o ON o.id=e.org_id WHERE e.complaint_id=a.complaint_id AND e.kind='app_claim' AND e.created_at>=o.created_at) stale
      FROM public.app_scam_claims a JOIN public.complaints c ON c.id=a.complaint_id WHERE a.org_id=$1 AND c.complainant_name='Emily Carter'`,[org]);
    expect(r).toEqual({d:'reimbursed',amt:'4800.00',contrib:'2400.00',excess:'0.00',late:false,ev:2,stale:0});
  });
  it('enforces the rules',async()=>{
    await db.exec('BEGIN');
    try{
      const c=await one<{id:string}>("SELECT id FROM public.complaints WHERE org_id=$1 AND country_code='GB' AND status<>'closed' AND NOT vulnerable AND id NOT IN (SELECT complaint_id FROM public.app_scam_claims) ORDER BY reference LIMIT 1",[org]);
      const v=await one<{id:string}>("SELECT a.id FROM public.app_scam_claims a WHERE a.org_id=$1",[org]);
      // 20 days, not 10: with UK bank holidays (Christmas, Easter) 5 business days can take longer than 10 calendar days.
      const ins=(extra='',vals='')=>db.query(`INSERT INTO public.app_scam_claims(org_id,complaint_id,claimed_on,last_payment_on,amount_lost,excess${extra}) VALUES($1,$2,current_date-20,current_date-21,90000,100${vals}) RETURNING id, due_on, final_due`,[org,c.id]);
      await db.exec('SAVEPOINT a');
      await expect(db.query("UPDATE public.app_scam_claims SET excess=50 WHERE id=$1",[v.id])).rejects.toThrow(/recorded|vulnerable/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      const row=(await ins()).rows[0] as {id:string;due_on:string;final_due:string};
      expect(row.final_due>row.due_on).toBe(true);
      await db.exec('SAVEPOINT b');
      await expect(db.query("UPDATE public.app_scam_claims SET decision='reimbursed', decided_on=current_date WHERE id=$1 AND due_on<current_date",[row.id])).rejects.toThrow(/stopped/);
      await db.exec('ROLLBACK TO SAVEPOINT b');
      await db.query("UPDATE public.app_scam_claims SET clock_stopped=true, stop_reason='Waiting for the receiving bank.', decision='reimbursed', decided_on=current_date WHERE id=$1",[row.id]);
      expect(await one('SELECT reimbursed_amount::text r, contribution_due::text c FROM public.app_scam_claims WHERE id=$1',[row.id])).toEqual({r:'84900.00',c:'42450.00'});
      await db.exec('SAVEPOINT c');
      await expect(db.query("UPDATE public.app_scam_claims SET decision='rejected' WHERE id=$1",[row.id])).rejects.toThrow(/recorded/);
      await db.exec('ROLLBACK TO SAVEPOINT c');
      const ie=await one<{id:string}>("SELECT id FROM public.complaints WHERE org_id=$1 AND country_code='IE' AND status<>'closed' LIMIT 1",[org]);
      await expect(db.query('INSERT INTO public.app_scam_claims(org_id,complaint_id,claimed_on,last_payment_on,amount_lost) VALUES($1,$2,current_date,current_date,10)',[org,ie.id])).rejects.toThrow(/UK customers only/);
    }finally{await db.exec('ROLLBACK');}
  });
  it('re-running 0094 adds nothing',async()=>{
    const n=(await one<{n:number}>('SELECT count(*)::int n FROM public.app_scam_claims')).n;
    await db.exec(readFileSync(resolve('drizzle/migrations/0094_app_scam_claims.sql'),'utf8'));
    expect((await one<{n:number}>('SELECT count(*)::int n FROM public.app_scam_claims')).n).toBe(n);
  });
});
