// my_pending_invites (0059) on the full local schema (PGlite). Never touches the hosted database.
// @vitest-environment node
import {readFileSync} from 'node:fs';
import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import type {PGlite} from '@electric-sql/pglite';
import {fullSchema} from './full-schema';
let db:PGlite;
const invitee='40000000-0000-4000-8000-000000000001', other='40000000-0000-4000-8000-000000000002', unverified='40000000-0000-4000-8000-000000000003', admin='40000000-0000-4000-8000-000000000004';
const as=async(id:string)=>{await db.query("SELECT set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:id,role:'authenticated'})]);};
const pending=async()=>(await db.query<{legal_name:string;role:string}>('SELECT legal_name,role::text FROM public.my_pending_invites()')).rows;
let org='';
beforeAll(async()=>{
  db=await fullSchema();
  for(const [id,email,ok] of [[invitee,'new@example.test',true],[other,'other@example.test',true],[unverified,'late@example.test',false],[admin,'admin@example.test',true]] as const){
    await db.query('INSERT INTO public.signup_allowlist(email) VALUES($1)',[email]);
    await db.query('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,$3)',[id,email,ok?new Date().toISOString():null]);
  }
  org=(await db.query<{id:string}>("INSERT INTO public.organisations(legal_name,created_by) VALUES('Firm A',$1) RETURNING id",[admin])).rows[0]!.id;
  await db.query("INSERT INTO public.org_invites(org_id,email,role,token_hash,created_by) VALUES($1,'new@example.test','agent',repeat('a',64),$2),($1,'late@example.test','agent',repeat('b',64),$2),($1,'new@example.test','qa_reviewer',repeat('c',64),$2)",[org,admin]);
  await db.query("UPDATE public.org_invites SET revoked_at=now() WHERE token_hash=repeat('c',64)");
},240000);
afterAll(async()=>{await db.close();});
describe('my_pending_invites (0059)',()=>{
  it('shows the caller only their own open invitations, without tokens',async()=>{
    await as(invitee);
    expect(await pending()).toEqual([{legal_name:'Firm A',role:'agent'}]);
    const cols=(await db.query<{column_name:string}>("SELECT unnest(proargnames) column_name FROM pg_proc WHERE proname='my_pending_invites'")).rows.map(r=>r.column_name);
    expect(cols).not.toContain('token_hash');
    await as(other); expect(await pending()).toEqual([]);
    await as(unverified); expect(await pending()).toEqual([]);
  });
  it('drops an invitation once accepted or the caller already belongs to the firm',async()=>{
    await db.query("INSERT INTO public.org_members(org_id,user_id,role) VALUES($1,$2,'agent')",[org,invitee]);
    await as(invitee); expect(await pending()).toEqual([]);
  });
  it('re-runs safely',async()=>{
    const sql=readFileSync('drizzle/migrations/0059_pending_invites.sql','utf8');
    await db.exec(sql);await db.exec(sql);
  });
});
