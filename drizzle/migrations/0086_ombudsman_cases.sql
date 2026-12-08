-- Ombudsman cases (upgrade 32). Safe to re-run.
--   Intake, triage and case-file work for complaints the ombudsman refers to the firm: FOS (UK), FSPO (IE),
--   Banco de España (ES) and any other configured ADR body. One row per ombudsman case: the ombudsman's
--   reference, when it arrived, whether the firm has had its chance to answer first ('premature' = the
--   ombudsman sent it before the firm's final response or time limit, so the firm answers it as a complaint
--   first; 'ready' = the ombudsman is dealing with it), the stage, the dates the ombudsman gives (business file
--   due — entered as given, never computed; the date it moved to investigation), the firm's position summary,
--   and the case file built and sent (SHA-256 of the exact file, number of items, who and when).
--   The existing adr_cases record stays the escalation/outcome record used by reports: ombudsman_record_escalation
--   creates or links it (adr_guard still requires a final response or closed complaint and an open route), and
--   later dates are mirrored into it. FOS proactive settlement window (14 days after it tells the firm the case
--   moved to investigation) is shown by the app, not stored.

CREATE TABLE IF NOT EXISTS public.ombudsman_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organisations(id),
  complaint_id uuid NOT NULL REFERENCES public.complaints(id),
  adr_case_id uuid UNIQUE REFERENCES public.adr_cases(id),
  body_name text NOT NULL,
  reference text NOT NULL CHECK (length(btrim(reference)) BETWEEN 1 AND 100),
  received_on date NOT NULL,
  referral_type text NOT NULL CHECK (referral_type IN ('premature', 'ready')),
  stage text NOT NULL DEFAULT 'referred' CHECK (stage IN ('referred', 'jurisdiction', 'investigation', 'view', 'final_decision', 'closed')),
  investigation_on date,
  file_due date,
  file_sent_on date,
  file_sha256 text CHECK (file_sha256 IS NULL OR file_sha256 ~ '^[a-f0-9]{64}$'),
  file_items integer CHECK (file_items IS NULL OR file_items >= 0),
  file_built_at timestamptz,
  file_built_by uuid,
  position_summary text CHECK (position_summary IS NULL OR length(position_summary) <= 8000),
  closed_on date,
  created_by uuid, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((stage = 'closed') = (closed_on IS NOT NULL)),
  CHECK (file_sent_on IS NULL OR file_sha256 IS NOT NULL),
  UNIQUE (org_id, body_name, reference)
);
CREATE INDEX IF NOT EXISTS ombudsman_cases_case ON public.ombudsman_cases (org_id, complaint_id);
CREATE INDEX IF NOT EXISTS ombudsman_cases_open ON public.ombudsman_cases (org_id, file_due) WHERE stage <> 'closed';

CREATE OR REPLACE FUNCTION public.ombudsman_case_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.complaints; today date; body text;
BEGIN
  SELECT * INTO c FROM public.complaints WHERE id = NEW.complaint_id AND org_id = NEW.org_id;
  IF c.id IS NULL THEN RAISE EXCEPTION 'Complaint unavailable'; END IF;
  IF c.anonymised_at IS NOT NULL OR c.privacy_processing THEN RAISE EXCEPTION 'This complaint is read-only'; END IF;
  today := public.firm_date(NEW.org_id, now());
  IF TG_OP = 'INSERT' THEN
    SELECT adr_name INTO body FROM public.org_countries WHERE org_id = c.org_id AND country_code = c.country_code;
    IF coalesce(length(btrim(body)), 0) = 0 THEN RAISE EXCEPTION 'Set the ombudsman (ADR body) for this customer''s country first'; END IF;
    NEW.body_name := body; NEW.created_by := coalesce(auth.uid(), NEW.created_by); NEW.created_at := now();
    NEW.adr_case_id := NULL; NEW.file_sha256 := NULL; NEW.file_items := NULL; NEW.file_built_at := NULL; NEW.file_built_by := NULL; NEW.file_sent_on := NULL;
  ELSE
    IF OLD.stage = 'closed' THEN RAISE EXCEPTION 'This ombudsman case is closed'; END IF;
    IF NEW.org_id <> OLD.org_id OR NEW.complaint_id <> OLD.complaint_id OR NEW.body_name <> OLD.body_name OR NEW.created_by IS DISTINCT FROM OLD.created_by OR NEW.created_at <> OLD.created_at THEN
      RAISE EXCEPTION 'These ombudsman case details cannot change';
    END IF;
    IF NEW.adr_case_id IS DISTINCT FROM OLD.adr_case_id AND (OLD.adr_case_id IS NOT NULL OR coalesce(current_setting('redress.ombudsman_link', true), '') <> 'on') THEN
      RAISE EXCEPTION 'Use Record the escalation to link the ADR record';
    END IF;
    IF NEW.file_sha256 IS DISTINCT FROM OLD.file_sha256 THEN NEW.file_built_at := now(); NEW.file_built_by := auth.uid();
    ELSE NEW.file_built_at := OLD.file_built_at; NEW.file_built_by := OLD.file_built_by; END IF;
    IF OLD.file_sent_on IS NOT NULL AND NEW.file_sha256 IS DISTINCT FROM OLD.file_sha256 AND NEW.file_sent_on IS NOT DISTINCT FROM OLD.file_sent_on THEN
      RAISE EXCEPTION 'The case file was already sent: record the new sending date with the new file';
    END IF;
  END IF;
  IF NEW.received_on < public.firm_date(c.org_id, c.received_at) OR NEW.received_on > today THEN RAISE EXCEPTION 'The date the ombudsman case arrived must be between the complaint''s receipt and today'; END IF;
  IF NEW.investigation_on IS NOT NULL AND (NEW.investigation_on < NEW.received_on OR NEW.investigation_on > today) THEN RAISE EXCEPTION 'Invalid investigation date'; END IF;
  IF NEW.file_due IS NOT NULL AND NEW.file_due < NEW.received_on THEN RAISE EXCEPTION 'The file due date cannot be before the case arrived'; END IF;
  IF NEW.file_sent_on IS NOT NULL AND (NEW.file_sent_on < NEW.received_on OR NEW.file_sent_on > today) THEN RAISE EXCEPTION 'Invalid file sent date'; END IF;
  IF NEW.closed_on IS NOT NULL AND (NEW.closed_on < NEW.received_on OR NEW.closed_on > today) THEN RAISE EXCEPTION 'Invalid closing date'; END IF;
  NEW.reference := btrim(NEW.reference);
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS ombudsman_case_guard ON public.ombudsman_cases;
CREATE TRIGGER ombudsman_case_guard BEFORE INSERT OR UPDATE ON public.ombudsman_cases FOR EACH ROW EXECUTE FUNCTION public.ombudsman_case_guard();

-- Timeline events, and dates mirrored into the linked ADR record while the complaint is with the ombudsman.
CREATE OR REPLACE FUNCTION public.ombudsman_case_after()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE what text;
BEGIN
  what := CASE
    WHEN TG_OP = 'INSERT' THEN 'registered'
    WHEN NEW.stage IS DISTINCT FROM OLD.stage THEN 'stage'
    WHEN NEW.file_sent_on IS DISTINCT FROM OLD.file_sent_on AND NEW.file_sent_on IS NOT NULL THEN 'file_sent'
    WHEN NEW.file_sha256 IS DISTINCT FROM OLD.file_sha256 THEN 'file_built'
    WHEN NEW.adr_case_id IS DISTINCT FROM OLD.adr_case_id THEN 'escalation_linked'
    ELSE NULL END;
  IF what IS NOT NULL THEN
    INSERT INTO public.complaint_events(org_id, complaint_id, actor, kind, detail)
    VALUES (NEW.org_id, NEW.complaint_id, auth.uid(), 'ombudsman_case', jsonb_build_object('change', what, 'body', NEW.body_name, 'reference', NEW.reference,
      'stage', NEW.stage, 'referral', NEW.referral_type, 'file_due', NEW.file_due, 'file_sent_on', NEW.file_sent_on, 'items', NEW.file_items));
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.adr_case_id IS NOT NULL AND (NEW.file_due IS DISTINCT FROM OLD.file_due OR NEW.file_sent_on IS DISTINCT FROM OLD.file_sent_on)
     AND EXISTS (SELECT 1 FROM public.complaints x WHERE x.id = NEW.complaint_id AND x.status = 'escalated_to_adr') THEN
    UPDATE public.adr_cases SET firm_response_due = coalesce(NEW.file_due, firm_response_due), firm_response_sent_on = coalesce(NEW.file_sent_on, firm_response_sent_on)
    WHERE id = NEW.adr_case_id AND org_id = NEW.org_id;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS ombudsman_case_after ON public.ombudsman_cases;
CREATE TRIGGER ombudsman_case_after AFTER INSERT OR UPDATE ON public.ombudsman_cases FOR EACH ROW EXECUTE FUNCTION public.ombudsman_case_after();

-- Create (or link the existing) ADR escalation record for an ombudsman case the ombudsman is dealing with.
CREATE OR REPLACE FUNCTION public.ombudsman_record_escalation(_org uuid, _case uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE o public.ombudsman_cases; c public.complaints; a uuid;
BEGIN
  SELECT * INTO o FROM public.ombudsman_cases WHERE id = _case AND org_id = _org FOR UPDATE;
  IF o.id IS NULL THEN RAISE EXCEPTION 'Ombudsman case unavailable'; END IF;
  SELECT * INTO c FROM public.complaints WHERE id = o.complaint_id;
  IF auth.uid() IS NULL OR NOT (public.has_org_role(_org, ARRAY['org_admin','complaints_manager']::public.app_role[]) OR (public.has_org_role(_org, ARRAY['agent']::public.app_role[]) AND c.assigned_to = auth.uid())) THEN
    RAISE EXCEPTION 'Only the handler, Team Leads and Org Admins can record the escalation';
  END IF;
  IF o.adr_case_id IS NOT NULL THEN RETURN o.adr_case_id; END IF;
  SELECT id INTO a FROM public.adr_cases WHERE complaint_id = o.complaint_id;
  IF a IS NULL THEN
    INSERT INTO public.adr_cases(org_id, complaint_id, adr_reference, escalated_on, firm_notified_on, firm_response_due, firm_response_sent_on, decision)
    VALUES (_org, o.complaint_id, o.reference, o.received_on, o.received_on, o.file_due, o.file_sent_on, 'pending') RETURNING id INTO a;
  END IF;
  PERFORM set_config('redress.ombudsman_link', 'on', true);
  UPDATE public.ombudsman_cases SET adr_case_id = a, referral_type = 'ready' WHERE id = o.id;
  PERFORM set_config('redress.ombudsman_link', '', true);
  RETURN a;
END $$;
REVOKE ALL ON FUNCTION public.ombudsman_record_escalation(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ombudsman_record_escalation(uuid, uuid) TO authenticated;

-- Access: members read (restricted cases stay restricted); the handler, Team Leads and Org Admins write; nothing is deleted.
DROP TRIGGER IF EXISTS audit_capture ON public.ombudsman_cases;
CREATE TRIGGER audit_capture AFTER INSERT OR UPDATE OR DELETE ON public.ombudsman_cases FOR EACH ROW EXECUTE FUNCTION public.audit_capture();
DROP TRIGGER IF EXISTS privacy_ombudsman_guard ON public.ombudsman_cases;
CREATE TRIGGER privacy_ombudsman_guard BEFORE INSERT OR UPDATE ON public.ombudsman_cases FOR EACH ROW EXECUTE FUNCTION public.privacy_child_guard();
ALTER TABLE public.ombudsman_cases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ombudsman_cases FROM PUBLIC;
DO $do$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE 'REVOKE ALL ON public.ombudsman_cases FROM anon'; END IF;
END $do$;
GRANT SELECT, INSERT, UPDATE ON public.ombudsman_cases TO authenticated;
DROP POLICY IF EXISTS ombudsman_cases_read ON public.ombudsman_cases;
CREATE POLICY ombudsman_cases_read ON public.ombudsman_cases FOR SELECT TO authenticated USING (public.is_org_member(org_id));
DROP POLICY IF EXISTS ombudsman_cases_insert ON public.ombudsman_cases;
CREATE POLICY ombudsman_cases_insert ON public.ombudsman_cases FOR INSERT TO authenticated WITH CHECK (
  public.has_org_role(org_id, ARRAY['org_admin','complaints_manager']::public.app_role[])
  OR (public.has_org_role(org_id, ARRAY['agent']::public.app_role[]) AND EXISTS (SELECT 1 FROM public.complaints x WHERE x.id = complaint_id AND x.org_id = ombudsman_cases.org_id AND x.assigned_to = auth.uid())));
DROP POLICY IF EXISTS ombudsman_cases_update ON public.ombudsman_cases;
CREATE POLICY ombudsman_cases_update ON public.ombudsman_cases FOR UPDATE TO authenticated USING (
  public.has_org_role(org_id, ARRAY['org_admin','complaints_manager']::public.app_role[])
  OR (public.has_org_role(org_id, ARRAY['agent']::public.app_role[]) AND EXISTS (SELECT 1 FROM public.complaints x WHERE x.id = complaint_id AND x.org_id = ombudsman_cases.org_id AND x.assigned_to = auth.uid())))
  WITH CHECK (
  public.has_org_role(org_id, ARRAY['org_admin','complaints_manager']::public.app_role[])
  OR (public.has_org_role(org_id, ARRAY['agent']::public.app_role[]) AND EXISTS (SELECT 1 FROM public.complaints x WHERE x.id = complaint_id AND x.org_id = ombudsman_cases.org_id AND x.assigned_to = auth.uid())));
DROP POLICY IF EXISTS case_restriction ON public.ombudsman_cases;
CREATE POLICY case_restriction ON public.ombudsman_cases AS RESTRICTIVE FOR ALL TO authenticated USING (public.can_view_case(org_id, complaint_id));

-- Demo: FOS investigation with the file due soon (Emily Carter), an FSPO Summary of Complaint (Orla Fitzgerald),
-- a Banco de España request for the firm's comments (Javier Martín), and a FOS referral that came too early (Ruth Ellison).
DO $do$ DECLARE d text;
  anchor text := E'\n\n  PERFORM public.demo_seed_act_as(NULL);\n  UPDATE public.organisations SET qa_sample_pct = 10 WHERE id = o;';
  added text := $p$

  -- Ombudsman cases: intake, triage and case files.
  PERFORM public.demo_seed_act_as(mgr);
  INSERT INTO public.ombudsman_cases(org_id, complaint_id, reference, received_on, referral_type, stage, investigation_on, file_due, position_summary)
  SELECT o, x.id, 'FOS-26-4418377', a.escalated_on, 'ready', 'investigation', a.firm_notified_on, a.firm_response_due,
    'We accept that the scam warning shown before the second payment was generic. We do not accept that the first payment was unusual for this account. We have offered to refund 50% of the second payment with 8% simple interest; the customer declined.'
  FROM public.complaints x JOIN public.adr_cases a ON a.complaint_id = x.id WHERE x.org_id = o AND x.complainant_name = 'Emily Carter';
  INSERT INTO public.ombudsman_cases(org_id, complaint_id, reference, received_on, referral_type, stage, file_due)
  SELECT o, x.id, 'FSPO/26/031274', public.firm_date(o, now()) - 3, 'ready', 'investigation', public.firm_date(o, now()) + 17
  FROM public.complaints x WHERE x.org_id = o AND x.complainant_name = 'Orla Fitzgerald';
  INSERT INTO public.ombudsman_cases(org_id, complaint_id, reference, received_on, referral_type, stage, file_due)
  SELECT o, x.id, 'BdE R-202618842', public.firm_date(o, now()) - 1, 'ready', 'referred', public.firm_date(o, now()) + 14
  FROM public.complaints x WHERE x.org_id = o AND x.complainant_name = 'Javier Martín';
  INSERT INTO public.ombudsman_cases(org_id, complaint_id, reference, received_on, referral_type, stage)
  SELECT o, x.id, 'FOS-26-4420915', public.firm_date(o, now()), 'premature', 'referred'
  FROM public.complaints x WHERE x.org_id = o AND x.complainant_name = 'Ruth Ellison';
  FOR rc IN SELECT oc.id FROM public.ombudsman_cases oc WHERE oc.org_id = o AND oc.referral_type = 'ready' LOOP
    PERFORM public.ombudsman_record_escalation(o, rc);
  END LOOP;$p$;
BEGIN
  d := pg_get_functiondef('public.demo_seed()'::regprocedure);
  IF position('Ombudsman cases: intake, triage and case files' in d) > 0 THEN RETURN; END IF;
  IF position(anchor in d) = 0 THEN RAISE EXCEPTION 'demo_seed: expected text not found'; END IF;
  EXECUTE replace(d, anchor, added || anchor);
END $do$;
