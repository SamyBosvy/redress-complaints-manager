-- Demo data consistency found in the on-screen checks:
-- 1. Antoine Dubois's unauthorised-payment record matches his summary (EUR 2,300, not 1,500).
-- 2. The "Escalated to ADR" timeline entry quotes the ombudsman's reference once a case is linked.
DO $do$
DECLARE
  d text;
  amount_old text := $a$'EUR', 1500.00, public.firm_date(o, x.received_at) - 2$a$;
  anchor text := $b$  DELETE FROM public.notifications n WHERE n.org_id = o AND n.kind IN ('qa_pending', 'qa_sample')$b$;
  added text := $p$  -- Demo consistency (0091): the escalation entry quotes the ombudsman reference.
  UPDATE public.complaint_events e SET detail = jsonb_build_object('text', 'Escalated to ADR (ref ' || a.adr_reference || ')')
    FROM public.adr_cases a JOIN public.ombudsman_cases oc ON oc.adr_case_id = a.id
    WHERE e.org_id = o AND e.complaint_id = a.complaint_id AND e.kind = 'adr_escalated'
      AND e.detail->>'text' IS DISTINCT FROM 'Escalated to ADR (ref ' || a.adr_reference || ')';
$p$;
BEGIN
  d := pg_get_functiondef('public.demo_seed()'::regprocedure);
  IF position('Demo consistency (0091)' in d) > 0 THEN RETURN; END IF;
  IF position(amount_old in d) = 0 OR position(anchor in d) = 0 THEN RAISE EXCEPTION 'demo_seed: expected text not found'; END IF;
  d := replace(d, amount_old, $a$'EUR', 2300.00, public.firm_date(o, x.received_at) - 2$a$);
  d := replace(d, anchor, added || anchor);
  EXECUTE d;
END $do$;

-- Fix the current demo data too (the next daily reset reseeds it the same way).
UPDATE public.payment_disputes p SET amount = 2300.00
  FROM public.complaints c
  WHERE c.id = p.complaint_id AND c.complainant_name = 'Antoine Dubois' AND p.kind = 'unauthorised' AND p.amount = 1500.00
    AND c.org_id IN (SELECT org_id FROM public.demo_state);
UPDATE public.complaint_events e SET detail = jsonb_build_object('text', 'Escalated to ADR (ref ' || a.adr_reference || ')')
  FROM public.adr_cases a JOIN public.ombudsman_cases oc ON oc.adr_case_id = a.id
  WHERE e.complaint_id = a.complaint_id AND e.kind = 'adr_escalated' AND e.org_id IN (SELECT org_id FROM public.demo_state)
    AND e.detail->>'text' IS DISTINCT FROM 'Escalated to ADR (ref ' || a.adr_reference || ')';
