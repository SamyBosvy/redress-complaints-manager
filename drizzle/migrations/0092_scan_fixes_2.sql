-- Scan fixes (15 Dec 2026):
-- 1. Demo seed: payment-dispute timeline entries carry the dispute's own dates, not the reset time.
-- 2. Date helpers and staff-only actions are no longer callable by signed-out visitors (defence in depth;
--    the public form and customer portal call them inside their own SECURITY DEFINER functions).
CREATE OR REPLACE FUNCTION public.demo_stamp_dispute_events(_org uuid)
RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  UPDATE public.complaint_events e
     SET created_at = LEAST(now(), GREATEST(c.received_at + CASE WHEN e.detail->>'change' = 'insert' THEN interval '20 minutes' ELSE interval '40 minutes' END,
       ((CASE WHEN e.detail->>'change' = 'insert' THEN COALESCE(p.notified_on, p.raised_on)
              ELSE COALESCE(p.refunded_on, p.reported_on, p.outcome_on, p.notified_on, p.raised_on) END) + time '10:00') AT TIME ZONE o.time_zone))
    FROM public.payment_disputes p
    JOIN public.complaints c ON c.id = p.complaint_id
    JOIN public.organisations o ON o.id = p.org_id
   WHERE e.org_id = _org AND e.kind = 'payment_dispute' AND e.complaint_id = p.complaint_id
     AND e.detail->>'dispute' = p.kind AND e.created_at = now();
END $$;
REVOKE ALL ON FUNCTION public.demo_stamp_dispute_events(uuid) FROM PUBLIC, anon, authenticated;

DO $do$
DECLARE
  d text;
  anchor text := $b$  DELETE FROM public.notifications n WHERE n.org_id = o AND n.kind IN ('qa_pending', 'qa_sample')$b$;
  added text := $p$  -- Demo dispute dates (0092): timeline entries follow the dispute's dates.
  PERFORM public.demo_stamp_dispute_events(o);
$p$;
BEGIN
  d := pg_get_functiondef('public.demo_seed()'::regprocedure);
  IF position('Demo dispute dates (0092)' in d) > 0 THEN RETURN; END IF;
  IF position(anchor in d) = 0 THEN RAISE EXCEPTION 'demo_seed: expected text not found'; END IF;
  d := replace(d, anchor, added || anchor);
  EXECUTE d;
END $do$;

-- Fix the current demo firm too: its dispute entries were stamped when the firm was seeded.
UPDATE public.complaint_events e
   SET created_at = LEAST(o.created_at, GREATEST(c.received_at + CASE WHEN e.detail->>'change' = 'insert' THEN interval '20 minutes' ELSE interval '40 minutes' END,
     ((CASE WHEN e.detail->>'change' = 'insert' THEN COALESCE(p.notified_on, p.raised_on)
            ELSE COALESCE(p.refunded_on, p.reported_on, p.outcome_on, p.notified_on, p.raised_on) END) + time '10:00') AT TIME ZONE o.time_zone))
  FROM public.payment_disputes p
  JOIN public.complaints c ON c.id = p.complaint_id
  JOIN public.organisations o ON o.id = p.org_id
 WHERE e.kind = 'payment_dispute' AND e.complaint_id = p.complaint_id AND e.detail->>'dispute' = p.kind
   AND e.org_id IN (SELECT org_id FROM public.demo_state) AND e.created_at = o.created_at;

DO $do$
DECLARE f text; g text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.is_business_day(uuid,text,date)', 'public.add_business_days(uuid,text,date,integer)',
    'public.business_days_between(uuid,text,date,date)', 'public.extended_due_date(uuid,text,date,integer,text)',
    'public.firm_date(uuid,timestamptz)', 'public.pause_shift(uuid,text,date,text,integer,integer)',
    'public.resolve_rule_set(uuid,text,text)', 'public.create_organisation', 'public.grant_case_access',
    'public.revoke_case_access', 'public.set_case_restriction', 'public.ombudsman_record_escalation'] LOOP
    IF position('(' in f) = 0 THEN
      -- Functions named without arguments: revoke every overload.
      FOR g IN SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
               WHERE n.nspname = 'public' AND p.proname = split_part(f, '.', 2) LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', g);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', g);
      END LOOP;
    ELSIF to_regprocedure(f) IS NOT NULL THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', f);
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
    END IF;
  END LOOP;
END $do$;

-- 3. Erasure and retention work on complaints that have an ombudsman case: the ombudsman case (it holds the
--    firm's position summary and the case-file fingerprint) is removed with the ADR record, instead of its
--    foreign key stopping the whole anonymisation.
CREATE OR REPLACE FUNCTION public.adr_anonymise() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF OLD.anonymised_at IS NULL AND NEW.anonymised_at IS NOT NULL THEN
    DELETE FROM public.ombudsman_cases WHERE complaint_id=NEW.id AND org_id=NEW.org_id;
    DELETE FROM public.adr_cases WHERE complaint_id=NEW.id AND org_id=NEW.org_id;
    UPDATE public.complaint_events SET detail='{}'::jsonb WHERE complaint_id=NEW.id AND org_id=NEW.org_id AND kind IN ('adr_escalated','adr_decision','ombudsman_case');
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.adr_anonymise() FROM PUBLIC,anon,authenticated;
