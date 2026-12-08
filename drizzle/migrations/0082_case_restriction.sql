-- Case-level restriction (upgrade 27). Safe to re-run.
--   A Team Lead or Org Admin can restrict a complaint (for example one naming a member of staff, a VIP or a
--   case under legal review). A restricted complaint, and everything attached to it (timeline, letters,
--   attachments, QA, ADR, support needs, portal, disputes, remediation rows, notifications), is visible only
--   to Org Admins, Team Leads, the assigned handler and people given access by name. Everyone else gets
--   "no rows", so queues, searches, reports and customer history leave it out for them.
--   Restricting and granting go through RPCs that need a reason and add a timeline event; the columns cannot
--   be changed directly. Removing the restriction removes the named access.

ALTER TABLE public.complaints ADD COLUMN IF NOT EXISTS restricted boolean NOT NULL DEFAULT false;
ALTER TABLE public.complaints ADD COLUMN IF NOT EXISTS restricted_reason text;
ALTER TABLE public.complaints ADD COLUMN IF NOT EXISTS restricted_by uuid;
ALTER TABLE public.complaints ADD COLUMN IF NOT EXISTS restricted_at timestamptz;
DO $do$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'complaints_restriction_reason') THEN
    ALTER TABLE public.complaints ADD CONSTRAINT complaints_restriction_reason CHECK (NOT restricted OR length(btrim(coalesce(restricted_reason, ''))) BETWEEN 10 AND 500);
  END IF;
END $do$;

CREATE TABLE IF NOT EXISTS public.case_access (
  org_id uuid NOT NULL REFERENCES public.organisations(id),
  complaint_id uuid NOT NULL REFERENCES public.complaints(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 5 AND 500),
  granted_by uuid,
  granted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (complaint_id, user_id)
);
CREATE INDEX IF NOT EXISTS case_access_user ON public.case_access (org_id, user_id);
DROP TRIGGER IF EXISTS audit_capture ON public.case_access;
CREATE TRIGGER audit_capture AFTER INSERT OR UPDATE OR DELETE ON public.case_access FOR EACH ROW EXECUTE FUNCTION public.audit_capture();
ALTER TABLE public.case_access ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.case_access FROM PUBLIC;
DO $do$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE 'REVOKE ALL ON public.case_access FROM anon'; END IF;
END $do$;
GRANT SELECT ON public.case_access TO authenticated;
DROP POLICY IF EXISTS case_access_read ON public.case_access;
CREATE POLICY case_access_read ON public.case_access FOR SELECT TO authenticated USING (
  public.is_org_member(org_id) AND (user_id = auth.uid() OR public.has_org_role(org_id, ARRAY['org_admin','complaints_manager']::public.app_role[])));

-- Who may see one case. NULL case (e.g. a remediation row with no complaint) is never restricted.
CREATE OR REPLACE FUNCTION public.can_view_case(_org uuid, _case uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT _case IS NULL OR EXISTS (SELECT 1 FROM public.complaints c WHERE c.id = _case AND c.org_id = _org AND (
    NOT c.restricted
    OR public.has_org_role(_org, ARRAY['org_admin','complaints_manager']::public.app_role[])
    OR (c.assigned_to = auth.uid() AND public.is_org_member(_org))
    OR (public.is_org_member(_org) AND EXISTS (SELECT 1 FROM public.case_access a WHERE a.complaint_id = c.id AND a.user_id = auth.uid()))))
$$;
REVOKE ALL ON FUNCTION public.can_view_case(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_view_case(uuid, uuid) TO authenticated;

-- Notifications, @mentions and note recipients follow the same rule (agents named on a restricted case count).
CREATE OR REPLACE FUNCTION public.can_read_mention_case(_org uuid, _case uuid, _user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.org_members m JOIN public.complaints c ON c.org_id = m.org_id
    WHERE m.org_id = _org AND c.id = _case AND m.user_id = _user AND m.active
      AND (m.role IN ('org_admin','complaints_manager','qa_reviewer','read_only') OR (m.role = 'agent' AND (c.assigned_to = _user OR (c.restricted AND EXISTS (SELECT 1 FROM public.case_access a WHERE a.complaint_id = c.id AND a.user_id = _user)))))
      AND (NOT c.restricted OR m.role IN ('org_admin','complaints_manager') OR c.assigned_to = _user OR EXISTS (SELECT 1 FROM public.case_access a WHERE a.complaint_id = c.id AND a.user_id = _user)))
$$;

-- The complaint itself (unrestricted rows never call the helper; the helper is SECURITY DEFINER, so no recursion).
DROP POLICY IF EXISTS complaints_restriction ON public.complaints;
CREATE POLICY complaints_restriction ON public.complaints AS RESTRICTIVE FOR ALL TO authenticated USING (NOT restricted OR public.can_view_case(org_id, id));

-- Everything hanging off a complaint.
DO $do$ DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['adr_cases','complaint_attachments','complaint_clock_pauses','complaint_events','complaint_reopenings','complaint_triage','complaint_vulnerability','letters','payment_disputes','portal_links','portal_messages','qa_reviews','remediation_customers','reopen_requests'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS case_restriction ON public.%I', t);
      EXECUTE format('CREATE POLICY case_restriction ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (public.can_view_case(org_id, complaint_id))', t);
    END IF;
  END LOOP;
END $do$;

-- The restriction columns change only through set_case_restriction.
CREATE OR REPLACE FUNCTION public.complaint_restriction_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF coalesce(current_setting('redress.case_restriction', true), '') <> 'on' THEN
    IF TG_OP = 'INSERT' AND (NEW.restricted OR NEW.restricted_reason IS NOT NULL) THEN RAISE EXCEPTION 'Restrict the complaint after it is created'; END IF;
    IF TG_OP = 'UPDATE' AND (NEW.restricted IS DISTINCT FROM OLD.restricted OR NEW.restricted_reason IS DISTINCT FROM OLD.restricted_reason OR NEW.restricted_by IS DISTINCT FROM OLD.restricted_by OR NEW.restricted_at IS DISTINCT FROM OLD.restricted_at) THEN
      RAISE EXCEPTION 'Use Restrict access to change who can see this complaint';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS complaint_restriction_guard ON public.complaints;
CREATE TRIGGER complaint_restriction_guard BEFORE INSERT OR UPDATE ON public.complaints FOR EACH ROW EXECUTE FUNCTION public.complaint_restriction_guard();

CREATE OR REPLACE FUNCTION public.set_case_restriction(_org uuid, _case uuid, _restricted boolean, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.complaints; why text := btrim(coalesce(_reason, ''));
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_org_role(_org, ARRAY['org_admin','complaints_manager']::public.app_role[]) THEN RAISE EXCEPTION 'Only Team Leads and Org Admins can restrict complaints'; END IF;
  SELECT * INTO c FROM public.complaints WHERE id = _case AND org_id = _org FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'Complaint unavailable'; END IF;
  IF length(why) < 10 OR length(why) > 500 THEN RAISE EXCEPTION 'Give a reason of 10 to 500 characters'; END IF;
  IF c.restricted = coalesce(_restricted, false) THEN RAISE EXCEPTION '%', CASE WHEN c.restricted THEN 'This complaint is already restricted' ELSE 'This complaint is not restricted' END; END IF;
  PERFORM set_config('redress.case_restriction', 'on', true);
  IF _restricted THEN
    UPDATE public.complaints SET restricted = true, restricted_reason = why, restricted_by = auth.uid(), restricted_at = now() WHERE id = _case;
  ELSE
    UPDATE public.complaints SET restricted = false, restricted_reason = NULL, restricted_by = NULL, restricted_at = NULL WHERE id = _case;
    DELETE FROM public.case_access WHERE complaint_id = _case;
  END IF;
  PERFORM set_config('redress.case_restriction', '', true);
  INSERT INTO public.complaint_events(org_id, complaint_id, actor, kind, detail)
  VALUES (_org, _case, auth.uid(), 'restriction', jsonb_build_object('restricted', coalesce(_restricted, false), 'reason', why));
END $$;

CREATE OR REPLACE FUNCTION public.grant_case_access(_org uuid, _case uuid, _user uuid, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.complaints; why text := btrim(coalesce(_reason, ''));
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_org_role(_org, ARRAY['org_admin','complaints_manager']::public.app_role[]) THEN RAISE EXCEPTION 'Only Team Leads and Org Admins can give access'; END IF;
  SELECT * INTO c FROM public.complaints WHERE id = _case AND org_id = _org;
  IF c.id IS NULL THEN RAISE EXCEPTION 'Complaint unavailable'; END IF;
  IF NOT c.restricted THEN RAISE EXCEPTION 'Restrict the complaint first; everyone in the firm can already see it'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.org_members WHERE org_id = _org AND user_id = _user AND active) THEN RAISE EXCEPTION 'Choose an active member of the firm'; END IF;
  IF length(why) < 5 OR length(why) > 500 THEN RAISE EXCEPTION 'Give a reason of 5 to 500 characters'; END IF;
  IF EXISTS (SELECT 1 FROM public.case_access WHERE complaint_id = _case AND user_id = _user) THEN RAISE EXCEPTION 'This person already has access'; END IF;
  INSERT INTO public.case_access(org_id, complaint_id, user_id, reason, granted_by) VALUES (_org, _case, _user, why, auth.uid());
  INSERT INTO public.complaint_events(org_id, complaint_id, actor, kind, detail)
  VALUES (_org, _case, auth.uid(), 'case_access', jsonb_build_object('change', 'granted', 'user', _user, 'reason', why));
END $$;

CREATE OR REPLACE FUNCTION public.revoke_case_access(_org uuid, _case uuid, _user uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_org_role(_org, ARRAY['org_admin','complaints_manager']::public.app_role[]) THEN RAISE EXCEPTION 'Only Team Leads and Org Admins can remove access'; END IF;
  DELETE FROM public.case_access WHERE org_id = _org AND complaint_id = _case AND user_id = _user;
  IF NOT FOUND THEN RAISE EXCEPTION 'This person has no named access'; END IF;
  INSERT INTO public.complaint_events(org_id, complaint_id, actor, kind, detail)
  VALUES (_org, _case, auth.uid(), 'case_access', jsonb_build_object('change', 'removed', 'user', _user));
END $$;

DO $do$ DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.set_case_restriction(uuid, uuid, boolean, text)','public.grant_case_access(uuid, uuid, uuid, text)','public.revoke_case_access(uuid, uuid, uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
  END LOOP;
END $do$;

-- Demo: one restricted complaint (names a member of staff), with the QA reviewer given access by name.
DO $do$ DECLARE d text;
  anchor text := E'\n\n  PERFORM public.demo_seed_act_as(NULL);\n  UPDATE public.organisations SET qa_sample_pct = 10 WHERE id = o;';
  added text := $p$

  -- Case restriction: a complaint naming a member of staff, visible to named people only.
  PERFORM public.demo_seed_act_as(mgr);
  SELECT x.id INTO rc FROM public.complaints x WHERE x.org_id = o AND x.complainant_name = 'Tomasz Kamiński';
  IF rc IS NOT NULL THEN
    PERFORM public.set_case_restriction(o, rc, true, 'The customer names a member of our staff; an internal conduct review is running.');
    PERFORM public.grant_case_access(o, rc, qa, 'Second-line review of the final response.');
  END IF;$p$;
BEGIN
  d := pg_get_functiondef('public.demo_seed()'::regprocedure);
  IF position('Case restriction: a complaint naming a member of staff' in d) > 0 THEN RETURN; END IF;
  IF position(anchor in d) = 0 THEN RAISE EXCEPTION 'demo_seed: expected text not found'; END IF;
  EXECUTE replace(d, anchor, added || anchor);
END $do$;
