-- Redress is a portfolio demo: new accounts are allowed only for emails on a
-- service-managed allowlist. Enforced on auth.users so it also covers direct
-- API sign-ups and Google OAuth, not just the hidden UI. Existing users are
-- unaffected (insert-only). Safe to re-run.
CREATE TABLE IF NOT EXISTS public.signup_allowlist (
  email text PRIMARY KEY CHECK (email = lower(btrim(email)) AND length(email) BETWEEN 3 AND 255),
  note text CHECK (note IS NULL OR length(note) <= 200),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.signup_allowlist ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.signup_allowlist FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE 'REVOKE ALL ON public.signup_allowlist FROM anon'; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN EXECUTE 'REVOKE ALL ON public.signup_allowlist FROM authenticated'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.enforce_signup_allowlist()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.email IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.signup_allowlist a WHERE a.email = lower(btrim(NEW.email))
  ) THEN
    RAISE EXCEPTION 'Sign-ups are closed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.enforce_signup_allowlist() FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_auth_admin') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.enforce_signup_allowlist() TO supabase_auth_admin';
  END IF;
END $$;

DROP TRIGGER IF EXISTS enforce_signup_allowlist ON auth.users;
CREATE TRIGGER enforce_signup_allowlist BEFORE INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.enforce_signup_allowlist();
