-- Fixes from the 24 Dec 2026 walk-through of the whole app.
-- 1) A letter can't be sent while a gap from its template is still open. Templates mark what the handler has to
--    write in square brackets ("[Findings and remedy]"); before this only the delay reason was checked, so a final
--    response could reach the customer with the placeholder in it. Any of the firm's own templates for that kind
--    counts; other text in square brackets is left alone.
CREATE OR REPLACE FUNCTION public.letters_placeholder_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $function$
DECLARE gap text;
BEGIN
  IF position('{portal_link}' in coalesce(NEW.body, '') || coalesce(NEW.subject, '')) > 0 THEN
    RAISE EXCEPTION 'Create the customer link first, or remove {portal_link} from the letter';
  END IF;
  IF NEW.kind::text = 'holding' AND position('[reason for the delay]' in coalesce(NEW.body, '')) > 0 THEN
    RAISE EXCEPTION 'Replace [reason for the delay] in the letter before sending';
  END IF;
  SELECT m[1] INTO gap FROM public.templates t, regexp_matches(coalesce(t.body, ''), '(\[[^][\n]+\])', 'g') m
    WHERE t.org_id = NEW.org_id AND t.kind = NEW.kind AND position(m[1] in coalesce(NEW.body, '')) > 0 LIMIT 1;
  IF gap IS NOT NULL THEN RAISE EXCEPTION 'Replace % in the letter before sending', gap; END IF;
  RETURN NEW;
END $function$;

-- 2) Demo data that contradicted itself. Text that earlier migrations look for is left in place where possible, so they stay re-runnable.
DO $$
DECLARE def text;
  anchor constant text := E'\n\n  PERFORM public.demo_seed_act_as(NULL);\n  UPDATE public.organisations SET qa_sample_pct = 10 WHERE id = o;';
  pair text[];
  pairs constant text[][] := ARRAY[
    -- Emily Carter: the file date is a UK business day (it fell on Boxing Day), and her case tells one story:
    -- the money came back under the APP scam rules, the ombudsman case is about compensation.
    ['a.firm_notified_on, a.firm_response_due,' || E'\n', 'a.firm_notified_on, public.add_business_days(o, ''GB'', public.firm_date(o, now()), 3),' || E'\n'],
    ['We have offered to refund 50% of the second payment with 8% simple interest; the customer declined.', 'The £4,800 she lost was reimbursed in full under the APP scam reimbursement rules. We have offered £100 for the distress the late warning caused; the customer declined.'],
    -- The approval is stamped when the demo is built, so the note no longer names another day.
    ['approved by the Risk Committee on 3 December.', 'approved by the Risk Committee.'],
    -- The review matches the before-and-after figures shown beside it.
    ['Complaints about the card fee itself dropped after the release, but complaints about the exchange-rate margin continue, so the cause is only partly fixed.', 'No complaints about the card fee itself since the release, but customers now complain about the exchange-rate margin, so the cause is only partly fixed.']
  ];
BEGIN
  def := pg_get_functiondef('public.demo_seed()'::regprocedure);
  FOREACH pair SLICE 1 IN ARRAY pairs LOOP
    IF position(pair[2] in def) > 0 THEN CONTINUE; END IF;
    IF position(pair[1] in def) = 0 THEN RAISE EXCEPTION 'demo_seed: expected text not found: %', left(pair[1], 60); END IF;
    def := replace(def, pair[1], pair[2]);
  END LOOP;
  IF position('Emily Carter (0102)' in def) = 0 THEN
    IF position(anchor in def) = 0 THEN RAISE EXCEPTION 'demo_seed anchor not found'; END IF;
    def := replace(def, anchor, anchor || E'\n  -- Emily Carter (0102).\n  UPDATE public.complaints SET summary = ''Paid two fake invoices. The money has been reimbursed, but the payee warning came too late and she wants the distress recognised.'', desired_outcome = ''£300 for the distress and an apology.'' WHERE org_id = o AND complainant_name = ''Emily Carter'';\n  UPDATE public.adr_cases a SET firm_response_due = oc.file_due FROM public.ombudsman_cases oc WHERE oc.org_id = o AND oc.adr_case_id = a.id AND oc.file_due IS DISTINCT FROM a.firm_response_due;');
  END IF;
  EXECUTE def;
END $$;
