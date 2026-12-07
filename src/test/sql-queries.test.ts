// @vitest-environment node
// Checks the portfolio queries in sql/queries against a seeded copy of the relevant schema, so the figures they report are proven, not assumed.
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {beforeAll,afterAll,it,expect} from 'vitest';
const db=new PGlite();
const org='10000000-0000-4000-8000-000000000001',other='10000000-0000-4000-8000-000000000002';
const ann='20000000-0000-4000-8000-000000000001',ben='20000000-0000-4000-8000-000000000002';
const rcA='40000000-0000-4000-8000-000000000001',rcB='40000000-0000-4000-8000-000000000002';
type Row=Record<string,unknown>;
async function run(file:string):Promise<Row[]>{
  const sql=readFileSync(`sql/queries/${file}`,'utf8').replaceAll('00000000-0000-0000-0000-000000000000',org);
  return (await db.query<Row>(sql)).rows.map(r=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k,v instanceof Date?v.toISOString().slice(0,10):typeof v==='string'&&/^-?\d+(\.\d+)?$/.test(v)?Number(v):v])));
}
let n=0;
// Redress pre-computes extended_due for every complaint; only a holding response (holding_sent_at) puts it in force.
const addDays=(d:string,k:number)=>new Date(Date.parse(`${d}T00:00:00Z`)+k*864e5).toISOString().slice(0,10);
async function complaint(c:Partial<Record<string,unknown>>&{received:string}){
  n++;const id=`30000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
  await db.query(`INSERT INTO complaints(id,org_id,reference,received_at,channel,product,category,status,outcome,vulnerable,priority,assigned_to,final_due,extended_due,holding_sent_at,closed_at,root_cause_id,redress_amount,redress_currency,goodwill_amount,goodwill_currency)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$21,$15,$16,$17,$18,$19,$20)`,
    [id,c['org']??org,`RDR-2026-${String(n).padStart(6,'0')}`,c.received,c['channel']??'email',c['product']??'card',c['category']??'other',c['status']??'closed',c['outcome']??null,c['vulnerable']??false,c['priority']??'standard',c['assigned']??null,c['final_due']??'2026-03-20',c['extended_due']??addDays(String(c['final_due']??'2026-03-20'),30),c['closed']??null,c['root']??null,c['redress']??null,c['redress_cur']??null,c['goodwill']??null,c['goodwill_cur']??null,c['extended_due']?'2026-02-20T10:00Z':null]);
  if(c['final_sent'])await db.query("INSERT INTO letters(org_id,complaint_id,kind,status,sent_at) VALUES($1,$2,'final_upheld','sent',$3)",[org,id,c['final_sent']]);
  return id;
}
beforeAll(async()=>{
  await db.exec(`CREATE TYPE complaint_channel AS ENUM('email','phone','chat','letter','web_form','social_media','in_person');
CREATE TYPE complaint_product AS ENUM('payment_account','card','credit_transfer','direct_debit','e_money_wallet','merchant_acquiring','other');
CREATE TYPE complaint_category AS ENUM('unauthorised_transaction','fraud_or_scam','fees_and_charges','account_blocked_or_closed','payment_delay_or_failure','refund_or_chargeback','customer_service','data_protection','other');
CREATE TYPE complaint_status AS ENUM('received','acknowledged','under_investigation','holding_response_sent','final_response_sent','closed','escalated_to_adr','reopened','pending_qa');
CREATE TYPE complaint_outcome AS ENUM('upheld','partially_upheld','not_upheld','withdrawn');
CREATE TYPE complaint_priority AS ENUM('standard','high');
CREATE TYPE template_kind AS ENUM('acknowledgement','holding','final_upheld','final_partially_upheld','final_not_upheld','information_request','closure','custom');
CREATE TABLE organisations(id uuid PRIMARY KEY,time_zone text NOT NULL);
CREATE TABLE profiles(id uuid PRIMARY KEY,full_name text,email text);
CREATE TABLE root_causes(id uuid PRIMARY KEY,org_id uuid,name text,active boolean DEFAULT true);
CREATE TABLE complaints(id uuid PRIMARY KEY,org_id uuid,reference text,received_at timestamptz,channel complaint_channel,product complaint_product,category complaint_category,status complaint_status,outcome complaint_outcome,vulnerable boolean,priority complaint_priority,assigned_to uuid,final_due date,extended_due date,holding_sent_at timestamptz,closed_at timestamptz,root_cause_id uuid,redress_amount numeric,redress_currency text,goodwill_amount numeric,goodwill_currency text);
CREATE TABLE letters(id serial,org_id uuid,complaint_id uuid,kind template_kind,status text,sent_at timestamptz);
CREATE TABLE adr_cases(id serial,org_id uuid,complaint_id uuid,adr_body_name text,escalated_on date,firm_response_due date,firm_response_sent_on date,decision text,decision_on date,award_amount numeric,award_currency text);`);
  await db.query("INSERT INTO organisations VALUES($1,'Europe/Paris'),($2,'Europe/Paris')",[org,other]);
  await db.query("INSERT INTO profiles VALUES($1,'Ann Agent','ann@example.com'),($2,NULL,'ben@example.com')",[ann,ben]);
  await db.query("INSERT INTO root_causes(id,org_id,name) VALUES($1,$3,'Card dispute process'),($2,$3,'Fee disclosure')",[rcA,rcB,org]);
  // Jan 31 23:30 UTC is Feb 1 in Paris: must count in February.
  const a=await complaint({received:'2026-01-31T23:30:00Z',channel:'web_form',product:'card',category:'refund_or_chargeback',outcome:'upheld',closed:'2026-02-20T10:00Z',final_due:'2026-02-20',final_sent:'2026-02-19T10:00Z',root:rcA,redress:100,redress_cur:'EUR',goodwill:20,goodwill_cur:'EUR'});
  await complaint({received:'2026-02-10T09:00:00Z',product:'card',category:'refund_or_chargeback',outcome:'partially_upheld',closed:'2026-03-10T10:00Z',final_due:'2026-03-02',final_sent:'2026-03-05T10:00Z',root:rcA,redress:300,redress_cur:'EUR',vulnerable:true});
  await complaint({received:'2026-02-11T09:00:00Z',product:'card',category:'fees_and_charges',outcome:'not_upheld',closed:'2026-03-01T10:00Z',final_due:'2026-03-03',extended_due:'2026-03-24',final_sent:'2026-03-01T10:00Z',root:rcB});
  await complaint({received:'2026-02-12T09:00:00Z',product:'credit_transfer',category:'payment_delay_or_failure',outcome:'not_upheld',closed:'2026-02-25T10:00Z',final_due:'2026-03-04',final_sent:'2026-02-25T10:00Z',root:rcA,redress:50,redress_cur:'PLN'});
  await complaint({received:'2026-02-13T09:00:00Z',product:'credit_transfer',outcome:'withdrawn',closed:'2026-02-14T10:00Z',final_due:'2026-03-05'});
  // Open cases: one overdue (no response, breached), one due in 2 days, one unassigned.
  await complaint({received:'2026-03-01T09:00:00Z',status:'under_investigation',assigned:ann,final_due:'2026-03-23',vulnerable:true,priority:'high'});
  const today=new Date().toISOString().slice(0,10);const inTwo=new Date(Date.now()+2*864e5).toISOString().slice(0,10);
  await complaint({received:`${today}T09:00:00Z`,status:'acknowledged',assigned:ann,final_due:inTwo});
  await complaint({received:`${today}T09:00:00Z`,status:'received',final_due:inTwo});
  // Another firm's data must never leak into results.
  await complaint({org:other,received:'2026-02-15T09:00:00Z',outcome:'upheld',closed:'2026-02-20T10:00Z',redress:999,redress_cur:'EUR'});
  await db.query(`INSERT INTO adr_cases(org_id,complaint_id,adr_body_name,escalated_on,firm_response_due,firm_response_sent_on,decision,decision_on) VALUES
    ($1,$2,'FSPO','2026-03-01','2026-03-15','2026-03-20','overturned','2026-04-30'),
    ($1,$2,'FSPO','2026-03-02','2026-03-16','2026-03-10','upheld_firm','2026-05-01'),
    ($1,$2,'Médiateur','2026-03-03','2026-03-17','2026-03-12','pending',NULL),
    ($3,$2,'FSPO','2026-03-01','2026-03-15','2026-03-10','overturned','2026-03-30')`,[org,a,other]);
},30000);
afterAll(()=>db.close());

it('01 counts by month in the firm time zone, per product and channel',async()=>{
  const r=await run('01_complaint_volumes.sql');
  expect(r.find(x=>x['month']==='2026-01-01')).toBeUndefined();
  expect(r.filter(x=>x['month']==='2026-02-01')).toEqual([
    {month:'2026-02-01',product:'card',complaints:3,via_web_form:1,via_email:2,via_other:0,pct_of_month:60},
    {month:'2026-02-01',product:'credit_transfer',complaints:2,via_web_form:0,via_email:2,via_other:0,pct_of_month:40},
  ]);
});
it('02 uphold rate excludes withdrawn, with product subtotals and a grand total',async()=>{
  const r=await run('02_uphold_rate.sql');
  const total=r.find(x=>x['product']===null);expect(total).toMatchObject({decided:4,upheld:1,partially_upheld:1,not_upheld:2,uphold_rate_pct:50});
  expect(r.find(x=>x['product']==='card'&&x['category']===null)).toMatchObject({decided:3,uphold_rate_pct:66.7});
});
it('03 deadline compliance uses the extended deadline and counts breaches with no response',async()=>{
  const r=await run('03_psd2_deadline_compliance.sql');
  const feb=r.find(x=>x['deadline_month']==='2026-02-01');expect(feb).toMatchObject({deadlines_falling_due:1,on_time:1,late:0});
  const mar=r.find(x=>x['deadline_month']==='2026-03-01');
  // Mar: late final (sent 5 Mar vs due 2 Mar), on time against 35-day extension, on time, open overdue case (23 Mar, no response).
  expect(mar).toMatchObject({deadlines_falling_due:4,on_time:2,late:1,breached_no_response_yet:1,used_35_day_extension:1,on_time_pct:50});
});
it('04 open queue per handler with overdue and due-soon cases',async()=>{
  const r=await run('04_open_queue_ageing.sql');
  expect(r[0]).toMatchObject({handler:'Ann Agent',open_cases:2,overdue:1,due_in_3_days:1,vulnerable:1,high_priority:1,next_to_breach:'RDR-2026-000006'});
  expect(r.find(x=>x['handler']==='Unassigned')).toMatchObject({open_cases:1,due_in_3_days:1});
});
it('05 root-cause Pareto with cumulative share',async()=>{
  const r=await run('05_root_cause_pareto.sql');
  expect(r.map(x=>[x['root_cause'],x['complaints'],x['cumulative_pct']])).toEqual([['Card dispute process',3,60],['Fee disclosure',1,80],['Not recorded',1,100]]);
});
it('06 redress and goodwill per currency, never mixed, other firms excluded',async()=>{
  const r=await run('06_redress_by_currency.sql');
  expect(r.map(x=>[x['month'],x['currency'],x['kind'],x['total_paid']])).toEqual([['2026-02-01','EUR','goodwill',20],['2026-02-01','EUR','redress',100],['2026-02-01','PLN','redress',50],['2026-03-01','EUR','redress',300]]);
});
it('07 compares vulnerable customers with everyone else',async()=>{
  const r=await run('07_vulnerable_customers.sql');
  expect(r.find(x=>x['customer_group']==='Vulnerable')).toMatchObject({closed_complaints:1,uphold_rate_pct:100});
  expect(r.find(x=>x['customer_group']==='Not flagged')).toMatchObject({closed_complaints:4,uphold_rate_pct:33.3,escalated_to_adr_pct:25});
});
it('08 ombudsman overturn rate per body and in total',async()=>{
  const r=await run('08_adr_outcomes.sql');
  expect(r.find(x=>x['ombudsman']==='FSPO')).toMatchObject({referrals:2,firm_position_upheld:1,overturned_fully_or_partly:1,overturn_rate_pct:50,firm_replied_late:1});
  expect(r.at(-1)).toMatchObject({ombudsman:'All ombudsmen',referrals:3,pending:1});
});
