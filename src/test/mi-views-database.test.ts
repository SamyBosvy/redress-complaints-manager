// MI views (0050) on the full local schema with the seeded demo firm, cross-checked against
// independent SQL over the base tables. Never touches the hosted database.
// @vitest-environment node
import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import type {PGlite} from '@electric-sql/pglite';
import {fullSchema} from './full-schema';
let db:PGlite;let org='';
const accounts=[['manager@demo.test','complaints_manager'],['agent@demo.test','agent'],['qa@demo.test','qa_reviewer'],['readonly@demo.test','read_only']] as const;
const one=async<T>(sql:string,p:unknown[]=[])=>(await db.query<T>(sql,p)).rows[0] as T;
const n=(v:unknown)=>v===null?null:Number(v);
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

describe('MI views (0050)',()=>{
  it('re-runs cleanly',async()=>{
    for(const f of ['0050_mi_views.sql','0053_mi_uphold_by_final_response.sql']){const sql=readFileSync(`drizzle/migrations/${f}`,'utf8');await db.exec(sql);await db.exec(sql);}
  });
  it('uphold view matches the closed, decided complaints',async()=>{
    const v=await one<{d:number;u:number;p:number;nu:number}>('SELECT sum(decided)::int d,sum(upheld)::int u,sum(partially_upheld)::int p,sum(not_upheld)::int nu FROM public.mi_uphold_monthly WHERE org_id=$1',[org]);
    // 0053: decided = outcome recorded and a final response sent (as Reports), withdrawn left out.
    const b=await one<{d:number;u:number;p:number;nu:number}>(`SELECT count(*)::int d,count(*) FILTER (WHERE outcome='upheld')::int u,count(*) FILTER (WHERE outcome='partially_upheld')::int p,count(*) FILTER (WHERE outcome='not_upheld')::int nu FROM public.complaints c WHERE org_id=$1 AND outcome IS NOT NULL AND outcome<>'withdrawn' AND EXISTS(SELECT 1 FROM public.letters l WHERE l.complaint_id=c.id AND l.kind IN ('final_upheld','final_partially_upheld','final_not_upheld') AND l.status='sent' AND l.sent_at IS NOT NULL)`,[org]);
    // Final responses sent but not yet closed must count.
    expect((await one<{n:number}>(`SELECT count(*)::int n FROM public.complaints WHERE org_id=$1 AND status='final_response_sent'`,[org])).n).toBeGreaterThan(0);
    expect(v).toEqual(b);expect(b.d).toBeGreaterThan(0);
    const rates=(await db.query<{r:unknown;d:number;u:number;p:number}>('SELECT uphold_rate_pct r,decided d,upheld u,partially_upheld p FROM public.mi_uphold_monthly WHERE org_id=$1',[org])).rows;
    for(const r of rates)expect(n(r.r)).toBeCloseTo(Math.round(1000*(r.u+r.p)/r.d)/10,5);
  });
  it('root cause view covers every closed, non-withdrawn complaint once',async()=>{
    const v=await one<{t:number}>('SELECT sum(complaints)::int t FROM public.mi_root_causes_monthly WHERE org_id=$1',[org]);
    const b=await one<{t:number}>(`SELECT count(*)::int t FROM public.complaints WHERE org_id=$1 AND closed_at IS NOT NULL AND outcome IS DISTINCT FROM 'withdrawn'`,[org]);
    expect(v.t).toBe(b.t);
    expect((await one<{n:number}>(`SELECT count(*)::int n FROM public.mi_root_causes_monthly WHERE org_id=$1 AND root_cause='Not recorded'`,[org])).n).toBe(0);
  });
  it('deadline view splits every deadline into on time, late, breached or not yet due',async()=>{
    const rows=(await db.query<{f:number;o:number;l:number;b:number;y:number;r:unknown}>('SELECT falling_due f,on_time o,late l,breached_open b,not_yet_due y,breach_rate_pct r FROM public.mi_deadline_monthly WHERE org_id=$1',[org])).rows;
    let total=0;
    for(const r of rows){expect(r.o+r.l+r.b+r.y).toBe(r.f);total+=r.f;const assessed=r.o+r.l+r.b;expect(n(r.r)).toBe(assessed?Math.round(1000*(r.l+r.b)/assessed)/10:null);}
    const b=await one<{t:number}>(`SELECT count(*)::int t FROM public.complaints WHERE org_id=$1 AND (CASE WHEN holding_sent_at IS NOT NULL THEN extended_due ELSE final_due END) IS NOT NULL AND outcome IS DISTINCT FROM 'withdrawn'`,[org]);
    expect(total).toBe(b.t);
    expect(rows.reduce((a,r)=>a+r.b,0)).toBeGreaterThan(0); // the seed has overdue cases
    expect(rows.reduce((a,r)=>a+r.l,0)).toBe(0); // every seeded final response went out in time
  });
  it('uses the 35-day date only after a holding response',async()=>{
    // extended_due is pre-filled on every complaint; an open case past final_due with no holding response is a breach.
    const r=await one<{b:number}>(`SELECT count(*)::int b FROM public.complaints c WHERE org_id=$1 AND holding_sent_at IS NULL AND final_due<current_date AND status NOT IN ('final_response_sent','closed','escalated_to_adr') AND NOT EXISTS(SELECT 1 FROM public.letters l WHERE l.complaint_id=c.id AND l.kind IN ('final_upheld','final_partially_upheld','final_not_upheld') AND l.status='sent')`,[org]);
    const v=await one<{b:number;e:number}>('SELECT sum(breached_open)::int b,sum(extended)::int e FROM public.mi_deadline_monthly WHERE org_id=$1',[org]);
    expect(r.b).toBeGreaterThan(0);expect(v.b).toBeGreaterThanOrEqual(r.b);
    expect(v.e).toBe((await one<{n:number}>(`SELECT count(*)::int n FROM public.complaints WHERE org_id=$1 AND holding_sent_at IS NOT NULL AND outcome IS DISTINCT FROM 'withdrawn'`,[org])).n);
  });
  it('a member of another firm sees nothing; anonymous callers have no access',async()=>{
    await db.query("INSERT INTO public.signup_allowlist(email) VALUES('other@firm.test')");
    const other=(await one<{id:string}>("INSERT INTO auth.users(email,email_confirmed_at) VALUES('other@firm.test',now()) RETURNING id")).id;
    await db.query("INSERT INTO public.organisations(legal_name,created_by) VALUES('Other firm',$1)",[other]);
    await db.query('SET ROLE authenticated');
    await db.query(`SELECT set_config('request.jwt.claims',$1,false)`,[JSON.stringify({sub:other,role:'authenticated'})]);
    for(const v of ['mi_uphold_monthly','mi_root_causes_monthly','mi_deadline_monthly'])
      expect((await one<{n:number}>(`SELECT count(*)::int n FROM public.${v} WHERE org_id=$1`,[org])).n).toBe(0);
    await db.query('RESET ROLE');await db.query(`SELECT set_config('request.jwt.claims','',false)`);
    for(const v of ['mi_uphold_monthly','mi_root_causes_monthly','mi_deadline_monthly'])
      expect((await one<{a:boolean;u:boolean}>(`SELECT has_table_privilege('anon','public.${v}','SELECT') a,has_table_privilege('authenticated','public.${v}','SELECT') u`))).toEqual({a:false,u:true});
  });
  it('a demo manager sees the firm figures through RLS',async()=>{
    const mgr=(await one<{id:string}>("SELECT id FROM auth.users WHERE email='manager@demo.test'")).id;
    await db.query('SET ROLE authenticated');
    await db.query(`SELECT set_config('request.jwt.claims',$1,false)`,[JSON.stringify({sub:mgr,role:'authenticated'})]);
    const seen=await one<{d:number}>('SELECT coalesce(sum(decided),0)::int d FROM public.mi_uphold_monthly WHERE org_id=$1',[org]);
    await db.query('RESET ROLE');await db.query(`SELECT set_config('request.jwt.claims','',false)`);
    const all=await one<{d:number}>('SELECT sum(decided)::int d FROM public.mi_uphold_monthly WHERE org_id=$1',[org]);
    expect(seen.d).toBe(all.d);
  });
});
