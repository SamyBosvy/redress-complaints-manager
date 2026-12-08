-- Regulated vs unregulated complaints, and who may go to the ombudsman.
-- A complaint is regulated when it is about a regulated payment or e-money service. Only regulated
-- complaints can go to an ombudsman / ADR body, and only if the country's scheme accepts that kind of
-- complainant (consumer, sole trader, micro-enterprise, small business, larger business):
--   ES Banco de España: any customer, individual or company.
--   GB Financial Ombudsman Service: consumers, micro-enterprises; small businesses under the DISP 2.7 thresholds.
--   IE FSPO: consumers; businesses with turnover of EUR 3m or less (group) — confirm turnover.
--   PL Rzecznik Finansowy: natural persons, including sole traders; not companies.
--   FR consumer mediation (CMF L316-1) and NL Kifid (payment services): consumers only.
--   Elsewhere: consumers; businesses to be confirmed against the ADR body's rules.
-- 'check' keeps the route open (in doubt, treat the complainant as eligible). Mirrors src/lib/regulation.ts.
-- Safe to re-run.

ALTER TABLE public.complaints ADD COLUMN IF NOT EXISTS regulated boolean NOT NULL DEFAULT true;
ALTER TABLE public.complaints ADD COLUMN IF NOT EXISTS complainant_type text NOT NULL DEFAULT 'consumer';
ALTER TABLE public.complaints ADD COLUMN IF NOT EXISTS unregulated_reason text;
ALTER TABLE public.complaints ADD COLUMN IF NOT EXISTS unregulated_note text;

DO $do$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'complaints_classification_check') THEN
    ALTER TABLE public.complaints ADD CONSTRAINT complaints_classification_check CHECK (
      complainant_type IN ('consumer','sole_trader','micro_enterprise','small_business','larger_business')
      AND (unregulated_note IS NULL OR length(unregulated_note) BETWEEN 1 AND 500)
      AND CASE WHEN regulated THEN unregulated_reason IS NULL AND unregulated_note IS NULL
          ELSE unregulated_reason IN ('outside_regulated_services','not_a_customer','other')
               AND (unregulated_reason <> 'other' OR length(trim(coalesce(unregulated_note, ''))) > 0) END);
  END IF;
END $do$;

CREATE OR REPLACE FUNCTION public.adr_eligibility(_country text, _type text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE
    WHEN _type = 'consumer' THEN 'yes'
    WHEN _country = 'ES' THEN 'yes'
    WHEN _country = 'GB' THEN CASE _type WHEN 'sole_trader' THEN 'yes' WHEN 'micro_enterprise' THEN 'yes' WHEN 'small_business' THEN 'check' ELSE 'no' END
    WHEN _country = 'IE' THEN CASE WHEN _type = 'larger_business' THEN 'no' ELSE 'check' END
    WHEN _country = 'PL' THEN CASE WHEN _type = 'sole_trader' THEN 'yes' ELSE 'no' END
    WHEN _country IN ('FR','NL') THEN 'no'
    ELSE 'check' END
$$;

CREATE OR REPLACE FUNCTION public.adr_route_open(_regulated boolean, _country text, _type text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT coalesce(_regulated, true) AND public.adr_eligibility(_country, coalesce(_type, 'consumer')) <> 'no'
$$;

-- Classification changes only through set_complaint_classification (reason + timeline entry).
CREATE OR REPLACE FUNCTION public.complaint_classification_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF (NEW.regulated, NEW.complainant_type, NEW.unregulated_reason, NEW.unregulated_note)
     IS DISTINCT FROM (OLD.regulated, OLD.complainant_type, OLD.unregulated_reason, OLD.unregulated_note)
     AND auth.uid() IS NOT NULL
     AND current_setting('redress.classify_case', true) IS DISTINCT FROM OLD.id::text THEN
    RAISE EXCEPTION 'Use Change classification with a reason';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS complaints_classification_guard ON public.complaints;
CREATE TRIGGER complaints_classification_guard BEFORE UPDATE ON public.complaints
  FOR EACH ROW EXECUTE FUNCTION public.complaint_classification_guard();

CREATE OR REPLACE FUNCTION public.set_complaint_classification(_org uuid, _case uuid, _regulated boolean,
  _complainant_type text, _unregulated_reason text, _unregulated_note text, _reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.complaints; diff jsonb := '{}'; k text; old_json jsonb; new_json jsonb;
  reg boolean := _regulated; why text := CASE WHEN _regulated THEN NULL ELSE _unregulated_reason END;
  note text := CASE WHEN _regulated THEN NULL ELSE nullif(trim(coalesce(_unregulated_note, '')), '') END;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF coalesce(length(trim(_reason)), 0) NOT BETWEEN 10 AND 1000 THEN RAISE EXCEPTION 'A reason of at least 10 characters is required'; END IF;
  IF reg IS NULL THEN RAISE EXCEPTION 'Choose regulated or unregulated'; END IF;
  SELECT * INTO c FROM public.complaints WHERE org_id = _org AND id = _case FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'Complaint unavailable'; END IF;
  IF c.privacy_processing OR c.legal_hold OR c.anonymised_at IS NOT NULL THEN RAISE EXCEPTION 'This complaint is locked'; END IF;
  IF NOT (public.has_org_role(_org, ARRAY['org_admin','complaints_manager']::public.app_role[])
      OR (coalesce(c.assigned_to = auth.uid(), false) AND public.has_org_role(_org, ARRAY['agent']::public.app_role[]))) THEN
    RAISE EXCEPTION 'You cannot change the classification';
  END IF;
  IF NOT public.adr_route_open(reg, c.country_code, _complainant_type)
     AND EXISTS (SELECT 1 FROM public.adr_cases a WHERE a.org_id = _org AND a.complaint_id = _case) THEN
    RAISE EXCEPTION 'An ombudsman escalation is recorded for this complaint, so it must keep an ombudsman route';
  END IF;
  old_json := jsonb_build_object('regulated', c.regulated, 'complainant_type', c.complainant_type, 'unregulated_reason', c.unregulated_reason, 'unregulated_note', c.unregulated_note);
  new_json := jsonb_build_object('regulated', reg, 'complainant_type', _complainant_type, 'unregulated_reason', why, 'unregulated_note', note);
  FOR k IN SELECT jsonb_object_keys(new_json) LOOP
    IF old_json->k IS DISTINCT FROM new_json->k THEN diff := diff || jsonb_build_object(k, jsonb_build_object('old', old_json->k, 'new', new_json->k)); END IF;
  END LOOP;
  IF diff = '{}'::jsonb THEN RETURN; END IF;
  PERFORM set_config('redress.classify_case', _case::text, true);
  UPDATE public.complaints SET regulated = reg, complainant_type = _complainant_type, unregulated_reason = why, unregulated_note = note
  WHERE id = _case AND org_id = _org;
  PERFORM set_config('redress.classify_case', '', true);
  INSERT INTO public.complaint_events(org_id, complaint_id, actor, kind, detail)
  VALUES (_org, _case, auth.uid(), 'classification_changed', jsonb_build_object('reason', trim(_reason), 'changes', diff));
END $$;
REVOKE ALL ON FUNCTION public.set_complaint_classification(uuid, uuid, boolean, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_complaint_classification(uuid, uuid, boolean, text, text, text, text) TO authenticated;

-- Closing: ADR rights and the referral in the final letter are required only when the route is open;
-- when it is closed, the final letter must not offer a referral.
DO $do$ DECLARE d text;
  old1 text := $a$IF NOT NEW.adr_rights_given THEN RAISE EXCEPTION 'Confirm ADR referral rights before closing'; END IF;$a$;
  new1 text := $a$IF public.adr_route_open(NEW.regulated, NEW.country_code, NEW.complainant_type) AND NOT NEW.adr_rights_given THEN RAISE EXCEPTION 'Confirm ADR referral rights before closing'; END IF;$a$;
  old2 text := $a$IF adr IS NULL OR length(trim(adr))=0 THEN RAISE EXCEPTION 'Set an ADR body for this country before closing'; END IF; IF final_letter.body NOT ILIKE '%' || adr || '%' THEN RAISE EXCEPTION 'The final response must include the ADR referral'; END IF;$a$;
  new2 text := $a$IF public.adr_route_open(NEW.regulated, NEW.country_code, NEW.complainant_type) THEN IF adr IS NULL OR length(trim(adr))=0 THEN RAISE EXCEPTION 'Set an ADR body for this country before closing'; END IF; IF final_letter.body NOT ILIKE '%' || adr || '%' THEN RAISE EXCEPTION 'The final response must include the ADR referral'; END IF; ELSIF coalesce(length(trim(adr)),0)>0 AND final_letter.body ILIKE '%' || adr || '%' THEN RAISE EXCEPTION 'This complaint has no ombudsman route: the final response must not offer a referral to %', adr; END IF;$a$;
BEGIN
  d := pg_get_functiondef('public.complaints_status_guard()'::regprocedure);
  IF position(new1 in d) = 0 THEN
    IF position(old1 in d) = 0 OR position(old2 in d) = 0 THEN RAISE EXCEPTION 'complaints_status_guard: expected text not found'; END IF;
    EXECUTE replace(replace(d, old1, new1), old2, new2);
  END IF;
END $do$;

-- Escalation: refused when the complaint has no ombudsman route.
DO $do$ DECLARE d text;
  old1 text := $a$ELSE IF c.status NOT IN ('final_response_sent','closed') THEN RAISE EXCEPTION 'ADR escalation requires a final response or closed complaint'; END IF;$a$;
  add1 text := $a$ IF NOT public.adr_route_open(c.regulated, c.country_code, c.complainant_type) THEN RAISE EXCEPTION 'This complaint has no ombudsman route (unregulated, or the complainant is not eligible). If the ombudsman has accepted it anyway, update the classification first'; END IF;$a$;
BEGIN
  d := pg_get_functiondef('public.adr_guard()'::regprocedure);
  IF position(add1 in d) = 0 THEN
    IF position(old1 in d) = 0 THEN RAISE EXCEPTION 'adr_guard: expected text not found'; END IF;
    EXECUTE replace(d, old1, old1 || add1);
  END IF;
END $do$;

-- Queue view: expose the classification for the queue badge.
DO $do$ DECLARE d text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'complaint_queue' AND column_name = 'regulated') THEN
    d := pg_get_viewdef('public.complaint_queue'::regclass);
    IF d !~ 'AS acknowledged_at\s+FROM \(' THEN RAISE EXCEPTION 'complaint_queue: expected text not found'; END IF;
    d := regexp_replace(d, 'AS acknowledged_at(\s+)FROM \(',
      'AS acknowledged_at, (SELECT x.regulated FROM public.complaints x WHERE x.id = q.id) AS regulated, (SELECT x.complainant_type FROM public.complaints x WHERE x.id = q.id) AS complainant_type\1FROM (');
    EXECUTE 'CREATE OR REPLACE VIEW public.complaint_queue WITH (security_invoker = true) AS ' || d;
  END IF;
END $do$;

-- Demo: one data-protection complaint is outside the regulated services; one merchant is a company
-- in Poland, so no ombudsman route.
DO $do$ DECLARE d text;
  anchor text := $a$  END LOOP;

  -- QA sampling of closed cases$a$;
  added text := $a$  END LOOP;

  -- Regulated vs unregulated examples.
  PERFORM public.demo_seed_act_as(mgr);
  PERFORM public.set_complaint_classification(o, x.id, false, 'consumer', 'outside_regulated_services',
    'Data protection matter, not a payment service: the customer can complain to the Data Protection Commission.',
    'Reviewed at triage: this is about personal data, not a regulated payment service.')
  FROM public.complaints x WHERE x.org_id = o AND x.complainant_name = 'Gráinne Nolan';
  PERFORM public.set_complaint_classification(o, x.id, true, 'micro_enterprise', NULL, NULL,
    'Merchant is a limited company (sp. z o.o.), not a sole trader.')
  FROM public.complaints x WHERE x.org_id = o AND x.complainant_name = 'Magdalena Wójcik';

  -- QA sampling of closed cases$a$;
BEGIN
  d := pg_get_functiondef('public.demo_seed()'::regprocedure);
  IF position('Regulated vs unregulated examples' in d) = 0 THEN
    IF position(anchor in d) = 0 THEN RAISE EXCEPTION 'demo_seed: expected text not found'; END IF;
    EXECUTE replace(d, anchor, added);
  END IF;
END $do$;

-- Live demo firm: apply the same two examples now (no-op when absent or already set).
DO $do$ DECLARE o uuid; mgr uuid;
BEGIN
  SELECT org_id INTO o FROM public.demo_state LIMIT 1;
  IF o IS NULL THEN RETURN; END IF;
  SELECT user_id INTO mgr FROM public.org_members WHERE org_id = o AND role = 'complaints_manager' AND active LIMIT 1;
  IF mgr IS NULL THEN RETURN; END IF;
  PERFORM public.demo_seed_act_as(mgr);
  PERFORM public.set_complaint_classification(o, x.id, false, 'consumer', 'outside_regulated_services',
    'Data protection matter, not a payment service: the customer can complain to the Data Protection Commission.',
    'Reviewed at triage: this is about personal data, not a regulated payment service.')
  FROM public.complaints x WHERE x.org_id = o AND x.complainant_name = 'Gráinne Nolan' AND x.regulated AND NOT x.legal_hold AND x.anonymised_at IS NULL;
  PERFORM public.set_complaint_classification(o, x.id, true, 'micro_enterprise', NULL, NULL,
    'Merchant is a limited company (sp. z o.o.), not a sole trader.')
  FROM public.complaints x WHERE x.org_id = o AND x.complainant_name = 'Magdalena Wójcik' AND x.complainant_type = 'consumer' AND NOT x.legal_hold AND x.anonymised_at IS NULL;
  PERFORM public.demo_seed_act_as(NULL);
END $do$;
