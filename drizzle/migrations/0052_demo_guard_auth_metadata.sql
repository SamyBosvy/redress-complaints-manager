-- Fix: the auth service writes its own bookkeeping keys (sub, email, email_verified,
-- phone_verified) into raw_user_meta_data during sign-up and on email confirmation.
-- 0045/0048 treated any metadata change as tampering, so creating or confirming a
-- demo account failed with "Unexpected failure". Those auth-managed keys are now
-- ignored; every other metadata change (e.g. full_name) is still refused.
-- Body is 0048's guard with only the metadata comparison changed. Safe to re-run.
CREATE OR REPLACE FUNCTION public.demo_auth_user_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF current_user::text = 'supabase_auth_admin'
     AND public.is_demo_user(OLD.id)
     AND (NEW.email IS DISTINCT FROM OLD.email
       OR coalesce(NEW.email_change, '') IS DISTINCT FROM coalesce(OLD.email_change, '')
       OR NEW.encrypted_password IS DISTINCT FROM OLD.encrypted_password
       OR (coalesce(NEW.raw_user_meta_data, '{}'::jsonb) - ARRAY['sub','email','email_verified','phone_verified'])
          IS DISTINCT FROM (coalesce(OLD.raw_user_meta_data, '{}'::jsonb) - ARRAY['sub','email','email_verified','phone_verified'])
       OR NEW.recovery_sent_at IS DISTINCT FROM OLD.recovery_sent_at
       OR NEW.reauthentication_sent_at IS DISTINCT FROM OLD.reauthentication_sent_at
       OR NEW.email_change_sent_at IS DISTINCT FROM OLD.email_change_sent_at
       OR (OLD.email_confirmed_at IS NOT NULL AND NEW.confirmation_sent_at IS DISTINCT FROM OLD.confirmation_sent_at)) THEN
    RAISE EXCEPTION 'Demo accounts cannot be changed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.demo_auth_user_guard() FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION public.demo_auth_user_guard() FROM %I', r);
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_auth_admin') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.demo_auth_user_guard() TO supabase_auth_admin';
  END IF;
END $$;
