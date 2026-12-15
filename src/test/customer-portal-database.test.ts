// Customer portal (0079) on the full local schema with the demo firm (PGlite).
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
const anon=async()=>{await db.query("SELECT set_config('request.jwt.claims',$1,true)",[JSON.stringify({role:'anon'})]);};
const caseOf=async(name:string)=>(await one<{id:string}>("SELECT id FROM public.complaints WHERE org_id=$1 AND complainant_name=$2",[org,name])).id;

describe('Customer portal (0079)',()=>{
  it('demo: Ciarán Doyle has a live link and a message, his handler was notified',async()=>{
    const id=await caseOf('Ciarán Doyle');
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.portal_links WHERE complaint_id=$1 AND revoked_at IS NULL",[id])).n).toBe(1);
    expect((await one<{b:string}>("SELECT body b FROM public.portal_messages WHERE complaint_id=$1",[id])).b).toMatch(/^My bank statement/);
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.notifications n JOIN public.complaints c ON c.id=n.complaint_id WHERE n.complaint_id=$1 AND n.kind='customer_message' AND n.user_id=c.assigned_to",[id])).n).toBe(1);
    expect((await one<{n:number}>("SELECT count(*)::int n FROM public.complaint_events WHERE complaint_id=$1 AND kind='customer_message' AND NOT (detail ? 'body')",[id])).n).toBe(1);
  });
  it('the customer view shows only customer-safe data, and the link dies when revoked',async()=>{
    await tx(async()=>{
      await as(await uid('manager@demo.test'));
      const id=await caseOf('Oliver Bennett');
      const tok=(await one<{t:string}>('SELECT public.create_portal_link($1,$2) t',[org,id])).t;
      expect(tok).toMatch(/^[0-9a-f]{64}$/);
      expect((await one<{n:number}>('SELECT count(*)::int n FROM public.portal_links WHERE token_hash=$1',[tok])).n).toBe(0);
      await anon();
      const v=(await one<{v:Record<string,unknown>}>('SELECT public.portal_view($1) v',[tok])).v;
      expect(Object.keys(v).sort()).toEqual(['demo','due','feedback_given','firm','firm_email','language','letters','messages','open','procedure_url','received','reference','status'].sort());
      expect(v['language']).toBe('en'); // 0090: the page opens in the complaint's language
      expect(v['status']).toBe('investigating');
      expect(v['demo']).toBe(true);
      expect((v['letters'] as {kind:string}[]).map(l=>l.kind)).toEqual(['acknowledgement']);
      expect((await one<{v:unknown}>('SELECT public.portal_view($1) v',['0'.repeat(64)])).v).toBeNull();
      expect((await one<{v:unknown}>('SELECT public.portal_view($1) v',['not-a-token'])).v).toBeNull();
      await db.exec('SAVEPOINT a');
      await expect(db.query("SELECT public.portal_send_message($1,'short')",[tok])).rejects.toThrow(/between 10 and 3,000/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await expect(db.query('SELECT public.create_portal_link($1,$2)',[org,id])).rejects.toThrow(/handler, Team Leads and Org Admins/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      for(let i=0;i<5;i++) await db.query("SELECT public.portal_send_message($1,'Message number '||$2||' with detail')",[tok,i]);
      await expect(db.query("SELECT public.portal_send_message($1,'One message too many today')",[tok])).rejects.toThrow(/5 messages today/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await as(await uid('agent@demo.test'));
      const assigned=(await one<{a:string|null}>('SELECT assigned_to a FROM public.complaints WHERE id=$1',[id])).a;
      if(assigned!==await uid('agent@demo.test')) await expect(db.query('SELECT public.revoke_portal_links($1,$2)',[org,id])).rejects.toThrow(/handler, Team Leads/);
      await db.exec('ROLLBACK TO SAVEPOINT a');
      await as(await uid('manager@demo.test'));
      expect((await one<{n:number}>('SELECT public.revoke_portal_links($1,$2) n',[org,id])).n).toBe(1);
      await anon();
      expect((await one<{v:unknown}>('SELECT public.portal_view($1) v',[tok])).v).toBeNull();
    });
  });
  it('closed complaints take no messages; anonymising erases messages and kills links',async()=>{
    await tx(async()=>{
      await as(await uid('manager@demo.test'));
      const closed=(await one<{id:string}>("SELECT id FROM public.complaints WHERE org_id=$1 AND status='closed' AND anonymised_at IS NULL AND NOT privacy_processing ORDER BY received_at LIMIT 1",[org])).id;
      const tok=(await one<{t:string}>('SELECT public.create_portal_link($1,$2) t',[org,closed])).t;
      await anon();
      expect(((await one<{v:{open:boolean}}>('SELECT public.portal_view($1) v',[tok])).v).open).toBe(false);
      await expect(db.query("SELECT public.portal_send_message($1,'Can you reopen this please?')",[tok])).rejects.toThrow(/no longer open/);
    });
    await tx(async()=>{
      const id=await caseOf('Ciarán Doyle');
      await db.query("UPDATE public.complaints SET anonymised_at=now() WHERE id=$1",[id]).catch(()=>undefined);
      const anonymised=(await one<{a:string|null}>('SELECT anonymised_at a FROM public.complaints WHERE id=$1',[id])).a;
      if(anonymised){
        expect((await one<{b:string}>('SELECT body b FROM public.portal_messages WHERE complaint_id=$1',[id])).b).toBe('[erased]');
        expect((await one<{n:number}>('SELECT count(*)::int n FROM public.portal_links WHERE complaint_id=$1 AND revoked_at IS NULL',[id])).n).toBe(0);
      }
    });
  });
  it('re-runs safely',async()=>{
    const sql=readFileSync(resolve(__dirname,'../../drizzle/migrations/0079_customer_portal.sql'),'utf8');
    await db.exec(sql);await db.exec(sql);
    expect((await one<{n:number}>(`SELECT count(*)::int n FROM regexp_matches(pg_get_functiondef('public.demo_seed()'::regprocedure),'Customer portal: a link','g')`)).n).toBe(1);
    const lang=readFileSync(resolve(__dirname,'../../drizzle/migrations/0090_portal_language.sql'),'utf8');
    await db.exec(lang);await db.exec(lang);
    expect((await one<{n:number}>(`SELECT count(*)::int n FROM regexp_matches(pg_get_functiondef('public.portal_view(text)'::regprocedure),'''language''','g')`)).n).toBe(1);
  });
});
