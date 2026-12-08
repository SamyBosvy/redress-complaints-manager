// Fast resolution lane (0069/0070) on the full local schema with the demo firm (PGlite).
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
const record=(id:string,at:string|null,note:string|null='Customer accepted the refund on the phone.')=>db.query('SELECT public.record_quick_resolution($1,$2,$3::timestamptz,$4)',[org,id,at,note]);
const newCase=async(cc:string,agent:string,ago='0 hours')=>(await one<{id:string}>(`INSERT INTO public.complaints(org_id,received_at,channel,country_code,language,complainant_name,complainant_email,product,category,summary,assigned_to)
  VALUES($1,now()-$3::interval,'phone',$2,'en','Test Customer','test@example.com','card','fees_and_charges','Fee charged in error.',$4) RETURNING id`,[org,cc,ago,agent])).id;
const close=(id:string,adr=true)=>db.query(`UPDATE public.complaints SET status='closed',outcome='upheld',adr_rights_given=$3,redress_none=true,goodwill_none=true,
  root_cause_id=(SELECT id FROM public.root_causes WHERE org_id=$1 AND active LIMIT 1) WHERE id=$2`,[org,id,adr]);
const src=(id:string,body:string)=>db.query("INSERT INTO public.letters(org_id,complaint_id,kind,language,subject,body) VALUES($1,$2,'summary_resolution','en','Resolved',$3)",[org,id,body]);
const FOS='If you later become dissatisfied, you may be able to refer it to the Financial Ombudsman Service, free of charge.';

describe('fast resolution lane (0070)',()=>{
  it('demo: a UK complaint closed by a summary resolution communication, no final response',async()=>{
    const c=await one<{id:string;status:string;q:boolean;n:string}>("SELECT id,status::text status,quick_resolution q,quick_acceptance_note n FROM public.complaints WHERE org_id=$1 AND complainant_name='Lucy Hammond'",[org]);
    expect([c.status,c.q]).toEqual(['closed',true]);
    expect(c.n).toMatch(/accepted/);
    const kinds=(await db.query<{k:string}>("SELECT kind::text k FROM public.letters WHERE complaint_id=$1",[c.id])).rows.map(r=>r.k);
    expect(kinds).toEqual(['summary_resolution']);
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.complaint_events WHERE complaint_id=$1 AND kind='quick_resolution_recorded'",[c.id])).n).toBe(1);
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.templates WHERE org_id=$1 AND kind='summary_resolution' AND language='en'",[org])).n).toBe(1);
  });
  it('windows: UK 3 business days, Ireland 5, nowhere else',async()=>{
    expect((await one<{d:string}>("SELECT public.quick_resolution_deadline($1,'GB','2027-01-04 10:00+00')::text d",[org])).d).toBe('2027-01-07');
    expect((await one<{d:string}>("SELECT public.quick_resolution_deadline($1,'GB','2027-03-25 10:00+00')::text d",[org])).d).toBe('2027-04-01'); // Good Friday and Easter Monday skipped
    expect((await one<{d:string}>("SELECT public.quick_resolution_deadline($1,'IE','2027-01-04 10:00+00')::text d",[org])).d).toBe('2027-01-11');
    expect((await one<{d:string|null}>("SELECT public.quick_resolution_deadline($1,'FR','2027-01-04 10:00+00') d",[org])).d).toBeNull();
  });
  it('UK: acceptance through the action only, then the SRC with the FOS referral, then close; reopening clears it',async()=>{
    const [agent,lead,qa]=await Promise.all(['agent@demo.test','manager@demo.test','qa@demo.test'].map(uid));
    await tx(async()=>{
      await as(agent!);
      const id=await newCase('GB',agent!);
      await db.exec('SAVEPOINT a');
      await expect(db.query("UPDATE public.complaints SET quick_resolution=true,quick_accepted_at=now(),quick_acceptance_note='Accepted on the phone.' WHERE id=$1",[id])).rejects.toThrow(/Record acceptance/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await expect(src(id,FOS)).rejects.toThrow(/acceptance recorded/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await expect(record(id,new Date().toISOString(),'short')).rejects.toThrow(/at least 10/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await as(qa!);
      await expect(record(id,new Date().toISOString())).rejects.toThrow(/cannot record/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await as(agent!);
      await record(id,new Date().toISOString());
      await expect(close(id)).rejects.toThrow(/Send the summary resolution communication/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await record(id,new Date().toISOString());
      await src(id,'We refunded the fee. Thank you.');
      await expect(close(id)).rejects.toThrow(/must include the ADR referral/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await record(id,new Date().toISOString());
      await src(id,FOS);
      await expect(record(id,null)).rejects.toThrow(/has been sent/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await record(id,new Date().toISOString());
      await src(id,FOS);
      await close(id);
      expect((await one<{s:string}>('SELECT status::text s FROM public.complaints WHERE id=$1',[id])).s).toBe('closed');
      // Reopening sends the complaint back to the full process.
      await as(lead!);
      await db.query("SELECT public.reopen_complaint($1,$2,'new_evidence','Customer says the refund never arrived.','restart')",[org,id]);
      expect(await one('SELECT status::text s,quick_resolution q,quick_accepted_at a FROM public.complaints WHERE id=$1',[id])).toEqual({s:'reopened',q:false,a:null});
    });
  });
  it('Ireland: closes after the logged acceptance with no letter and no ombudsman rights; other countries and late acceptances are refused',async()=>{
    const agent=await uid('agent@demo.test');
    await tx(async()=>{
      await as(agent);
      const ie=await newCase('IE',agent);
      await record(ie,new Date().toISOString());
      await close(ie,false);
      expect((await one<{s:string}>('SELECT status::text s FROM public.complaints WHERE id=$1',[ie])).s).toBe('closed');
      await db.exec('SAVEPOINT a');
      const fr=await newCase('FR',agent);
      await expect(record(fr,new Date().toISOString())).rejects.toThrow(/UK and Irish/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      const late=await newCase('GB',agent,'12 days');
      await expect(record(late,new Date().toISOString())).rejects.toThrow(/after the fast resolution window/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      // Without the fast lane a UK complaint still needs the final response.
      const normal=await newCase('GB',agent);
      await expect(close(normal)).rejects.toThrow(/only be closed after the final response/);
    });
  });
  it('re-runs safely',async()=>{
    for(const f of ['0069_summary_resolution_kind.sql','0070_fast_resolution.sql']){
      const sql=readFileSync(resolve(__dirname,'../../drizzle/migrations/'+f),'utf8');
      await db.exec(sql);await db.exec(sql);
    }
    for(const [fn,text,n] of [['complaints_status_guard()','NEW.quick_resolution THEN',1],['letters_guard()','summary_resolution',1],['demo_seed()','Fast resolution example',1],['seed_templates(uuid)','summary_resolution',1]] as const)
      expect((await one<{n:number}>(`SELECT count(*)::int n FROM regexp_matches(pg_get_functiondef('public.${fn}'::regprocedure),$1,'g')`,[text])).n).toBe(n);
  });
});
