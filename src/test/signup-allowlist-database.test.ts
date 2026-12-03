// Execute the repository migration in local PostgreSQL, never the hosted database.
// @vitest-environment node
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {afterAll,beforeAll,beforeEach,describe,expect,it} from 'vitest';
const db=new PGlite();
const migration=readFileSync('drizzle/migrations/0044_signup_allowlist.sql','utf8');
const id=(n:number)=>`20000000-0000-4000-8000-00000000000${n}`;
beforeAll(async()=>{
  await db.exec(`CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY,email text);`);
  await db.exec(migration);
  await db.exec(migration); // re-runs cleanly
},30000);
beforeEach(async()=>{await db.exec('TRUNCATE auth.users, public.signup_allowlist;');});
afterAll(async()=>{await db.close();});
describe('signup allowlist (0044)',()=>{
  it('refuses any new account not on the allowlist',async()=>{
    await expect(db.query('INSERT INTO auth.users(id,email) VALUES($1,$2)',[id(1),'stranger@example.test'])).rejects.toThrow(/Sign-ups are closed/);
    await expect(db.query('INSERT INTO auth.users(id,email) VALUES($1,NULL)',[id(2)])).rejects.toThrow(/Sign-ups are closed/);
    const {rows}=await db.query<{n:number}>('SELECT count(*)::int AS n FROM auth.users');
    expect(rows[0]?.n).toBe(0);
  });
  it('allows listed emails, matching case and spaces',async()=>{
    await db.query("INSERT INTO public.signup_allowlist(email) VALUES('demo@example.test')");
    await db.query('INSERT INTO auth.users(id,email) VALUES($1,$2)',[id(3),'  Demo@Example.TEST ']);
    const {rows}=await db.query<{n:number}>('SELECT count(*)::int AS n FROM auth.users');
    expect(rows[0]?.n).toBe(1);
  });
  it('only stores normalised emails',async()=>{
    await expect(db.query("INSERT INTO public.signup_allowlist(email) VALUES('Upper@Example.test')")).rejects.toThrow();
  });
  it('leaves existing users and updates alone',async()=>{
    await db.query("INSERT INTO public.signup_allowlist(email) VALUES('demo@example.test')");
    await db.query('INSERT INTO auth.users(id,email) VALUES($1,$2)',[id(4),'demo@example.test']);
    await db.exec('DELETE FROM public.signup_allowlist');
    await db.query("UPDATE auth.users SET email='other@example.test' WHERE id=$1",[id(4)]);
    const {rows}=await db.query<{email:string}>('SELECT email FROM auth.users');
    expect(rows[0]?.email).toBe('other@example.test');
  });
});
