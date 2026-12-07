// Runs every repository migration in local PostgreSQL (PGlite). Never touches the hosted database.
// @vitest-environment node
import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import type {PGlite} from '@electric-sql/pglite';
import {fullSchema} from './full-schema';
let db:PGlite;
const demo='20000000-0000-4000-8000-000000000001',fresh='20000000-0000-4000-8000-000000000002',real='20000000-0000-4000-8000-000000000003';
async function asAuthApi(sql:string,p:unknown[]){await db.exec('SET ROLE supabase_auth_admin');try{return await db.query(sql,p);}finally{await db.exec('RESET ROLE');}}
beforeAll(async()=>{
  db=await fullSchema();
  await db.exec('GRANT USAGE ON SCHEMA auth TO supabase_auth_admin; GRANT ALL ON auth.users TO supabase_auth_admin; GRANT USAGE ON SCHEMA public TO supabase_auth_admin;');
  for(const e of ['demo@demo.test','new@demo.test','real@example.test'])await db.query('INSERT INTO public.signup_allowlist(email) VALUES($1)',[e]);
  await db.query("INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,'demo@demo.test',now()),($2,'new@demo.test',NULL),($3,'real@example.test',now())",[demo,fresh,real]);
  await db.query("INSERT INTO public.demo_accounts(email,role) VALUES('demo@demo.test','agent'),('new@demo.test','qa_reviewer')");
},240000);
afterAll(async()=>{await db.close();});
describe('no auth emails for demo accounts (0048)',()=>{
  it('refuses password-reset, re-authentication and email-change messages',async()=>{
    for(const col of ['recovery_sent_at','reauthentication_sent_at','email_change_sent_at'])
      await expect(asAuthApi(`UPDATE auth.users SET ${col}=now() WHERE id=$1`,[demo])).rejects.toThrow(/Demo accounts cannot be changed/);
  });
  it('refuses re-sending a confirmation once verified, but allows first verification',async()=>{
    await expect(asAuthApi('UPDATE auth.users SET confirmation_sent_at=now() WHERE id=$1',[demo])).rejects.toThrow(/Demo accounts/);
    await asAuthApi('UPDATE auth.users SET confirmation_sent_at=now() WHERE id=$1',[fresh]);
    await asAuthApi('UPDATE auth.users SET email_confirmed_at=now() WHERE id=$1',[fresh]);
  });
  it('lets the auth service add its own metadata at sign-up and confirmation (0052)',async()=>{
    // GoTrue writes sub/email/email_verified/phone_verified into raw_user_meta_data after insert and on confirmation.
    await asAuthApi(`UPDATE auth.users SET raw_user_meta_data=coalesce(raw_user_meta_data,'{}'::jsonb)||jsonb_build_object('sub',id::text,'email',email,'email_verified',false,'phone_verified',false) WHERE id=$1`,[fresh]);
    await asAuthApi(`UPDATE auth.users SET raw_user_meta_data=raw_user_meta_data||'{"email_verified":true}'::jsonb, email_confirmed_at=now() WHERE id=$1`,[fresh]);
    await asAuthApi(`UPDATE auth.users SET raw_user_meta_data=coalesce(raw_user_meta_data,'{}'::jsonb)||'{"email_verified":true}'::jsonb WHERE id=$1`,[demo]);
    // Anything else in metadata stays locked for demo accounts.
    await expect(asAuthApi(`UPDATE auth.users SET raw_user_meta_data=coalesce(raw_user_meta_data,'{}'::jsonb)||'{"full_name":"Hijacked"}'::jsonb WHERE id=$1`,[demo])).rejects.toThrow(/Demo accounts cannot be changed/);
  });
  it('re-runs cleanly',async()=>{
    const sql=(await import('node:fs')).readFileSync('drizzle/migrations/0052_demo_guard_auth_metadata.sql','utf8');
    await db.exec(sql);await db.exec(sql);
  });
  it('keeps sign-in and real users working',async()=>{
    await asAuthApi('UPDATE auth.users SET last_sign_in_at=now() WHERE id=$1',[demo]);
    await asAuthApi('UPDATE auth.users SET recovery_sent_at=now() WHERE id=$1',[real]);
    const {rows}=await db.query<{n:number}>('SELECT count(*)::int n FROM auth.users WHERE recovery_sent_at IS NOT NULL');
    expect(rows[0]?.n).toBe(1);
  });
});
