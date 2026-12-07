-- Internal target: firms can aim to answer N business days before the regulatory deadline.
-- The queue clock warns against it; the regulatory deadline still decides "overdue". 0 = off.
-- The demo firm uses 3 days. Safe to re-run.
ALTER TABLE public.organisations ADD COLUMN IF NOT EXISTS internal_target_days integer NOT NULL DEFAULT 0;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='organisations_internal_target_days_check' AND conrelid='public.organisations'::regclass) THEN
    ALTER TABLE public.organisations ADD CONSTRAINT organisations_internal_target_days_check CHECK (internal_target_days BETWEEN 0 AND 30);
  END IF;
END $$;

DO $do$ DECLARE d text;
  anchor text := $a$  PERFORM public.seed_templates(o);$a$;
  addition text := $a$
  UPDATE public.organisations SET internal_target_days = 3 WHERE id = o;$a$;
BEGIN
  d := pg_get_functiondef('public.demo_seed()'::regprocedure);
  IF position('internal_target_days' in d) > 0 THEN RETURN; END IF;
  IF position(anchor in d) = 0 THEN RAISE EXCEPTION 'demo_seed: expected text not found'; END IF;
  EXECUTE replace(d, anchor, anchor || addition);
END $do$;

UPDATE public.organisations o SET internal_target_days = 3
  FROM public.demo_state s WHERE s.id = 1 AND o.id = s.org_id AND o.internal_target_days = 0;
