// Remediation (0080) on the full local schema with the demo firm (PGlite).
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

describe('Remediation (0080)',()=>{
  it('demo: one approved programme in progress with complainants and non-complainants',async()=>{
    const p=await one<{id:string;status:string;approved:boolean}>("SELECT id,status,approved_at IS NOT NULL approved FROM public.remediation_programmes WHERE org_id=$1",[org]);
    expect([p.status,p.approved]).toEqual(['in_progress',true]);
    const rows=(await db.query<{s:string;c:boolean}>("SELECT status s, complained c FROM public.remediation_customers WHERE programme_id=$1 ORDER BY customer_name",[p.id])).rows;
    expect(rows).toEqual([{s:'unable_to_contact',c:false},{s:'contacted',c:true},{s:'identified',c:false},{s:'paid',c:false}]);
  });
  it('enforces approval, reasons, contact attempts and completion; agents cannot write',async()=>{
    await tx(async()=>{
      await as(await uid('manager@demo.test'));
      const pid=(await one<{id:string}>("INSERT INTO public.remediation_programmes(org_id,title,cause) VALUES($1,'Test programme','Fee charged twice by a fault.') RETURNING id",[org])).id;
      await db.exec('SAVEPOINT a');
      const add=(extra:string)=>db.query(`INSERT INTO public.remediation_customers(org_id,programme_id,customer_name,currency,amount_owed${extra?','+extra.split('=')[0]:''}) VALUES($1,$2,'A Person','EUR',10${extra?','+extra.split('=')[1]:''})`,[org,pid]);
      await expect(add("status='contacted'")).rejects.toThrow(/Start the programme/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await expect(db.query("UPDATE public.remediation_programmes SET status='in_progress' WHERE id=$1",[pid])).rejects.toThrow(/approval/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await db.query("UPDATE public.remediation_programmes SET approval_note='Approved by the Board on 1 Dec.', approved_at=now() WHERE id=$1",[pid]);
      await expect(db.query("UPDATE public.remediation_programmes SET approval_note='Changed my mind about it.' WHERE id=$1",[pid])).rejects.toThrow(/approval cannot be changed/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await db.query("UPDATE public.remediation_programmes SET approval_note='Approved by the Board on 1 Dec.', approved_at=now() WHERE id=$1",[pid]);
      await db.query("UPDATE public.remediation_programmes SET status='in_progress' WHERE id=$1",[pid]);
      await db.exec('SAVEPOINT b');
      await expect(add("status='excluded'")).rejects.toThrow(/check/);
      await db.exec('ROLLBACK TO SAVEPOINT b');
      await expect(db.query("INSERT INTO public.remediation_customers(org_id,programme_id,customer_name,currency,status,contact_attempts,note) VALUES($1,$2,'B','EUR','unable_to_contact',1,'Email bounced once only')",[org,pid])).rejects.toThrow(/check/);
      await db.exec('ROLLBACK TO SAVEPOINT b');
      await db.query("INSERT INTO public.remediation_customers(org_id,programme_id,customer_name,currency,amount_owed) VALUES($1,$2,'C','EUR',10)",[org,pid]);
      await db.exec('SAVEPOINT c');
      await expect(db.query("UPDATE public.remediation_programmes SET regulator_notice='not_needed', status='complete' WHERE id=$1",[pid])).rejects.toThrow(/Every customer/);
      await db.exec('ROLLBACK TO SAVEPOINT c');
      await db.query("UPDATE public.remediation_customers SET status='paid', amount_paid=10, paid_at=current_date WHERE programme_id=$1",[pid]);
      await db.exec('SAVEPOINT d');
      await expect(db.query("UPDATE public.remediation_programmes SET status='complete' WHERE id=$1",[pid])).rejects.toThrow(/regulator/);
      await db.exec('ROLLBACK TO SAVEPOINT d');
      await db.query("UPDATE public.remediation_programmes SET regulator_notice='not_needed', status='complete' WHERE id=$1",[pid]);
      await expect(db.query("UPDATE public.remediation_customers SET note='late edit here' WHERE programme_id=$1",[pid])).rejects.toThrow(/completed programme/);
    });
  });
  it('starts a programme from a reviewed alert, once',async()=>{
    await tx(async()=>{
      await as(await uid('manager@demo.test'));
      const a=await one<{id:string}>("SELECT id FROM public.systemic_alerts WHERE org_id=$1 AND reviewed_at IS NULL",[org]);
      await db.exec('SAVEPOINT a');
      await expect(db.query("SELECT public.remediation_from_alert($1,$2,'T','Cause of the issue here','EUR')",[org,a.id])).rejects.toThrow(/reviewed as systemic/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await db.query("SELECT public.review_systemic_alert($1,$2,'remedy','Card fee applied in error; refunding all customers.')",[org,a.id]);
      const pid=(await one<{p:string}>("SELECT public.remediation_from_alert($1,$2,'Card fee refunds','Card fee applied in error.','EUR') p",[org,a.id])).p;
      const n=await one<{n:number;c:number}>("SELECT count(*)::int n, count(*) FILTER (WHERE complained)::int c FROM public.remediation_customers WHERE programme_id=$1",[pid]);
      expect(n).toEqual({n:4,c:4});
      await db.exec('SAVEPOINT b');
      await expect(db.query("SELECT public.remediation_from_alert($1,$2,'Again','Card fee applied in error.','EUR')",[org,a.id])).rejects.toThrow(/already exists/);
      await db.exec('ROLLBACK TO SAVEPOINT b');
      await as(await uid('agent@demo.test'));
      await expect(db.query("SELECT public.remediation_from_alert($1,$2,'Again','Card fee applied in error.','EUR')",[org,a.id])).rejects.toThrow(/Team Leads and Org Admins/);
    });
  });
  it('re-runs safely',async()=>{
    const sql=readFileSync(resolve(__dirname,'../../drizzle/migrations/0080_remediation.sql'),'utf8');
    await db.exec(sql);await db.exec(sql);
    expect((await one<{n:number}>(`SELECT count(*)::int n FROM regexp_matches(pg_get_functiondef('public.demo_seed()'::regprocedure),'Remediation programme: duplicate','g')`)).n).toBe(1);
  });
});
