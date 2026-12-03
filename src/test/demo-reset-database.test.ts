// Execute the repository migration in local PostgreSQL, never the hosted database.
// @vitest-environment node
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {afterAll,beforeAll,beforeEach,describe,expect,it} from 'vitest';
const db=new PGlite();
const migration=readFileSync('drizzle/migrations/0046_demo_reset.sql','utf8');
const demo='20000000-0000-4000-8000-000000000001',real='20000000-0000-4000-8000-000000000002';
const realOrg='10000000-0000-4000-8000-000000000009';
const one=async<T>(sql:string,p:unknown[]=[])=>(await db.query<T>(sql,p)).rows[0] as T;
beforeAll(async()=>{
  await db.exec(`CREATE ROLE service_role; CREATE ROLE authenticated; CREATE ROLE anon;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY,email text);
    CREATE TABLE auth.sessions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid);
    CREATE TABLE public.demo_accounts(email text PRIMARY KEY);
    CREATE TABLE public.organisations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),legal_name text);
    CREATE TABLE public.org_members(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),org_id uuid,user_id uuid,role text,active boolean DEFAULT true);
    CREATE FUNCTION public.deactivated() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN IF OLD.active AND NOT NEW.active THEN DELETE FROM auth.sessions WHERE user_id=OLD.user_id; END IF; RETURN NEW; END$$;
    CREATE TRIGGER deactivated AFTER UPDATE ON public.org_members FOR EACH ROW EXECUTE FUNCTION public.deactivated();`);
  await db.exec(migration);
  await db.exec(migration); // re-runs cleanly and keeps the stub
},30000);
beforeEach(async()=>{
  await db.exec(`TRUNCATE auth.users,auth.sessions,public.demo_accounts,public.organisations,public.org_members,public.demo_state;
    INSERT INTO public.demo_state(id) VALUES(1);
    CREATE OR REPLACE FUNCTION public.demo_seed() RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN RAISE EXCEPTION 'Demo seed not installed'; END $$;`);
  await db.query(`INSERT INTO public.demo_accounts VALUES('demo@example.test')`);
  await db.query(`INSERT INTO auth.users VALUES($1,'Demo@example.test'),($2,'real@example.test')`,[demo,real]);
  await db.query(`INSERT INTO public.organisations(id,legal_name) VALUES($1,'Real firm')`,[realOrg]);
  await db.query(`INSERT INTO public.org_members(org_id,user_id,role) VALUES($1,$2,'agent')`,[realOrg,real]);
  await db.query(`INSERT INTO auth.sessions(user_id) VALUES($1),($2)`,[demo,real]);
});
afterAll(async()=>{await db.close();});
async function installSeed(){await db.exec(`CREATE OR REPLACE FUNCTION public.demo_seed() RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE o uuid; BEGIN INSERT INTO public.organisations(legal_name) VALUES('Northwind Payments EMI') RETURNING id INTO o; INSERT INTO public.org_members(org_id,user_id,role) SELECT o,u.id,'agent' FROM auth.users u JOIN public.demo_accounts d ON d.email=lower(u.email); RETURN o; END $$;`);}
describe('demo reset (0046)',()=>{
  it('fails safely while no seed is installed',async()=>{
    await expect(db.query('SELECT public.demo_reset_if_stale()')).rejects.toThrow(/Demo seed not installed/);
    expect(await one<{org_id:string|null}>('SELECT org_id FROM public.demo_state')).toEqual({org_id:null});
  });
  it('seeds a fresh firm the first time and records it',async()=>{
    await installSeed();
    expect((await one<{r:boolean}>('SELECT public.demo_reset_if_stale() r')).r).toBe(true);
    const st=await one<{org_id:string;fresh:boolean}>(`SELECT org_id,reset_at>now()-interval '1 minute' fresh FROM public.demo_state`);
    expect(st.fresh).toBe(true);
    expect((await one<{n:number}>('SELECT count(*)::int n FROM public.org_members WHERE org_id=$1 AND user_id=$2 AND active',[st.org_id,demo])).n).toBe(1);
  });
  it('does nothing within 24 hours',async()=>{
    await installSeed();
    await db.query('SELECT public.demo_reset_if_stale()');
    expect((await one<{r:boolean}>('SELECT public.demo_reset_if_stale() r')).r).toBe(false);
    expect((await one<{n:number}>(`SELECT count(*)::int n FROM public.organisations WHERE legal_name='Northwind Payments EMI'`)).n).toBe(1);
  });
  it('moves demo accounts to a new firm when stale, leaving real users alone',async()=>{
    await installSeed();
    await db.query('SELECT public.demo_reset_if_stale()');
    const first=(await one<{org_id:string}>('SELECT org_id FROM public.demo_state')).org_id;
    await db.exec(`UPDATE public.demo_state SET reset_at=now()-interval '25 hours'`);
    expect((await one<{r:boolean}>('SELECT public.demo_reset_if_stale() r')).r).toBe(true);
    const second=(await one<{org_id:string}>('SELECT org_id FROM public.demo_state')).org_id;
    expect(second).not.toBe(first);
    const rows=(await db.query<{org_id:string;active:boolean}>('SELECT org_id,active FROM public.org_members WHERE user_id=$1',[demo])).rows;
    expect(rows.find(r=>r.org_id===first)?.active).toBe(false);
    expect(rows.find(r=>r.org_id===second)?.active).toBe(true);
    expect((await one<{a:boolean}>('SELECT active a FROM public.org_members WHERE user_id=$1',[real])).a).toBe(true);
    expect((await one<{n:number}>('SELECT count(*)::int n FROM auth.sessions WHERE user_id=$1',[real])).n).toBe(1);
    expect((await one<{n:number}>('SELECT count(*)::int n FROM auth.sessions WHERE user_id=$1',[demo])).n).toBe(0);
  });
  it('is service-role only',async()=>{
    const p=await one<{a:boolean;s:boolean}>(`SELECT has_function_privilege('authenticated','public.demo_reset_if_stale(interval)','EXECUTE') a, has_function_privilege('service_role','public.demo_reset_if_stale(interval)','EXECUTE') s`);
    expect(p).toEqual({a:false,s:true});
  });
});
