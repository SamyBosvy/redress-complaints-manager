// Local PostgreSQL (PGlite) with every repository migration applied over
// minimal Supabase stand-ins. Never touches the hosted database.
import {readFileSync,readdirSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

export const SUPABASE_STUBS=`
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='supabase_auth_admin') THEN CREATE ROLE supabase_auth_admin; END IF;
END $$;
CREATE SCHEMA auth; CREATE SCHEMA storage; CREATE SCHEMA extensions;
CREATE TABLE auth.users(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),instance_id uuid,aud text,role text,email text,encrypted_password text,email_confirmed_at timestamptz,confirmation_sent_at timestamptz,recovery_sent_at timestamptz,reauthentication_sent_at timestamptz,email_change_sent_at timestamptz,email_change text DEFAULT '',raw_user_meta_data jsonb DEFAULT '{}',raw_app_meta_data jsonb DEFAULT '{}',last_sign_in_at timestamptz,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now());
CREATE TABLE auth.sessions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now(),refreshed_at timestamp,not_after timestamptz,user_agent text,ip inet,aal text);
CREATE TABLE auth.mfa_factors(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid,status text DEFAULT 'verified',factor_type text DEFAULT 'totp',friendly_name text,created_at timestamptz DEFAULT now());
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $f$SELECT coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$f$;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$SELECT nullif(auth.jwt()->>'sub','')::uuid$f$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $f$SELECT auth.jwt()->>'role'$f$;
CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean DEFAULT false,file_size_limit bigint,allowed_mime_types text[],owner uuid,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now());
CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),bucket_id text,name text,owner uuid,metadata jsonb,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now());
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $f$SELECT (string_to_array(name,'/'))[1:array_length(string_to_array(name,'/'),1)-1]$f$;
CREATE FUNCTION extensions.digest(data text,type text) RETURNS bytea LANGUAGE sql IMMUTABLE AS $f$SELECT sha256(convert_to(data,'UTF8'))$f$;
CREATE FUNCTION extensions.digest(data bytea,type text) RETURNS bytea LANGUAGE sql IMMUTABLE AS $f$SELECT sha256(data)$f$;
`;

export function migrationFiles(dir='drizzle/migrations'){return readdirSync(dir).filter(f=>/^\d{4}_.*\.sql$/.test(f)).sort();}

export async function fullSchema(opts:{upTo?:string}={}){
  const db=new PGlite();
  await db.exec(SUPABASE_STUBS);
  for(const f of migrationFiles()){
    if(opts.upTo&&f>opts.upTo)break;
    try{await db.exec(readFileSync(`drizzle/migrations/${f}`,'utf8'));}
    catch(e){throw new Error(`${f}: ${e instanceof Error?e.message:String(e)}`);}
  }
  return db;
}
