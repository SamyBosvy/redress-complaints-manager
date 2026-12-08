-- Spain pack (upgrade 20). Ley 44/2002 as amended by Ley 10/2025 (in force 28 Dec 2025, firms must comply
-- from 28 Dec 2026). Safe to re-run.
--   art. 29 quater.2 / .4: when the firm asks the customer to complete a complaint (or answers an
--   inadmissibility point), the customer has 10 natural days and that time interrupts the resolution clock
--   (art. 29 bis). Pausing the clock is recorded here; on resume the final and extended deadlines move by the
--   paused time, at most 10 days.
--   art. 29 ter.1 (no complaints by phone), 29 quater.1 (acknowledgement records date, time and the
--   identifying key) and 29 septies.4 (answer in the complaint's language) are checked in the app.

CREATE TABLE IF NOT EXISTS public.complaint_clock_pauses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organisations(id),
  complaint_id uuid NOT NULL REFERENCES public.complaints(id),
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 10 AND 1000),
  started_by uuid DEFAULT auth.uid(),
  ended_by uuid,
  credited_days integer CHECK (credited_days BETWEEN 0 AND 10),
  credited_business_days integer CHECK (credited_business_days >= 0),
  CHECK ((ended_at IS NULL) = (credited_days IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS complaint_clock_pauses_one_open ON public.complaint_clock_pauses(complaint_id) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS complaint_clock_pauses_org ON public.complaint_clock_pauses(org_id, complaint_id);

DROP TRIGGER IF EXISTS audit_capture ON public.complaint_clock_pauses;
CREATE TRIGGER audit_capture AFTER INSERT OR UPDATE OR DELETE ON public.complaint_clock_pauses FOR EACH ROW EXECUTE FUNCTION public.audit_capture();

ALTER TABLE public.complaint_clock_pauses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.complaint_clock_pauses FROM PUBLIC;
DO $do$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE 'REVOKE ALL ON public.complaint_clock_pauses FROM anon'; END IF;
END $do$;
GRANT SELECT ON public.complaint_clock_pauses TO authenticated;
DROP POLICY IF EXISTS complaint_clock_pauses_read ON public.complaint_clock_pauses;
CREATE POLICY complaint_clock_pauses_read ON public.complaint_clock_pauses FOR SELECT TO authenticated USING (public.is_org_member(org_id));

-- Move a deadline by paused time in the rule's unit.
CREATE OR REPLACE FUNCTION public.pause_shift(_org uuid, _country text, _date date, _unit text, _days integer, _bdays integer)
RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN _date IS NULL THEN NULL
              WHEN _unit = 'business_days' THEN public.add_business_days(_org, _country, _date, coalesce(_bdays, 0))
              ELSE _date + coalesce(_days, 0) END
$$;

CREATE OR REPLACE FUNCTION public.clock_pause_guard(_org uuid, _case uuid)
RETURNS public.complaints LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.complaints;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  SELECT * INTO c FROM public.complaints WHERE org_id = _org AND id = _case FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'Complaint unavailable'; END IF;
  IF c.privacy_processing OR c.legal_hold OR c.anonymised_at IS NOT NULL THEN RAISE EXCEPTION 'This complaint is locked'; END IF;
  IF NOT (public.has_org_role(_org, ARRAY['org_admin','complaints_manager']::public.app_role[])
      OR (coalesce(c.assigned_to = auth.uid(), false) AND public.has_org_role(_org, ARRAY['agent']::public.app_role[]))) THEN
    RAISE EXCEPTION 'You cannot pause or resume the clock on this complaint';
  END IF;
  RETURN c;
END $$;
REVOKE ALL ON FUNCTION public.clock_pause_guard(uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.pause_complaint_clock(_org uuid, _case uuid, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.complaints; r text := nullif(trim(coalesce(_reason, '')), '');
BEGIN
  c := public.clock_pause_guard(_org, _case);
  IF c.country_code <> 'ES' THEN RAISE EXCEPTION 'Pausing the clock applies to Spanish complaints only (Ley 44/2002 art. 29 quater)'; END IF;
  IF c.status NOT IN ('received','acknowledged','under_investigation','holding_response_sent','reopened') THEN RAISE EXCEPTION 'The clock can only be paused while the complaint is open'; END IF;
  IF coalesce(length(r), 0) NOT BETWEEN 10 AND 1000 THEN RAISE EXCEPTION 'Say what the customer has been asked to provide (at least 10 characters)'; END IF;
  IF EXISTS (SELECT 1 FROM public.complaint_clock_pauses WHERE complaint_id = _case AND ended_at IS NULL) THEN RAISE EXCEPTION 'The clock is already paused'; END IF;
  INSERT INTO public.complaint_clock_pauses(org_id, complaint_id, reason) VALUES (_org, _case, r);
  INSERT INTO public.complaint_events(org_id, complaint_id, actor, kind, detail)
  VALUES (_org, _case, auth.uid(), 'clock_paused', jsonb_build_object('reason', r));
END $$;
REVOKE ALL ON FUNCTION public.pause_complaint_clock(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pause_complaint_clock(uuid, uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.resume_complaint_clock(_org uuid, _case uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.complaints; p public.complaint_clock_pauses; r public.rule_sets; d0 date; days int; bdays int;
BEGIN
  c := public.clock_pause_guard(_org, _case);
  SELECT * INTO p FROM public.complaint_clock_pauses WHERE complaint_id = _case AND org_id = _org AND ended_at IS NULL FOR UPDATE;
  IF p.id IS NULL THEN RAISE EXCEPTION 'The clock is not paused'; END IF;
  SELECT * INTO r FROM public.rule_sets WHERE id = c.rule_set_id AND org_id = _org;
  d0 := public.firm_date(_org, p.started_at);
  days := least(greatest(public.firm_date(_org, now()) - d0, 0), 10);
  bdays := greatest(public.business_days_between(_org, c.country_code, d0, d0 + days), 0);
  UPDATE public.complaint_clock_pauses SET ended_at = now(), ended_by = auth.uid(), credited_days = days, credited_business_days = bdays WHERE id = p.id;
  UPDATE public.complaints SET
    final_due = public.pause_shift(_org, c.country_code, c.final_due, coalesce(r.final_unit, 'business_days'), days, bdays),
    extended_due = public.pause_shift(_org, c.country_code, c.extended_due, coalesce(r.extended_unit, 'business_days'), days, bdays)
  WHERE id = _case;
  INSERT INTO public.complaint_events(org_id, complaint_id, actor, kind, detail)
  VALUES (_org, _case, auth.uid(), 'clock_resumed', jsonb_build_object('paused_days', days, 'previous_final', c.final_due, 'previous_extended', c.extended_due,
    'final', public.pause_shift(_org, c.country_code, c.final_due, coalesce(r.final_unit, 'business_days'), days, bdays),
    'extended', public.pause_shift(_org, c.country_code, c.extended_due, coalesce(r.extended_unit, 'business_days'), days, bdays)));
END $$;
REVOKE ALL ON FUNCTION public.resume_complaint_clock(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resume_complaint_clock(uuid, uuid) TO authenticated;

-- Recalculating deadlines keeps the time already credited for pauses.
DO $do$ DECLARE d text;
  a1 text := $a$final_due=(d->>'final_due')::date,extended_due=(d->>'extended_due')::date WHERE id=_case;$a$;
  n1 text := $a$final_due=public.pause_shift(_org,c.country_code,(d->>'final_due')::date,(SELECT r.final_unit FROM public.rule_sets r WHERE r.id=(d->>'rule_set_id')::uuid),(SELECT coalesce(sum(p.credited_days),0)::int FROM public.complaint_clock_pauses p WHERE p.complaint_id=_case AND p.ended_at IS NOT NULL),(SELECT coalesce(sum(p.credited_business_days),0)::int FROM public.complaint_clock_pauses p WHERE p.complaint_id=_case AND p.ended_at IS NOT NULL)),extended_due=public.pause_shift(_org,c.country_code,(d->>'extended_due')::date,(SELECT r.extended_unit FROM public.rule_sets r WHERE r.id=(d->>'rule_set_id')::uuid),(SELECT coalesce(sum(p.credited_days),0)::int FROM public.complaint_clock_pauses p WHERE p.complaint_id=_case AND p.ended_at IS NOT NULL),(SELECT coalesce(sum(p.credited_business_days),0)::int FROM public.complaint_clock_pauses p WHERE p.complaint_id=_case AND p.ended_at IS NOT NULL)) WHERE id=_case;$a$;
BEGIN
  d := pg_get_functiondef('public.recalculate_complaint(uuid,uuid,text)'::regprocedure);
  IF position('complaint_clock_pauses' in d) = 0 THEN
    IF position(a1 in d) = 0 THEN RAISE EXCEPTION 'recalculate_complaint: expected text not found'; END IF;
    EXECUTE replace(d, a1, n1);
  END IF;
END $do$;

-- Demo: one Spanish complaint is waiting for the customer's documents, with the clock paused.
DO $do$ DECLARE d text;
  anchor text := $a$

  -- Fast resolution example (UK, DISP 1.5).$a$;
  added text := $a$

  -- Spain: clock paused while the customer completes the complaint (Ley 44/2002 art. 29 quater.2).
  PERFORM public.demo_seed_act_as(mgr);
  PERFORM public.pause_complaint_clock(o, x.id, 'Asked the customer for the card statement showing the disputed charge.')
  FROM (SELECT id FROM public.complaints WHERE org_id = o AND country_code = 'ES' AND status IN ('acknowledged','under_investigation') ORDER BY received_at DESC LIMIT 1) x;

  -- Fast resolution example (UK, DISP 1.5).$a$;
BEGIN
  d := pg_get_functiondef('public.demo_seed()'::regprocedure);
  IF position('Spain: clock paused' in d) = 0 THEN
    IF position(anchor in d) = 0 THEN RAISE EXCEPTION 'demo_seed: expected text not found'; END IF;
    EXECUTE replace(d, anchor, added);
  END IF;
END $do$;
