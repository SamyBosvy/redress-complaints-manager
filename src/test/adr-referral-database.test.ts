// @vitest-environment node
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {beforeAll,afterAll,it,expect} from 'vitest';
const db=new PGlite(),seeded='10000000-0000-4000-8000-000000000001',existing='10000000-0000-4000-8000-000000000002';
const OLD='If you are not satisfied with our response, you may refer your complaint to {adr_body_name} free of charge. Contact: {adr_body_contact}.';
const migration=readFileSync('drizzle/migrations/0043_adr_referral_wording.sql','utf8').replaceAll('--> statement-breakpoint','');
beforeAll(async()=>{
 await db.exec(`CREATE ROLE authenticated; CREATE ROLE anon; CREATE ROLE service_role;
 CREATE TYPE public.template_kind AS ENUM ('acknowledgement','holding','final_upheld','final_partially_upheld','final_not_upheld','information_request','closure','custom');
 CREATE TABLE public.organisations(id uuid PRIMARY KEY);
 CREATE TABLE public.templates(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),org_id uuid,kind public.template_kind,custom_type_id uuid,language text,subject text DEFAULT '',body text DEFAULT '',updated_at timestamptz DEFAULT now());
 CREATE UNIQUE INDEX templates_builtin_language_key ON public.templates(org_id,kind,language) WHERE custom_type_id IS NULL;`);
 await db.query('INSERT INTO organisations VALUES($1),($2)',[seeded,existing]);
 await db.query(`INSERT INTO templates(org_id,kind,language,body) VALUES
  ($1,'final_upheld','en',$2),($1,'final_not_upheld','en',$3),($1,'final_partially_upheld','fr',$2),($1,'closure','en',$2)`,
  [existing,`Dear {customer_name},\n\n[Findings]\n\n${OLD}\n\nYours sincerely`,`Our own wording about {adr_body_name} at {adr_body_contact}.`]);
 await db.exec(migration); await db.exec(migration);
},30000);
afterAll(()=>db.close());
const body=async(org:string,kind:string,language='en')=>(await db.query<{body:string}>('SELECT body FROM templates WHERE org_id=$1 AND kind=$2 AND language=$3',[org,kind,language])).rows[0]?.body;
it('re-runs and seeds new firms with {adr_referral} in every English final response only',async()=>{
 await db.query('SELECT public.seed_templates($1)',[seeded]);
 for(const k of ['final_upheld','final_partially_upheld','final_not_upheld']){const b=await body(seeded,k);expect(b).toContain('{adr_referral}');expect(b).not.toContain(OLD);}
 for(const k of ['acknowledgement','holding','information_request','closure'])expect(await body(seeded,k)).not.toContain('{adr_referral}');
});
it('updates only unedited English default final responses',async()=>{
 expect(await body(existing,'final_upheld')).toBe('Dear {customer_name},\n\n[Findings]\n\n{adr_referral}\n\nYours sincerely');
 expect(await body(existing,'final_not_upheld')).toBe('Our own wording about {adr_body_name} at {adr_body_contact}.');
 expect(await body(existing,'final_partially_upheld','fr')).toContain(OLD);
 expect(await body(existing,'closure')).toContain(OLD);
});
it('keeps seed_templates closed to client roles',async()=>{
 const r=await db.query<{a:boolean;b:boolean}>("SELECT has_function_privilege('authenticated','public.seed_templates(uuid)','EXECUTE') a, has_function_privilege('anon','public.seed_templates(uuid)','EXECUTE') b");
 expect(r.rows[0]).toEqual({a:false,b:false});
});
