-- Demo accounts are shared by every visitor, so account-level changes are
-- locked for them in the database: email, password and profile/metadata
-- changes, 2FA enrolment, and signing out other visitors' sessions. Org-level
-- actions (members, invites, admin transfer, privacy, deletion) are already
-- Org Admin only, and no demo account is an Org Admin. Changes made directly
-- as postgres (seeding, resets) are not affected. Safe to re-run.
CREATE TABLE IF NOT EXISTS public.demo_accounts (
  email text PRIMARY KEY CHECK (email = lower(btrim(email)) AND length(email) BETWEEN 3 AND 255),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.demo_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.demo_accounts FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE 'REVOKE ALL ON public.demo_accounts FROM anon'; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN EXECUTE 'REVOKE ALL ON public.demo_accounts FROM authenticated'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.is_demo_user(_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT _user IS NOT NULL AND EXISTS (
    SELECT 1 FROM auth.users u JOIN public.demo_accounts d ON d.email = lower(btrim(u.email))
    WHERE u.id = _user)
$$;
REVOKE ALL ON FUNCTION public.is_demo_user(uuid) FROM PUBLIC;

-- What the signed-in browser may ask: "am I a demo account?"
CREATE OR REPLACE FUNCTION public.is_demo_session()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_demo_user(auth.uid())
$$;
REVOKE ALL ON FUNCTION public.is_demo_session() FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.is_demo_session() TO authenticated';
  END IF;
END $$;

-- Auth API changes arrive as supabase_auth_admin; block account changes there.
-- SECURITY INVOKER on purpose: current_user must be the caller, not the owner.
CREATE OR REPLACE FUNCTION public.demo_auth_user_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF current_user::text = 'supabase_auth_admin'
     AND public.is_demo_user(OLD.id)
     AND (NEW.email IS DISTINCT FROM OLD.email
       OR coalesce(NEW.email_change, '') IS DISTINCT FROM coalesce(OLD.email_change, '')
       OR NEW.encrypted_password IS DISTINCT FROM OLD.encrypted_password
       OR NEW.raw_user_meta_data IS DISTINCT FROM OLD.raw_user_meta_data) THEN
    RAISE EXCEPTION 'Demo accounts cannot be changed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.demo_auth_user_guard() FROM PUBLIC;
DROP TRIGGER IF EXISTS demo_auth_user_guard ON auth.users;
CREATE TRIGGER demo_auth_user_guard BEFORE UPDATE ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.demo_auth_user_guard();

CREATE OR REPLACE FUNCTION public.demo_mfa_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF public.is_demo_user(NEW.user_id) THEN
    RAISE EXCEPTION 'Demo accounts cannot set up two-factor sign-in' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.demo_mfa_guard() FROM PUBLIC;
DO $$ BEGIN
  IF to_regclass('auth.mfa_factors') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS demo_mfa_guard ON auth.mfa_factors';
    EXECUTE 'CREATE TRIGGER demo_mfa_guard BEFORE INSERT ON auth.mfa_factors FOR EACH ROW EXECUTE FUNCTION public.demo_mfa_guard()';
  END IF;
END $$;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_auth_admin') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.demo_auth_user_guard(), public.demo_mfa_guard(), public.is_demo_user(uuid) TO supabase_auth_admin';
  END IF;
END $$;

-- Visitors editing their own profile row (display name) is blocked.
CREATE OR REPLACE FUNCTION public.demo_profile_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND public.is_demo_user(OLD.id) THEN
    RAISE EXCEPTION 'Demo accounts cannot be changed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.demo_profile_guard() FROM PUBLIC;
DROP TRIGGER IF EXISTS demo_profile_guard ON public.profiles;
CREATE TRIGGER demo_profile_guard BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.demo_profile_guard();

-- Shared accounts: a visitor sees only their own session and cannot revoke
-- other visitors' sessions. Bodies are 0033's, plus the demo checks.
CREATE OR REPLACE FUNCTION public.my_sessions() RETURNS TABLE(id uuid,created_at timestamptz,last_active timestamptz,user_agent text,ip text,aal text,is_current boolean) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$ BEGIN IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;RETURN QUERY SELECT s.id,s.created_at,coalesce((to_jsonb(s)->>'refreshed_at')::timestamp AT TIME ZONE 'UTC',s.updated_at,s.created_at),s.user_agent,public.mask_session_ip(s.ip),s.aal::text,s.id=nullif(auth.jwt()->>'session_id','')::uuid FROM auth.sessions s WHERE s.user_id=auth.uid() AND (NOT public.is_demo_user(auth.uid()) OR s.id=nullif(auth.jwt()->>'session_id','')::uuid) ORDER BY s.created_at DESC;END $$;
CREATE OR REPLACE FUNCTION public.revoke_my_session(_session uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE o uuid; BEGIN IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF; IF public.is_demo_user(auth.uid()) THEN RAISE EXCEPTION 'Demo accounts cannot sign out other devices'; END IF; IF _session=nullif(auth.jwt()->>'session_id','')::uuid THEN RAISE EXCEPTION 'Use sign out for this device'; END IF;IF NOT EXISTS(SELECT 1 FROM auth.sessions WHERE id=_session AND user_id=auth.uid()) THEN RAISE EXCEPTION 'Session access denied';END IF;DELETE FROM auth.sessions WHERE id=_session AND user_id=auth.uid();FOR o IN SELECT org_id FROM public.org_members WHERE user_id=auth.uid() AND active LOOP INSERT INTO public.session_security_events(org_id,actor,target_user,session_id,kind) VALUES(o,auth.uid(),auth.uid(),_session,'session_revoked');END LOOP;END $$;

-- Supabase default privileges grant new functions to anon/authenticated;
-- only is_demo_session is meant to be callable from the browser.
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION public.is_demo_user(uuid), public.demo_auth_user_guard(), public.demo_mfa_guard(), public.demo_profile_guard() FROM %I', r);
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.is_demo_session() FROM anon';
  END IF;
END $$;
