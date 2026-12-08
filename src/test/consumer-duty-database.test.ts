// Consumer Duty (0077) on the full local schema with the demo firm (PGlite).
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

describe('Consumer Duty (0077)',()=>{
  it('UK complaints get a default outcome; the demo has one consumer-understanding case and a vulnerable UK customer',async()=>{
    const rows=(await db.query<{n:string;d:string|null;v:boolean}>("SELECT complainant_name n, duty_outcome d, vulnerable v FROM public.complaints WHERE org_id=$1 AND country_code='GB' ORDER BY 1",[org])).rows;
    expect(Object.fromEntries(rows.map(r=>[r.n,r.d]))).toMatchObject({'Charlotte Evans':'understanding','Emily Carter':'support','Lucy Hammond':'price_value','Oliver Bennett':'products_services'});
    expect(rows.find(r=>r.n==='Emily Carter')!.v).toBe(true);
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.complaints WHERE org_id=$1 AND country_code<>'GB' AND duty_outcome IS NOT NULL",[org])).n).toBe(0);
  });
  it('only the four outcomes; changed through Edit details only',async()=>{
    await tx(async()=>{
      await as(await uid('manager@demo.test'));
      const c=await one<{id:string}>("SELECT id FROM public.complaints WHERE org_id=$1 AND complainant_name='Oliver Bennett'",[org]);
      await db.exec('SAVEPOINT a');
      await expect(db.query("UPDATE public.complaints SET duty_outcome='support' WHERE id=$1",[c.id])).rejects.toThrow(/Edit details/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await expect(db.query("SELECT public.edit_complaint_details($1,$2,'{\"duty_outcome\":\"nonsense\"}'::jsonb,'Checked the outcome mapping.')",[org,c.id])).rejects.toThrow(/duty_outcome_check/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await db.query("SELECT public.edit_complaint_details($1,$2,'{\"duty_outcome\":\"understanding\"}'::jsonb,'The delay was explained badly.')",[org,c.id]);
      expect((await one<{d:string}>('SELECT duty_outcome d FROM public.complaints WHERE id=$1',[c.id])).d).toBe('understanding');
    });
  });
  it('re-runs safely',async()=>{
    const sql=readFileSync(resolve(__dirname,'../../drizzle/migrations/0077_consumer_duty.sql'),'utf8');
    await db.exec(sql);await db.exec(sql);
    const n=async(fn:string,text:string)=>(await one<{n:number}>(`SELECT count(*)::int n FROM regexp_matches(pg_get_functiondef('public.${fn}'::regprocedure),$1,'g')`,[text])).n;
    expect([await n('edit_complaint_details(uuid,uuid,jsonb,text)','duty_outcome'),await n('complaint_details_guard()','duty_outcome'),await n('demo_seed()','Consumer Duty \\(UK\\)')]).toEqual([3,1,1]);
  });
});
