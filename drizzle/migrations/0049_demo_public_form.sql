-- Tells the public complaint form whether it belongs to a demo firm (any firm
-- whose members include a demo account), so it can warn visitors not to enter
-- real personal data. Service-role only; the server function asks. Safe to re-run.
CREATE OR REPLACE FUNCTION public.is_demo_form(_form uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.public_complaint_forms f
    JOIN public.org_members m ON m.org_id = f.org_id
    WHERE f.id = _form AND public.is_demo_user(m.user_id))
$$;
REVOKE ALL ON FUNCTION public.is_demo_form(uuid) FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION public.is_demo_form(uuid) FROM %I', r);
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.is_demo_form(uuid) TO service_role';
  END IF;
END $$;
