// France pack (0076) on the full local schema with the demo firm (PGlite).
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

const months=(d:string,n:number)=>{const x=new Date(d+'T00:00:00Z');x.setUTCMonth(x.getUTCMonth()+n);return x.toISOString().slice(0,10);};

describe('France pack (0076)',()=>{
  it('demo: Claire Fontaine posted her letter 5 days early and her 2-month deadline counts from the postmark',async()=>{
    const c=await one<{sent:string;rcv:string;f:string;unit:string;lang:string}>(`SELECT c.customer_sent_on::text sent, public.firm_date(c.org_id,c.received_at)::text rcv, c.final_due::text f, r.final_unit unit, c.language lang
      FROM public.complaints c JOIN public.rule_sets r ON r.id=c.rule_set_id WHERE c.org_id=$1 AND c.complainant_name='Claire Fontaine'`,[org]);
    expect(c.unit).toBe('calendar_months');
    expect(Date.parse(c.rcv)-Date.parse(c.sent)).toBe(5*86400000);
    expect(c.f).toBe(months(c.sent,2));
    expect(c.lang).toBe('fr');
  });
  it('seeds the French starter letters; final responses give the mediator, how and when',async()=>{
    const t=await db.query<{kind:string;body:string}>("SELECT kind::text kind, body FROM public.templates WHERE org_id=$1 AND language='fr' ORDER BY kind",[org]);
    expect(t.rows.map(r=>r.kind)).toEqual(['acknowledgement','closure','final_not_upheld','final_partially_upheld','final_upheld','holding','information_request']);
    for(const r of t.rows.filter(r=>r.kind.startsWith('final_'))) expect(r.body).toMatch(/\{adr_body_name\} dès à présent.*\{adr_body_contact\}/s);
    expect(t.rows.find(r=>r.kind==='acknowledgement')!.body).toContain('{complaints_procedure_url}');
  });
  it('payment-services deadlines still run from receipt; the sending date cannot be after receipt',async()=>{
    await tx(async()=>{
      await as(await uid('manager@demo.test'));
      const ins=(sent:string,product:string)=>one<{rcv:string;f:string;base:string}>(`WITH x AS (INSERT INTO public.complaints(org_id,received_at,customer_sent_on,channel,country_code,language,complainant_name,vulnerable,product,category,summary)
        VALUES($1,now()-interval '2 days',$2::date,'letter','FR','fr','Test Client',false,$3::complaint_product,'fees_and_charges','Fee charged') RETURNING *)
        SELECT public.firm_date(org_id,received_at)::text rcv, final_due::text f, (public.complaint_deadlines(org_id,country_code,product::text,received_at)->>'final_due') base FROM x`,[org,sent,product]);
      const card=await ins(new Date(Date.now()-6*86400000).toISOString().slice(0,10),'card');
      expect(card.f).toBe(card.base);
      await db.exec('SAVEPOINT a');
      await expect(ins(new Date(Date.now()+86400000).toISOString().slice(0,10),'other')).rejects.toThrow(/on or before the date you received it/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
    });
  });
  it('a French final response must name the mediator',async()=>{
    await tx(async()=>{
      await as(await uid('agent@demo.test'));
      const c=await one<{id:string;adr:string}>(`SELECT c.id, oc.adr_name adr FROM public.complaints c JOIN public.org_countries oc ON oc.org_id=c.org_id AND oc.country_code='FR'
        WHERE c.org_id=$1 AND c.country_code='FR' AND c.status='under_investigation' AND c.regulated AND c.complainant_type='consumer' ORDER BY c.received_at LIMIT 1`,[org]);
      const send=(body:string)=>db.query("INSERT INTO public.letters(org_id,complaint_id,kind,language,subject,body) VALUES($1,$2,'final_not_upheld','fr','Réponse',$3)",[org,c.id,body]);
      await db.exec('SAVEPOINT a');
      await expect(send('Nous ne pouvons pas y faire droit.')).rejects.toThrow(/must name the mediator/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await send(`Nous ne pouvons pas y faire droit. Vous pouvez saisir gratuitement ${c.adr} dès à présent.`);
    });
  });
  it('editing the sending date moves the 2-month deadline, and recalculation keeps it',async()=>{
    await tx(async()=>{
      const lead=await uid('manager@demo.test');
      await as(lead);
      const c=await one<{id:string;sent:string}>("SELECT id, customer_sent_on::text sent FROM public.complaints WHERE org_id=$1 AND complainant_name='Claire Fontaine'",[org]);
      const earlier=new Date(Date.parse(c.sent)-3*86400000).toISOString().slice(0,10);
      await db.query("SELECT public.edit_complaint_details($1,$2,$3::jsonb,'Postmark checked on the envelope.')",[org,c.id,JSON.stringify({customer_sent_on:earlier})]);
      const after=await one<{f:string;sent:string}>('SELECT final_due::text f, customer_sent_on::text sent FROM public.complaints WHERE id=$1',[c.id]);
      expect(after).toEqual({f:months(earlier,2),sent:earlier});
      expect((await one<{n:number}>("SELECT count(*)::int n FROM public.complaint_events WHERE complaint_id=$1 AND kind='details_edited' AND detail->'changes' ? 'customer_sent_on'",[c.id])).n).toBe(1);
      await db.query("UPDATE public.org_members SET role='org_admin' WHERE org_id=$1 AND user_id=$2",[org,lead]);
      await db.query("SELECT public.recalculate_complaint($1,$2,'Checking the deadline after the edit.')",[org,c.id]);
      expect((await one<{f:string}>('SELECT final_due::text f FROM public.complaints WHERE id=$1',[c.id])).f).toBe(months(earlier,2));
      await db.exec('SAVEPOINT a');
      await expect(db.query("UPDATE public.complaints SET customer_sent_on=customer_sent_on-1 WHERE id=$1",[c.id])).rejects.toThrow(/Edit details/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
    });
  });
  it('re-runs safely',async()=>{
    const sql=readFileSync(resolve(__dirname,'../../drizzle/migrations/0076_france_pack.sql'),'utf8');
    await db.exec(sql);await db.exec(sql);
    const counts:Record<string,number>={};
    for(const [fn,text] of [['complaints_before_insert()','customer_sent_on < d'],['edit_complaint_details(uuid,uuid,jsonb,text)','customer_sent_on'],['letters_guard()','must name the mediator'],['seed_templates(uuid)','seed_templates_fr'],['demo_seed()','Claire Fontaine'],['demo_seed()','now that you have our answer']] as const)
      counts[fn+text]=(await one<{n:number}>(`SELECT count(*)::int n FROM regexp_matches(pg_get_functiondef('public.${fn}'::regprocedure),$1,'g')`,[text])).n;
    expect(Object.values(counts)).toEqual([1,6,1,1,2,1]);
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.templates WHERE org_id=$1 AND language='fr'",[org])).n).toBe(7);
  });
});
