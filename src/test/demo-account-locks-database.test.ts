// Execute the repository migration in local PostgreSQL, never the hosted database.
// @vitest-environment node
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {afterAll,beforeAll,beforeEach,describe,expect,it} from 'vitest';
const db=new PGlite();
const migration=readFileSync('drizzle/migrations/0045_demo_account_locks.sql','utf8');
const demo='20000000-0000-4000-8000-000000000001',real='20000000-0000-4000-8000-000000000002';
const s1='30000000-0000-4000-8000-000000000001',s2='30000000-0000-4000-8000-000000000002',s3='30000000-0000-4000-8000-000000000003';
const org='10000000-0000-4000-8000-000000000001';
async function as(user:string|null,session:string|null=null){await db.query("SELECT set_config('test.user',$1,false),set_config('test.session',$2,false)",[user??'',session??'']);}
beforeAll(async()=>{
  await db.exec(`CREATE ROLE supabase_auth_admin; CREATE ROLE authenticated; CREATE ROLE anon;
    CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO supabase_auth_admin;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('test.user',true),'')::uuid$$;
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql AS $$SELECT jsonb_build_object('session_id',current_setting('test.session',true))$$;
    CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_change text DEFAULT '',encrypted_password text,raw_user_meta_data jsonb DEFAULT '{}',last_sign_in_at timestamptz,email_confirmed_at timestamptz);
    CREATE TABLE auth.mfa_factors(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid);
    CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid,created_at timestamptz DEFAULT now(),updated_at timestamptz,user_agent text,ip inet,aal text);
    GRANT ALL ON auth.users,auth.mfa_factors TO supabase_auth_admin;
    CREATE TABLE public.profiles(id uuid PRIMARY KEY,full_name text);
    CREATE TABLE public.org_members(org_id uuid,user_id uuid,active boolean DEFAULT true);
    CREATE TABLE public.session_security_events(org_id uuid,actor uuid,target_user uuid,session_id uuid,kind text);
    CREATE FUNCTION public.mask_session_ip(_ip inet) RETURNS text LANGUAGE sql AS $$SELECT 'masked'$$;`);
  await db.exec(migration);
  await db.exec(migration); // re-runs cleanly
},30000);
beforeEach(async()=>{
  await db.exec(`RESET ROLE; TRUNCATE auth.users,auth.mfa_factors,auth.sessions,public.profiles,public.org_members,public.session_security_events,public.demo_accounts;`);
  await db.query(`INSERT INTO public.demo_accounts(email) VALUES('demo@example.test')`);
  await db.query(`INSERT INTO auth.users(id,email,encrypted_password) VALUES($1,'Demo@Example.test','h1'),($2,'real@example.test','h2')`,[demo,real]);
  await db.query(`INSERT INTO public.profiles(id,full_name) VALUES($1,'Demo Agent'),($2,'Real User')`,[demo,real]);
  await db.query(`INSERT INTO auth.sessions(id,user_id) VALUES($1,$3),($2,$3),($4,$5)`,[s1,s2,demo,s3,real]);
  await db.query(`INSERT INTO public.org_members(org_id,user_id) VALUES($1,$2),($1,$3)`,[org,demo,real]);
  await as(null);
});
afterAll(async()=>{await db.close();});
async function asAuthApi(sql:string,params:unknown[]){await db.exec('SET ROLE supabase_auth_admin');try{return await db.query(sql,params);}finally{await db.exec('RESET ROLE');}}
describe('demo account locks (0045)',()=>{
  it('flags demo users only',async()=>{
    const {rows}=await db.query<{d:boolean;r:boolean;n:boolean}>('SELECT public.is_demo_user($1) d,public.is_demo_user($2) r,public.is_demo_user(NULL) n',[demo,real]);
    expect(rows[0]).toEqual({d:true,r:false,n:false});
    await as(demo);expect((await db.query<{v:boolean}>('SELECT public.is_demo_session() v')).rows[0]?.v).toBe(true);
    await as(real);expect((await db.query<{v:boolean}>('SELECT public.is_demo_session() v')).rows[0]?.v).toBe(false);
  });
  it('refuses password, email and metadata changes through the auth API',async()=>{
    await expect(asAuthApi("UPDATE auth.users SET encrypted_password='x' WHERE id=$1",[demo])).rejects.toThrow(/Demo accounts cannot be changed/);
    await expect(asAuthApi("UPDATE auth.users SET email_change='new@example.test' WHERE id=$1",[demo])).rejects.toThrow(/Demo accounts/);
    await expect(asAuthApi("UPDATE auth.users SET email='new@example.test' WHERE id=$1",[demo])).rejects.toThrow(/Demo accounts/);
    await expect(asAuthApi(`UPDATE auth.users SET raw_user_meta_data='{"full_name":"x"}' WHERE id=$1`,[demo])).rejects.toThrow(/Demo accounts/);
  });
  it('still allows sign-ins, verification and real users',async()=>{
    await asAuthApi('UPDATE auth.users SET last_sign_in_at=now(),email_confirmed_at=now() WHERE id=$1',[demo]);
    await asAuthApi("UPDATE auth.users SET encrypted_password='new' WHERE id=$1",[real]);
    await db.query("UPDATE auth.users SET encrypted_password='reset' WHERE id=$1",[demo]); // owner/seed path
    const {rows}=await db.query<{p:string}>('SELECT encrypted_password p FROM auth.users ORDER BY id');
    expect(rows.map(r=>r.p)).toEqual(['reset','new']);
  });
  it('refuses 2FA enrolment for demo users only',async()=>{
    await expect(asAuthApi('INSERT INTO auth.mfa_factors(user_id) VALUES($1)',[demo])).rejects.toThrow(/two-factor/);
    await asAuthApi('INSERT INTO auth.mfa_factors(user_id) VALUES($1)',[real]);
  });
  it('blocks visitors renaming the shared profile, not seeding',async()=>{
    await as(demo);
    await expect(db.query("UPDATE public.profiles SET full_name='x' WHERE id=$1",[demo])).rejects.toThrow(/Demo accounts/);
    await as(real);await db.query("UPDATE public.profiles SET full_name='Renamed' WHERE id=$1",[real]);
    await as(null);await db.query("UPDATE public.profiles SET full_name='Seeded' WHERE id=$1",[demo]);
    const {rows}=await db.query<{n:string}>('SELECT full_name n FROM public.profiles ORDER BY id');
    expect(rows.map(r=>r.n)).toEqual(['Seeded','Renamed']);
  });
  it('shows a demo visitor only their own session and blocks revoking others',async()=>{
    await as(demo,s1);
    const {rows}=await db.query<{id:string}>('SELECT id FROM public.my_sessions()');
    expect(rows.map(r=>r.id)).toEqual([s1]);
    await expect(db.query('SELECT public.revoke_my_session($1)',[s2])).rejects.toThrow(/cannot sign out other devices/);
    expect((await db.query<{n:number}>('SELECT count(*)::int n FROM auth.sessions')).rows[0]?.n).toBe(3);
  });
  it('keeps session management for real users',async()=>{
    await db.query('INSERT INTO auth.sessions(id,user_id) VALUES($1,$2)',['30000000-0000-4000-8000-000000000004',real]);
    await as(real,s3);
    expect((await db.query('SELECT id FROM public.my_sessions()')).rows).toHaveLength(2);
    await db.query('SELECT public.revoke_my_session($1)',['30000000-0000-4000-8000-000000000004']);
    expect((await db.query<{n:number}>('SELECT count(*)::int n FROM auth.sessions WHERE user_id=$1',[real])).rows[0]?.n).toBe(1);
  });
});
