// send_letter (0088): the letter and the case's status / holding date are saved together or not at all,
// and placeholders can never reach a customer letter. Checked on the seeded demo firm in local PostgreSQL.
// @vitest-environment node
import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import type {PGlite} from '@electric-sql/pglite';
import {fullSchema} from './full-schema';
let db:PGlite;
let org='';
const accounts=[['manager@demo.test','complaints_manager'],['agent@demo.test','agent'],['qa@demo.test','qa_reviewer'],['readonly@demo.test','read_only']] as const;
const one=async<T>(sql:string,p:unknown[]=[])=>(await db.query<T>(sql,p)).rows[0] as T;
const caseId=async(name:string)=>(await one<{id:string}>('SELECT id FROM public.complaints WHERE org_id=$1 AND complainant_name=$2',[org,name])).id;
async function as<T>(email:string,fn:()=>Promise<T>){
  await db.query("SELECT set_config('request.jwt.claims',json_build_object('sub',(SELECT id FROM auth.users WHERE email=$1),'role','authenticated')::text,false)",[email]);
  await db.exec('GRANT USAGE ON SCHEMA auth TO authenticated; SET ROLE authenticated');
  // On failure the caller rolls back to its savepoint, which also undoes SET ROLE (RESET ROLE would fail in an aborted transaction and hide the real error).
  const out=await fn();await db.exec('RESET ROLE');return out;
}
async function tx(fn:()=>Promise<void>){await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK');await db.exec('RESET ROLE');}}
const send=(c:string,kind:string,body:string,reason:string|null=null)=>db.query('SELECT public.send_letter($1,$2,$3,NULL,$4,$5,$6,$7) id',[org,c,kind,'en','Your complaint',body,reason]);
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
describe('send_letter (0088)',()=>{
  it('a holding letter moves the case and records the date and reason in the same step',async()=>{
    const c=await caseId('Ciarán Doyle');
    await tx(async()=>{
      await as('agent@demo.test',()=>send(c,'holding','We need more time: we are waiting for the card scheme.','Waiting for the card scheme.'));
      expect(await one('SELECT status::text s, holding_sent_at IS NOT NULL h, holding_reason r FROM public.complaints WHERE id=$1',[c])).toEqual({s:'holding_response_sent',h:true,r:'Waiting for the card scheme.'});
      expect((await one<{n:number}>("SELECT count(*)::int n FROM public.letters WHERE complaint_id=$1 AND kind='holding'",[c])).n).toBe(1);
    });
  });
  it('nothing is saved when the case update is refused (no letter without its status change)',async()=>{
    const c=await caseId('Ciarán Doyle');
    await tx(async()=>{
      // A closure letter on an open case without an outcome: the close guard refuses, so the letter must not stay either.
      await db.exec('SAVEPOINT s');
      await expect(as('agent@demo.test',()=>send(c,'closure','We are closing your complaint.'))).rejects.toThrow();
      await db.exec('ROLLBACK TO SAVEPOINT s');
      expect((await one<{n:number}>("SELECT count(*)::int n FROM public.letters WHERE complaint_id=$1 AND kind='closure'",[c])).n).toBe(0);
      expect((await one<{s:string}>('SELECT status::text s FROM public.complaints WHERE id=$1',[c])).s).toBe('acknowledged');
    });
  });
  it('refuses a holding letter without a reason, the delay placeholder or an unfilled {portal_link}',async()=>{
    const c=await caseId('Ciarán Doyle');
    await tx(async()=>{
      for(const [body,reason,msg] of [['We need more time.',null,/reason for the delay/],['We need more time because [reason for the delay].','Card scheme',/Replace \[reason for the delay\]/],['Track it here: {portal_link}','Card scheme',/portal_link/]] as const){
        await db.exec('SAVEPOINT s');
        await expect(as('agent@demo.test',()=>send(c,'holding',body,reason))).rejects.toThrow(msg);
        await db.exec('ROLLBACK TO SAVEPOINT s');
      }
      await db.exec('SAVEPOINT s');
      await expect(db.query("INSERT INTO public.letters(org_id,complaint_id,kind,language,subject,body) VALUES($1,$2,'holding','en','x','Because [reason for the delay].')",[org,c])).rejects.toThrow(/reason for the delay/);
      await db.exec('ROLLBACK TO SAVEPOINT s');
    });
  });
  it('refuses a letter that still holds a gap from its own template (0102), whoever writes it',async()=>{
    const c=await caseId('Ciarán Doyle');
    await tx(async()=>{
      const gap=(await one<{b:string}>("SELECT body b FROM public.templates WHERE org_id=$1 AND kind='final_upheld' AND language='en'",[org])).b.match(/\[[^\][\n]+\]/)?.[0]??'';
      expect(gap).not.toBe('');
      const insert=(body:string)=>db.query("INSERT INTO public.letters(org_id,complaint_id,kind,language,subject,body,status) VALUES($1,$2,'final_upheld','en','x',$3,'pending_qa')",[org,c,body]);
      await db.exec('SAVEPOINT s');
      await expect(insert(`We uphold your complaint. ${gap}`)).rejects.toThrow(/Replace \[/);
      await db.exec('ROLLBACK TO SAVEPOINT s');
      await db.exec('SAVEPOINT s');
      // Brackets that are not from the template never trigger the gap check (another guard may still refuse this letter).
      const other=await insert('We uphold your complaint [see the statement].').then(()=>'',e=>String(e.message));
      expect(other).not.toMatch(/Replace \[/);
      await db.exec('ROLLBACK TO SAVEPOINT s');
    });
  });
  it('keeps the caller\'s own rights: Compliance cannot send, an acknowledgement moves Received to Acknowledged',async()=>{
    const received=await caseId('Daan Visser');
    await tx(async()=>{
      await db.exec('SAVEPOINT s');
      await expect(as('readonly@demo.test',()=>send(received,'acknowledgement','We received your complaint.'))).rejects.toThrow();
      await db.exec('ROLLBACK TO SAVEPOINT s');
      await as('agent@demo.test',()=>send(received,'acknowledgement','We received your complaint on 1 December. Our reference is in the subject.'));
      expect((await one<{s:string}>('SELECT status::text s FROM public.complaints WHERE id=$1',[received])).s).toBe('acknowledged');
    });
  });
  it('re-runs safely',async()=>{
    const sql=readFileSync(resolve(__dirname,'../../drizzle/migrations/0088_send_letter_atomic.sql'),'utf8');
    await db.exec(sql);await db.exec(sql);
    expect((await one<{n:number}>("SELECT count(*)::int n FROM pg_trigger WHERE tgname='letters_placeholder_guard'")).n).toBe(1);
  });
});
