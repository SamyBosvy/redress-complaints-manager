-- Fixes from the 24 Dec 2026 code review. Idempotent.

-- 1) References: number from the references already used that year, not from received dates.
--    Correcting a received date into another year freed its number and blocked every later insert.
--    A complaint logged as closed (import) must say when it was closed: retention and reports count from that date.
DO $$
DECLARE def text;
  old_seq constant text := E'WHERE org_id = NEW.org_id AND extract(year FROM received_at) = yr;';
  old_ref constant text := E'  NEW.created_by := COALESCE(NEW.created_by, auth.uid());';
BEGIN
  def := pg_get_functiondef('public.complaints_before_insert()'::regprocedure);
  IF position('reference LIKE' in def) = 0 THEN
    IF position(old_seq in def) = 0 OR position(old_ref in def) = 0 THEN RAISE EXCEPTION 'complaints_before_insert anchor not found'; END IF;
    def := replace(def, old_seq, E'WHERE org_id = NEW.org_id AND reference LIKE ''RDR-'' || yr || ''-%'';');
    def := replace(def, old_ref, old_ref || E'\n  IF NEW.status = ''closed'' THEN\n    IF NEW.closed_at IS NULL THEN RAISE EXCEPTION ''A closed complaint needs its closing date''; END IF;\n    IF NEW.closed_at < NEW.received_at OR NEW.closed_at > now() THEN RAISE EXCEPTION ''The closing date must be between receipt and today''; END IF;\n  ELSE NEW.closed_at := NULL; END IF;');
    EXECUTE def;
  END IF;
END $$;

-- 2) Deadline notices: the deadline in force, running clocks only (same rule as the queue and Workload).
--    While a Spanish clock is paused the case is overdue only if it would be even with the paused days credited.
CREATE OR REPLACE FUNCTION public.notification_deadline_job(_at timestamp with time zone DEFAULT now())
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE c record; p public.complaint_clock_pauses; d date; d0 date; due date; days integer; k text; recipient uuid; total integer := 0; changed integer;
BEGIN
  FOR c IN SELECT case_row.*, CASE WHEN case_row.holding_sent_at IS NOT NULL THEN case_row.extended_due ELSE case_row.final_due END AS due_in_force,
      CASE WHEN case_row.holding_sent_at IS NOT NULL THEN r.extended_unit ELSE r.final_unit END AS due_unit
    FROM public.complaints case_row LEFT JOIN public.rule_sets r ON r.id = case_row.rule_set_id
    WHERE case_row.status IN ('received','acknowledged','under_investigation','holding_response_sent','pending_qa','reopened')
      AND case_row.anonymised_at IS NULL AND NOT case_row.privacy_processing LOOP
    d := public.firm_date(c.org_id, _at);
    due := c.due_in_force;
    SELECT * INTO p FROM public.complaint_clock_pauses x WHERE x.complaint_id = c.id AND x.org_id = c.org_id AND x.ended_at IS NULL;
    IF p.id IS NOT NULL THEN
      d0 := public.firm_date(c.org_id, p.started_at);
      days := least(greatest(d - d0, 0), 10);
      due := public.pause_shift(c.org_id, c.country_code, due, coalesce(c.due_unit, 'business_days'), days, greatest(public.business_days_between(c.org_id, c.country_code, d0, d0 + days), 0));
    END IF;
    k := CASE
      WHEN due < d OR (c.status = 'received' AND c.ack_due < d AND NOT EXISTS (SELECT 1 FROM public.letters l WHERE l.org_id = c.org_id AND l.complaint_id = c.id AND l.kind = 'acknowledgement' AND l.sent_at IS NOT NULL)) THEN 'deadline_overdue'
      WHEN p.id IS NULL AND due BETWEEN d AND public.add_business_days(c.org_id, c.country_code, d, 3) THEN 'deadline_at_risk'
      ELSE NULL END;
    IF k IS NULL THEN CONTINUE; END IF;
    FOR recipient IN SELECT m.user_id FROM public.org_members m WHERE m.org_id = c.org_id AND m.active AND ((c.assigned_to IS NOT NULL AND m.user_id = c.assigned_to) OR (c.assigned_to IS NULL AND m.role = 'complaints_manager')) LOOP
      INSERT INTO public.notifications(org_id, user_id, kind, title, complaint_id, link_path, dedupe_key, created_at)
      VALUES (c.org_id, recipient, k, CASE WHEN k = 'deadline_overdue' THEN 'Response deadline overdue: ' ELSE 'Final response due within 3 business days: ' END || c.reference, c.id, '/app/c/' || c.id::text, k || ':' || c.id::text || ':' || d::text, _at)
      ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;
      GET DIAGNOSTICS changed = ROW_COUNT; total := total + changed;
    END LOOP;
  END LOOP;
  RETURN total;
END $function$;

-- 3) Paused days (Spain, Ley 44/2002 art. 29 quater) survive Edit details, by the same rule as recalculate_complaint (0075),
--    which stays as it is so that 0075 and 0076 can still be re-run.
CREATE OR REPLACE FUNCTION public.credit_clock_pauses(_org uuid, _case uuid, _country text, _deadlines jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE r public.rule_sets; days integer; bdays integer;
BEGIN
  IF _country IS DISTINCT FROM 'ES' THEN RETURN _deadlines; END IF;
  SELECT coalesce(sum(credited_days), 0), coalesce(sum(credited_business_days), 0) INTO days, bdays
    FROM public.complaint_clock_pauses WHERE org_id = _org AND complaint_id = _case AND ended_at IS NOT NULL;
  IF days = 0 THEN RETURN _deadlines; END IF;
  SELECT * INTO r FROM public.rule_sets WHERE id = (_deadlines->>'rule_set_id')::uuid AND org_id = _org;
  RETURN _deadlines || jsonb_build_object(
    'final_due', public.pause_shift(_org, _country, (_deadlines->>'final_due')::date, coalesce(r.final_unit, 'business_days'), days, bdays),
    'extended_due', public.pause_shift(_org, _country, (_deadlines->>'extended_due')::date, coalesce(r.extended_unit, 'business_days'), days, bdays));
END $function$;
REVOKE EXECUTE ON FUNCTION public.credit_clock_pauses(uuid, uuid, text, jsonb) FROM PUBLIC, anon, authenticated;

DO $$
DECLARE def text;
  anchor constant text := 'deadlines:=public.complaint_deadlines_from(_org,n.country_code,n.product::text,n.received_at,n.customer_sent_on);';
BEGIN
  def := pg_get_functiondef('public.edit_complaint_details(uuid,uuid,jsonb,text)'::regprocedure);
  IF position('credit_clock_pauses' in def) = 0 THEN
    IF position(anchor in def) = 0 THEN RAISE EXCEPTION 'edit_complaint_details anchor not found'; END IF;
    EXECUTE replace(def, anchor, anchor || ' deadlines:=public.credit_clock_pauses(_org,_case,n.country_code,deadlines);');
  END IF;
END $$;

-- 4) Deadlines, closing dates and the outcome of a closed case change only through the app's own steps.
--    Named aa_ so it runs first and sees what the client sent, before complaints_bu sets closed_at itself.
CREATE OR REPLACE FUNCTION public.complaint_protected_fields_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN RETURN NEW; END IF;
  IF (NEW.rule_set_id, NEW.ack_due, NEW.final_due, NEW.extended_due, NEW.closed_at)
     IS DISTINCT FROM (OLD.rule_set_id, OLD.ack_due, OLD.final_due, OLD.extended_due, OLD.closed_at) THEN
    RAISE EXCEPTION 'Deadlines and closing dates are set by Redress: use Edit details or Recalculate';
  END IF;
  -- send_letter (0088) runs as the caller and records the first holding letter.
  IF (NEW.holding_sent_at, NEW.holding_reason) IS DISTINCT FROM (OLD.holding_sent_at, OLD.holding_reason)
     AND NOT (OLD.holding_sent_at IS NULL AND NEW.holding_sent_at = now() AND NEW.status = 'holding_response_sent'
       AND EXISTS (SELECT 1 FROM public.letters l WHERE l.org_id = OLD.org_id AND l.complaint_id = OLD.id AND l.kind = 'holding' AND l.status = 'sent')) THEN
    RAISE EXCEPTION 'The holding response is recorded by sending the holding letter';
  END IF;
  IF OLD.status = 'closed' AND (NEW.outcome, NEW.redress_amount, NEW.redress_currency, NEW.redress_none, NEW.goodwill_amount, NEW.goodwill_currency, NEW.goodwill_none, NEW.root_cause_id, NEW.root_cause_category, NEW.root_cause_note, NEW.adr_rights_given, NEW.withdrawal_reason)
     IS DISTINCT FROM (OLD.outcome, OLD.redress_amount, OLD.redress_currency, OLD.redress_none, OLD.goodwill_amount, OLD.goodwill_currency, OLD.goodwill_none, OLD.root_cause_id, OLD.root_cause_category, OLD.root_cause_note, OLD.adr_rights_given, OLD.withdrawal_reason) THEN
    RAISE EXCEPTION 'This complaint is closed: reopen it to change the outcome';
  END IF;
  RETURN NEW;
END $function$;
DROP TRIGGER IF EXISTS aa_complaint_protected_fields ON public.complaints;
CREATE TRIGGER aa_complaint_protected_fields BEFORE UPDATE ON public.complaints FOR EACH ROW EXECUTE FUNCTION public.complaint_protected_fields_guard();

-- 5) The audit log follows case restriction: Compliance sees no entry of a restricted case it was not named on.
CREATE OR REPLACE FUNCTION public.can_view_audit_entry(_org uuid, _table text, _row text, _before jsonb, _after jsonb)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT public.has_org_role(_org, ARRAY['org_admin','complaints_manager']::public.app_role[])
    OR NOT EXISTS (SELECT 1 FROM public.complaints c
      WHERE c.org_id = _org AND c.restricted AND NOT public.can_view_case(_org, c.id)
        AND c.id::text = CASE WHEN _table = 'complaints' THEN _row ELSE coalesce(_after->>'complaint_id', _before->>'complaint_id') END)
$function$;
REVOKE EXECUTE ON FUNCTION public.can_view_audit_entry(uuid, text, text, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_audit_entry(uuid, text, text, jsonb, jsonb) TO authenticated, service_role;
DROP POLICY IF EXISTS audit_case_restriction ON public.audit_log;
CREATE POLICY audit_case_restriction ON public.audit_log AS RESTRICTIVE FOR SELECT TO authenticated
  USING (public.can_view_audit_entry(org_id, table_name, row_id, before, after));

-- 6) Erasure also removes the customer's details and free text held outside the complaint, its letters and notes.
--    True only inside privacy_anonymise_case, for the case already claimed for privacy processing.
CREATE OR REPLACE FUNCTION public.erasing_case(_case uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT coalesce(current_setting('redress.erase_case', true) = _case::text, false)
     AND EXISTS (SELECT 1 FROM public.complaints WHERE id = _case AND privacy_processing)
$function$;
REVOKE EXECUTE ON FUNCTION public.erasing_case(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.erasing_case(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.reopenings_immutable()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF public.erasing_case(OLD.complaint_id) AND to_jsonb(NEW) - 'reason' = to_jsonb(OLD) - 'reason' THEN RETURN NEW; END IF;
  END IF;
  RAISE EXCEPTION 'Reopening records are append-only';
END $function$;

DO $$
DECLARE def text; f text; anchor text; addition text;
BEGIN
  FOR f, anchor, addition IN SELECT * FROM (VALUES
    ('payment_dispute_guard()', 'IF c.id IS NULL THEN RAISE EXCEPTION ''Complaint unavailable''; END IF;', E'\n  IF TG_OP = ''UPDATE'' AND public.erasing_case(NEW.complaint_id) THEN RETURN NEW; END IF;'),
    ('app_scam_claim_guard()', 'IF c.id IS NULL THEN RAISE EXCEPTION ''Complaint unavailable''; END IF;', E'\n  IF TG_OP = ''UPDATE'' AND public.erasing_case(NEW.complaint_id) THEN RETURN NEW; END IF;'),
    ('payment_dispute_event()', E'AS $function$\nBEGIN', E'\n  IF public.erasing_case(NEW.complaint_id) THEN RETURN NEW; END IF;'),
    ('remediation_customer_guard()', E'DECLARE p public.remediation_programmes;\nBEGIN', E'\n  IF TG_OP = ''UPDATE'' AND public.erasing_case(OLD.complaint_id) THEN RETURN NEW; END IF;')
  ) v(a, b, c) LOOP
    def := pg_get_functiondef(('public.' || f)::regprocedure);
    IF position('erasing_case' in def) = 0 THEN
      IF position(anchor in def) = 0 THEN RAISE EXCEPTION '% anchor not found', f; END IF;
      EXECUTE replace(def, anchor, anchor || addition);
    END IF;
  END LOOP;
END $$;

-- What stays of a timeline entry: what happened and when, without anyone's words or details.
CREATE OR REPLACE FUNCTION public.erased_event_detail(_kind text, _detail jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT CASE WHEN d ? 'changes' THEN d || jsonb_build_object('changes', (SELECT coalesce(jsonb_object_agg(key, value), '{}'::jsonb) FROM jsonb_each(CASE WHEN jsonb_typeof(d->'changes') = 'object' THEN d->'changes' ELSE '{}'::jsonb END)
      WHERE key IN ('country_code','language','channel','product','category','duty_outcome','vulnerability_failure','received_at','customer_sent_on','rule_set_id','ack_due','final_due','extended_due','regulated','complainant_type','unregulated_reason'))) ELSE d END
  FROM (SELECT (CASE WHEN _kind LIKE 'reopen%' THEN _detail - 'text' ELSE _detail END - ARRAY['reason','comment','note']) #- '{after,withdrawal_reason}' #- '{before,withdrawal_reason}' AS d) x
$function$;
REVOKE EXECUTE ON FUNCTION public.erased_event_detail(text, jsonb) FROM PUBLIC, anon, authenticated;

DO $$
DECLARE def text;
  ev constant text := 'UPDATE public.complaint_events SET detail=CASE WHEN kind=''qa_returned'' THEN detail-''reason''-''comment'' ELSE detail-''reason'' END WHERE complaint_id=_case AND org_id=_org;';
  main constant text := 'root_cause_note=NULL,root_cause_category=NULL,anonymised_at=now()';
  ending constant text := ' INSERT INTO public.privacy_operations';
BEGIN
  def := pg_get_functiondef('public.privacy_anonymise_case(uuid,uuid,text,uuid,boolean)'::regprocedure);
  IF position('redress.erase_case' in def) = 0 THEN
    IF position(ev in def) = 0 OR position(main in def) = 0 OR position(ending in def) = 0 THEN RAISE EXCEPTION 'privacy_anonymise_case anchor not found'; END IF;
    def := replace(def, ev, $q$PERFORM set_config('redress.erase_case',_case::text,true); PERFORM set_config('redress.case_restriction','on',true); PERFORM set_config('redress.quick_case',_case::text,true); PERFORM set_config('redress.classify_case',_case::text,true);
 UPDATE public.complaint_events SET detail=public.erased_event_detail(kind,detail) WHERE complaint_id=_case AND org_id=_org;
 UPDATE public.complaint_reopenings SET reason='Personal data removed' WHERE complaint_id=_case AND org_id=_org;
 UPDATE public.reopen_requests SET reason='Personal data removed',decision_note=CASE WHEN decision_note IS NOT NULL THEN 'Personal data removed' END WHERE complaint_id=_case AND org_id=_org;
 UPDATE public.complaint_clock_pauses SET reason='Personal data removed' WHERE complaint_id=_case AND org_id=_org;
 UPDATE public.case_access SET reason='Personal data removed' WHERE complaint_id=_case AND org_id=_org;
 UPDATE public.payment_disputes SET note=NULL,dispute_ref=NULL,withheld_grounds=CASE WHEN withheld_grounds IS NOT NULL THEN 'Personal data removed' END WHERE complaint_id=_case AND org_id=_org;
 UPDATE public.app_scam_claims SET stop_reason=CASE WHEN stop_reason IS NOT NULL THEN 'Personal data removed' END,reject_note=CASE WHEN reject_note IS NOT NULL THEN 'Personal data removed' END WHERE complaint_id=_case AND org_id=_org;
 UPDATE public.remediation_customers SET customer_name='Anonymised customer',customer_ref=NULL,note=CASE WHEN note IS NOT NULL THEN 'Personal data removed' END WHERE complaint_id=_case AND org_id=_org;$q$);
    def := replace(def, main, $q$root_cause_note=NULL,root_cause_category=NULL,withdrawal_reason=CASE WHEN withdrawal_reason IS NOT NULL THEN 'Personal data removed' END,quick_acceptance_note=CASE WHEN quick_acceptance_note IS NOT NULL THEN 'Personal data removed' END,unregulated_note=CASE WHEN unregulated_note IS NOT NULL THEN 'Personal data removed' END,restricted_reason=CASE WHEN restricted_reason IS NOT NULL THEN 'Personal data removed' END,anonymised_at=now()$q$);
    def := replace(def, ending, $q$ PERFORM set_config('redress.erase_case','',true); PERFORM set_config('redress.case_restriction','',true); PERFORM set_config('redress.quick_case','',true); PERFORM set_config('redress.classify_case','',true);
$q$ || ending);
    EXECUTE def;
  END IF;
  -- The erasure's own audit entries must not copy the text it removes. Earlier entries stay as they are.
  def := pg_get_functiondef('public.audit_capture()'::regprocedure);
  IF position('redress.erase_case' in def) = 0 THEN
    IF position('IF TG_OP=''UPDATE'' AND o=n THEN RETURN NEW; END IF;' in def) = 0 THEN RAISE EXCEPTION 'audit_capture anchor not found'; END IF;
    EXECUTE replace(def, 'IF TG_OP=''UPDATE'' AND o=n THEN RETURN NEW; END IF;', $q$IF TG_OP='UPDATE' AND o=n THEN RETURN NEW; END IF; IF coalesce(current_setting('redress.erase_case',true),'')<>'' THEN o:=o-ARRAY['reason','decision_note','note','dispute_ref','withheld_grounds','stop_reason','reject_note','customer_name','customer_ref','body','comment','position_summary','withdrawal_reason','quick_acceptance_note','unregulated_note','restricted_reason']; n:=n-ARRAY['reason','decision_note','note','dispute_ref','withheld_grounds','stop_reason','reject_note','customer_name','customer_ref','body','comment','position_summary','withdrawal_reason','quick_acceptance_note','unregulated_note','restricted_reason']; END IF;$q$);
  END IF;
  -- Three more free-text fields on the complaint: claiming a case for erasure would otherwise copy them.
  def := pg_get_functiondef('public.audit_minimise(text,jsonb)'::regprocedure);
  IF position('unregulated_note' in def) = 0 THEN
    IF position('''root_cause_category'',''withdrawal_reason'']' in def) = 0 THEN RAISE EXCEPTION 'audit_minimise anchor not found'; END IF;
    EXECUTE replace(def, '''root_cause_category'',''withdrawal_reason'']', '''root_cause_category'',''withdrawal_reason'',''quick_acceptance_note'',''unregulated_note'',''restricted_reason'']');
  END IF;
END $$;
