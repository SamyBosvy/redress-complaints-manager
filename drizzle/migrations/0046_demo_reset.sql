-- Demo reset: when a visitor opens the demo and the current demo firm is more
-- than 24 hours old, a fresh demo firm is seeded and the demo accounts are
-- moved to it (memberships in older demo firms are deactivated, which also
-- signs out sessions still using them). Nothing is deleted, so immutable audit
-- and timeline guards are never bypassed. demo_seed() is installed by the seed
-- migration; until then a reset fails safely and sign-in carries on.
-- Service-role only. Safe to re-run.
CREATE TABLE IF NOT EXISTS public.demo_state (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  org_id uuid,
  reset_at timestamptz
);
ALTER TABLE public.demo_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.demo_state FROM PUBLIC;
INSERT INTO public.demo_state(id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- Placeholder only; never replace a real seed with this stub.
DO $do$ BEGIN
  IF to_regprocedure('public.demo_seed()') IS NULL THEN
    EXECUTE $f$CREATE FUNCTION public.demo_seed() RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $b$ BEGIN RAISE EXCEPTION 'Demo seed not installed'; END $b$ $f$;
  END IF;
END $do$;
REVOKE ALL ON FUNCTION public.demo_seed() FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.demo_reset_if_stale(_max_age interval DEFAULT interval '24 hours')
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE st public.demo_state; new_org uuid;
BEGIN
  INSERT INTO public.demo_state(id) VALUES (1) ON CONFLICT (id) DO NOTHING;
  SELECT * INTO st FROM public.demo_state WHERE id = 1 FOR UPDATE;
  IF st.org_id IS NOT NULL AND st.reset_at > now() - _max_age THEN RETURN false; END IF;
  new_org := public.demo_seed();
  IF new_org IS NULL OR NOT EXISTS (SELECT 1 FROM public.organisations WHERE id = new_org) THEN
    RAISE EXCEPTION 'Demo seed returned no firm';
  END IF;
  UPDATE public.org_members m SET active = false
   WHERE m.active AND m.org_id <> new_org
     AND m.user_id IN (SELECT u.id FROM auth.users u JOIN public.demo_accounts d ON d.email = lower(btrim(u.email)));
  UPDATE public.demo_state SET org_id = new_org, reset_at = now() WHERE id = 1;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.demo_reset_if_stale(interval) FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON public.demo_state FROM %I', r);
      EXECUTE format('REVOKE ALL ON FUNCTION public.demo_seed(), public.demo_reset_if_stale(interval) FROM %I', r);
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.demo_reset_if_stale(interval) TO service_role';
  END IF;
END $$;
