// @vitest-environment node
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';

const db = new PGlite();
const org = '10000000-0000-4000-8000-000000000001';
const other = '10000000-0000-4000-8000-000000000002';
const complaint = '20000000-0000-4000-8000-000000000001';
const foreignComplaint = '20000000-0000-4000-8000-000000000002';
const admin = '30000000-0000-4000-8000-000000000001';
const agent = '30000000-0000-4000-8000-000000000002';
const agent2 = '30000000-0000-4000-8000-000000000003';
const readOnly = '30000000-0000-4000-8000-000000000004';
const hash = 'a'.repeat(64);

beforeAll(async () => {
  await db.exec(`SET TIME ZONE 'UTC';CREATE ROLE authenticated;CREATE ROLE anon;CREATE ROLE service_role;CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('test.user',true),'')::uuid$$;
  CREATE TYPE app_role AS ENUM('org_admin','complaints_manager','qa_reviewer','agent','read_only');
  CREATE TYPE complaint_channel AS ENUM('email','phone','chat','letter','web_form','social_media','in_person');
  CREATE TYPE complaint_product AS ENUM('payment_account','card','credit_transfer','direct_debit','e_money_wallet','merchant_acquiring','other');
  CREATE TYPE complaint_category AS ENUM('unauthorised_transaction','fraud_or_scam','fees_and_charges','account_blocked_or_closed','payment_delay_or_failure','refund_or_chargeback','customer_service','data_protection','other');
  CREATE TABLE organisations(id uuid PRIMARY KEY);
  CREATE TABLE root_causes(id uuid PRIMARY KEY,org_id uuid,name text);
  CREATE TABLE complaints(id uuid PRIMARY KEY,org_id uuid,anonymised_at timestamptz);
  CREATE TABLE org_members(org_id uuid,user_id uuid,role app_role,active boolean DEFAULT true);
  CREATE TABLE audit_log(id bigint GENERATED ALWAYS AS IDENTITY,org_id uuid,table_name text,action text,before jsonb,after jsonb);
  CREATE FUNCTION has_org_role(uuid,app_role[]) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM org_members WHERE org_id=$1 AND user_id=auth.uid() AND active AND role=ANY($2))$$;
  CREATE FUNCTION audit_capture() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$BEGIN INSERT INTO audit_log(org_id,table_name,action,before,after) VALUES(coalesce(NEW.org_id,OLD.org_id),TG_TABLE_NAME,lower(TG_OP),audit_minimise(TG_TABLE_NAME,to_jsonb(OLD)),audit_minimise(TG_TABLE_NAME,to_jsonb(NEW)));RETURN coalesce(NEW,OLD);END$$;
  GRANT USAGE ON SCHEMA auth,public TO authenticated;GRANT SELECT ON complaints TO authenticated;`);
  await db.exec(readFileSync('drizzle/migrations/0042_complaint_triage.sql', 'utf8'));
  // Safe to re-run: Lovable may replay it.
  await db.exec(readFileSync('drizzle/migrations/0042_complaint_triage.sql', 'utf8'));
}, 30000);

beforeEach(async () => {
  await db.exec('RESET ROLE;TRUNCATE complaint_triage,complaints,org_members,audit_log,organisations CASCADE;');
  await db.query('INSERT INTO organisations(id) VALUES($1),($2)', [org, other]);
  await db.query('INSERT INTO complaints(id,org_id) VALUES($1,$2),($3,$4)', [complaint, org, foreignComplaint, other]);
  await db.query(`INSERT INTO org_members(org_id,user_id,role) VALUES($1,$2,'org_admin'),($1,$3,'agent'),($1,$4,'agent'),($1,$5,'read_only')`, [org, admin, agent, agent2, readOnly]);
});
afterAll(() => db.close());

const signIn = async (user: string) => {
  await db.exec('RESET ROLE');
  await db.query("SELECT set_config('test.user',$1,false)", [user]);
  await db.exec('SET ROLE authenticated');
};
const serverInsert = async (createdBy = agent, orgId = org) => {
  await db.exec('RESET ROLE');
  const r = await db.query<{ id: string }>(`INSERT INTO complaint_triage(org_id,created_by,channel,language,message_redacted,message_sha256,ai_status,verdict,needs_person)
    VALUES($1,$2,'email','en','I want to complain about [CARD] fees',$3,'disabled','complaint',true) RETURNING id`, [orgId, createdBy, hash]);
  return r.rows[0]!.id;
};

it('people cannot create triage records directly; only the server can', async () => {
  await signIn(admin);
  await expect(db.query(`INSERT INTO complaint_triage(org_id,created_by,channel,language,message_redacted,message_sha256,ai_status,verdict)
    VALUES($1,$2,'email','en','x',$3,'ok','complaint')`, [org, admin, hash])).rejects.toThrow();
});

it('agents see only their own assessments; supervisors and read-only see the firm', async () => {
  await serverInsert(agent);
  await serverInsert(agent2);
  await serverInsert(agent, other);
  await signIn(agent);
  expect((await db.query('SELECT id FROM complaint_triage')).rows).toHaveLength(1);
  await signIn(admin);
  expect((await db.query('SELECT id FROM complaint_triage')).rows).toHaveLength(2);
  await signIn(readOnly);
  expect((await db.query('SELECT id FROM complaint_triage')).rows).toHaveLength(2);
});

it('only the decision can change, once, and the AI output stays fixed', async () => {
  const id = await serverInsert(agent);
  await signIn(agent);
  await expect(db.query("UPDATE complaint_triage SET verdict='not_complaint' WHERE id=$1", [id])).rejects.toThrow('Only the triage decision');
  await db.query("UPDATE complaint_triage SET decision='not_complaint' WHERE id=$1", [id]);
  const row = (await db.query<{ decided_by: string; decided_at: string | null }>('SELECT decided_by,decided_at FROM complaint_triage WHERE id=$1', [id])).rows[0];
  expect(row?.decided_by).toBe(agent);
  expect(row?.decided_at).not.toBeNull();
  await expect(db.query("UPDATE complaint_triage SET decision='dismissed' WHERE id=$1", [id])).rejects.toThrow('already been recorded');
});

it('logging requires a complaint from the same firm', async () => {
  const id = await serverInsert(agent);
  await signIn(agent);
  await expect(db.query("UPDATE complaint_triage SET decision='logged' WHERE id=$1", [id])).rejects.toThrow('Link the complaint');
  await expect(db.query("UPDATE complaint_triage SET decision='logged',complaint_id=$2 WHERE id=$1", [id, foreignComplaint])).rejects.toThrow('Link the complaint');
  await db.query("UPDATE complaint_triage SET decision='logged',complaint_id=$2 WHERE id=$1", [id, complaint]);
  await db.exec('RESET ROLE');
  expect((await db.query('SELECT complaint_id FROM complaint_triage')).rows).toEqual([{ complaint_id: complaint }]);
});

it('another agent and read-only users cannot record decisions', async () => {
  const id = await serverInsert(agent);
  for (const user of [agent2, readOnly]) {
    await signIn(user);
    const r = await db.query("UPDATE complaint_triage SET decision='dismissed' WHERE id=$1 RETURNING id", [id]);
    expect(r.rows).toHaveLength(0);
  }
});

it('no deletes or truncation by people, and the audit log never stores the customer text', async () => {
  const id = await serverInsert(agent);
  await signIn(admin);
  await expect(db.query('DELETE FROM complaint_triage WHERE id=$1', [id])).rejects.toThrow();
  await expect(db.exec('TRUNCATE complaint_triage')).rejects.toThrow();
  await db.exec('RESET ROLE');
  const audit = (await db.query<{ after: Record<string, unknown> }>("SELECT after FROM audit_log WHERE table_name='complaint_triage'")).rows;
  expect(audit.length).toBeGreaterThan(0);
  for (const a of audit) {
    expect(a.after).not.toHaveProperty('message_redacted');
    expect(a.after).not.toHaveProperty('reasons');
  }
});

it('anonymising a complaint deletes the triage text that led to it', async () => {
  const id = await serverInsert(agent);
  await db.query("UPDATE complaint_triage SET decision='logged',complaint_id=$2 WHERE id=$1", [id, complaint]);
  await db.query('UPDATE complaints SET anonymised_at=now() WHERE id=$1', [complaint]);
  expect((await db.query('SELECT id FROM complaint_triage')).rows).toHaveLength(0);
});

it('retention deletes only unlinked assessments older than 90 days', async () => {
  const old = await serverInsert(agent);
  const linked = await serverInsert(agent);
  await serverInsert(agent);
  await db.query("UPDATE complaint_triage SET created_at=now()-interval '91 days' WHERE id IN ($1,$2)", [old, linked]);
  await db.query('UPDATE complaint_triage SET complaint_id=$2 WHERE id=$1', [linked, complaint]);
  expect((await db.query<{ n: number }>('SELECT triage_retention_job() n')).rows[0]?.n).toBe(1);
  expect((await db.query('SELECT id FROM complaint_triage')).rows).toHaveLength(2);
});
