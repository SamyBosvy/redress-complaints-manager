-- Ireland pack (upgrade 18). Safe to re-run.
-- CPC 2025 Reg 105(4)(d): complaints outside payment services get a written progress update at intervals of
-- no more than 20 working days from receipt (payment services are exempt, Reg 105(5)). A rule set can now
-- require updates (rule_sets.update_days); progress_update_due() says when the next one is due. Any sent
-- acknowledgement, progress update or holding letter counts as an update.
-- Reg 105(4)(f) (the 40-working-day notice: anticipated timeframe + ombudsman rights and contacts) is
-- checked in the letter composer (src/lib/ireland.ts).

ALTER TABLE public.rule_sets ADD COLUMN IF NOT EXISTS update_days integer;
DO $do$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rule_sets_update_days_check') THEN
    ALTER TABLE public.rule_sets ADD CONSTRAINT rule_sets_update_days_check CHECK (update_days IS NULL OR update_days BETWEEN 1 AND 60);
  END IF;
END $do$;

-- Next progress update date for an open complaint whose rule requires updates (NULL otherwise).
CREATE OR REPLACE FUNCTION public.progress_update_due(_org uuid, _case uuid)
RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.add_business_days(c.org_id, c.country_code,
           public.firm_date(c.org_id, greatest(c.received_at, coalesce((
             SELECT max(l.sent_at) FROM public.letters l
             WHERE l.complaint_id = c.id AND l.org_id = c.org_id AND l.status = 'sent'
               AND l.kind IN ('acknowledgement','progress_update','holding')), c.received_at))),
           r.update_days)
  FROM public.complaints c JOIN public.rule_sets r ON r.id = c.rule_set_id AND r.org_id = c.org_id
  WHERE c.org_id = _org AND c.id = _case AND public.is_org_member(_org)
    AND r.update_days IS NOT NULL
    AND c.status IN ('received','acknowledged','under_investigation','holding_response_sent','reopened')
$$;
REVOKE ALL ON FUNCTION public.progress_update_due(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.progress_update_due(uuid, uuid) TO authenticated;

-- Letters: a progress update is for an open complaint, before the final response.
DO $do$ DECLARE d text;
  anchor text := $a$IF NEW.kind='summary_resolution' AND$a$;
  added text := $a$IF NEW.kind='progress_update' AND c.status NOT IN ('received','acknowledged','under_investigation','holding_response_sent','reopened') THEN RAISE EXCEPTION 'A progress update can only be sent while the complaint is open'; END IF; IF NEW.kind='summary_resolution' AND$a$;
BEGIN
  d := pg_get_functiondef('public.letters_guard()'::regprocedure);
  IF position('A progress update can only be sent' in d) = 0 THEN
    IF position(anchor in d) = 0 THEN RAISE EXCEPTION 'letters_guard: expected text not found'; END IF;
    EXECUTE replace(d, anchor, added);
  END IF;
END $do$;

-- English starter progress update, for every firm and for new firms.
INSERT INTO public.templates (org_id, kind, language, subject, body)
SELECT o.id, 'progress_update', 'en', 'Update on your complaint {reference}',
  E'Dear {customer_name},\n\nWe are writing to update you on your complaint {reference}, which we received on {date_received}.\n\n[What we have done so far and what happens next]\n\nWe expect to send you our final response by {final_deadline}. We will write to you again before then if it is not ready.\n\nIf you have any questions, contact us at {firm_complaints_email}.\n\nYours sincerely,\n{agent_name}\n{firm_name}'
FROM public.organisations o
ON CONFLICT DO NOTHING;

DO $do$ DECLARE d text;
  anchor text := $a$  (_org,'information_request','en'$a$;
  added text := $a$  (_org,'progress_update','en','Update on your complaint {reference}', E'Dear {customer_name},\n\nWe are writing to update you on your complaint {reference}, which we received on {date_received}.\n\n[What we have done so far and what happens next]\n\nWe expect to send you our final response by {final_deadline}. We will write to you again before then if it is not ready.\n\nIf you have any questions, contact us at {firm_complaints_email}.\n\nYours sincerely,\n{agent_name}\n{firm_name}'),
  (_org,'information_request','en'$a$;
BEGIN
  d := pg_get_functiondef('public.seed_templates(uuid)'::regprocedure);
  IF position('progress_update' in d) = 0 THEN
    IF position(anchor in d) = 0 THEN RAISE EXCEPTION 'seed_templates: expected text not found'; END IF;
    EXECUTE replace(d, anchor, added);
  END IF;
END $do$;

-- Irish "other complaints" rule sets (CPC 2025, upgrade 17) require updates every 20 working days.
UPDATE public.rule_sets SET update_days = 20
WHERE update_days IS NULL AND legal_basis LIKE 'CPC 2025 Reg 105(4)(e)%';

-- Demo: the Irish rule requires updates, and one Irish complaint outside payment services is close to its
-- first update date.
DO $do$ DECLARE d text;
  anchor text := $a$

  -- Fast resolution example (UK, DISP 1.5).$a$;
  added text := $a$

  -- Ireland: progress updates every 20 working days on the CPC rule (Reg 105(4)(d)).
  PERFORM public.demo_seed_act_as(mgr);
  UPDATE public.rule_sets SET update_days = 20 WHERE org_id = o AND legal_basis LIKE 'CPC 2025 Reg 105(4)(e)%';
  PERFORM public.demo_seed_act_as(agt);
  rcv := date_trunc('day', now()) - interval '25 days' + interval '10 hours';
  INSERT INTO public.complaints(org_id, received_at, channel, country_code, language, complainant_name, complainant_email, customer_ref,
    vulnerable, product, category, summary, desired_outcome, assigned_to, priority)
  VALUES (o, rcv, 'email', 'IE', 'en', 'Niamh Keogh', 'niamh.keogh@example.com', 'CUS-49993', false, 'other', 'customer_service',
    'Asked three times for a copy of her loyalty scheme statement and never received it.', 'Send the statement and an apology.', agt, 'standard')
  RETURNING * INTO c;
  PERFORM public.demo_seed_stamp(c.id, rcv);
  t := rcv + interval '1 day';
  INSERT INTO public.letters(org_id, complaint_id, kind, language, subject, body, sent_at)
  VALUES (o, c.id, 'acknowledgement', 'en', 'Your complaint ' || c.reference,
    E'Dear Niamh Keogh,\n\nThank you for contacting us. We received your complaint on ' || to_char(rcv, 'DD Mon YYYY') || ' and our reference is ' || c.reference
    || E'. We are looking into it now.\n\nWe will send you our final response by ' || to_char(c.final_due, 'DD Mon YYYY')
    || E'.\n\nYou can read how we handle complaints at https://northwind-payments.example/complaints.\n\nIf you are not satisfied with our final response, you can refer your complaint to the Financial Services and Pensions Ombudsman, free of charge. You can contact them at Lincoln House, Lincoln Place, Dublin 2, D02 VH29, +353 1 567 7000, info@fspo.ie.\n\nYours sincerely,\nNorthwind Payments EMI', t);
  UPDATE public.complaints SET status = 'acknowledged' WHERE id = c.id;
  PERFORM public.demo_seed_stamp(c.id, t);
  UPDATE public.complaints SET status = 'under_investigation' WHERE id = c.id;
  PERFORM public.demo_seed_stamp(c.id, t + interval '1 hour');

  -- Fast resolution example (UK, DISP 1.5).$a$;
BEGIN
  d := pg_get_functiondef('public.demo_seed()'::regprocedure);
  IF position('progress updates every 20 working days' in d) = 0 THEN
    IF position(anchor in d) = 0 THEN RAISE EXCEPTION 'demo_seed: expected text not found'; END IF;
    EXECUTE replace(d, anchor, added);
  END IF;
END $do$;
