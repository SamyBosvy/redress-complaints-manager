// Payment disputes (0081) on the full local schema with the demo firm (PGlite).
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

describe('Payment disputes (0081)',()=>{
  it('demo: refund on time, refund overdue, refund withheld, two chargebacks',async()=>{
    const rows=(await db.query<{n:string;kind:string;on_time:boolean|null;withheld:boolean;status:string|null}>(`SELECT c.complainant_name n, d.kind, (d.refunded_on <= d.refund_due) on_time, d.withheld, d.status
      FROM public.payment_disputes d JOIN public.complaints c ON c.id=d.complaint_id WHERE d.org_id=$1 ORDER BY d.created_at, d.id`,[org])).rows;
    expect(rows.sort((a,b)=>a.n.localeCompare(b.n,'en')).map(r=>[r.n,r.kind,r.on_time,r.withheld,r.status])).toEqual([
      ['Antoine Dubois','unauthorised',null,true,null],['Bram van Dijk','chargeback',null,false,'open'],['Élodie Bernard','chargeback',null,false,'lost'],
      ['Orla Fitzgerald','unauthorised',true,false,null],['Piotr Zieliński','unauthorised',null,false,null]]);
  });
  it('the refund is due at the end of the next business day on the country calendar',async()=>{
    const r=await one<{ok:boolean}>(`SELECT d.refund_due = public.add_business_days(d.org_id, c.country_code, d.notified_on, 1) ok FROM public.payment_disputes d JOIN public.complaints c ON c.id=d.complaint_id WHERE d.org_id=$1 AND c.complainant_name='Piotr Zieliński'`,[org]);
    expect(r.ok).toBe(true);
  });
  it('enforces the rules; only the handler, Team Leads and Org Admins write; one unauthorised record per complaint',async()=>{
    await tx(async()=>{
      await as(await uid('manager@demo.test'));
      const id=(await one<{id:string}>("SELECT id FROM public.complaints WHERE org_id=$1 AND complainant_name='Orla Fitzgerald'",[org])).id;
      await db.exec('SAVEPOINT a');
      await expect(db.query("INSERT INTO public.payment_disputes(org_id,complaint_id,kind,notified_on) VALUES($1,$2,'unauthorised',current_date)",[org,id])).rejects.toThrow(/duplicate|unique/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await expect(db.query("UPDATE public.payment_disputes SET withheld=true WHERE complaint_id=$1",[id])).rejects.toThrow(/check/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await expect(db.query("UPDATE public.payment_disputes SET notified_on=notified_on-1 WHERE complaint_id=$1",[id])).rejects.toThrow(/notification date cannot change/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await expect(db.query("INSERT INTO public.payment_disputes(org_id,complaint_id,kind,scheme,raised_on,status) VALUES($1,$2,'chargeback','visa',current_date,'won')",[org,id])).rejects.toThrow(/check/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      const closed=(await one<{id:string}>("SELECT id FROM public.complaints WHERE org_id=$1 AND status='closed' LIMIT 1",[org])).id;
      await expect(db.query("INSERT INTO public.payment_disputes(org_id,complaint_id,kind,scheme,raised_on,status) VALUES($1,$2,'chargeback','visa',current_date,'open')",[org,closed])).rejects.toThrow(/read-only/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      const n=(await one<{n:number}>("SELECT count(*)::int n FROM public.complaint_events WHERE complaint_id=$1 AND kind='payment_dispute'",[id])).n;
      await db.query("INSERT INTO public.payment_disputes(org_id,complaint_id,kind,scheme,raised_on,status) VALUES($1,$2,'chargeback','mastercard',current_date,'open')",[org,id]);
      expect((await one<{n:number}>("SELECT count(*)::int n FROM public.complaint_events WHERE complaint_id=$1 AND kind='payment_dispute'",[id])).n).toBe(n+1);
    });
  });
  it('re-runs safely',async()=>{
    const sql=readFileSync(resolve(__dirname,'../../drizzle/migrations/0081_payment_disputes.sql'),'utf8');
    await db.exec(sql);await db.exec(sql);
    expect((await one<{n:number}>(`SELECT count(*)::int n FROM regexp_matches(pg_get_functiondef('public.demo_seed()'::regprocedure),'Payment disputes: unauthorised refunds','g')`)).n).toBe(1);
  });
});
