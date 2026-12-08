-- Consumer Duty outcomes (upgrade 22). UK FCA PRIN 2A: firms monitor the outcomes customers receive
-- (PRIN 2A.9) against the four outcomes — products and services (2A.3), price and value (2A.4), consumer
-- understanding (2A.5), consumer support (2A.6) — and report them to the board (PRIN 2A.8). The FCA's
-- Dec 2024 good-practice review on complaints and root causes points to complaints MI linked back to the
-- four outcomes and granular enough to compare customers with characteristics of vulnerability. Safe to re-run.
--   complaints.duty_outcome: which outcome a UK complaint is about. Pre-filled from the category on UK
--   complaints (duty_outcome_default), changed on New complaint or through Edit details.

ALTER TABLE public.complaints ADD COLUMN IF NOT EXISTS duty_outcome text;
DO $do$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'complaints_duty_outcome_check' AND conrelid = 'public.complaints'::regclass) THEN
    ALTER TABLE public.complaints ADD CONSTRAINT complaints_duty_outcome_check CHECK (duty_outcome IN ('products_services', 'price_value', 'understanding', 'support'));
  END IF;
END $do$;

-- Default outcome for a category. "Other" and consumer understanding are left for the handler to choose.
CREATE OR REPLACE FUNCTION public.duty_outcome_default(_category text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE
    WHEN _category IN ('unauthorised_transaction', 'payment_delay_or_failure', 'data_protection') THEN 'products_services'
    WHEN _category = 'fees_and_charges' THEN 'price_value'
    WHEN _category IN ('customer_service', 'account_blocked_or_closed', 'fraud_or_scam', 'refund_or_chargeback') THEN 'support'
  END
$$;

CREATE OR REPLACE FUNCTION public.complaint_duty_default()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.country_code = 'GB' AND NEW.duty_outcome IS NULL THEN NEW.duty_outcome := public.duty_outcome_default(NEW.category::text); END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS complaints_duty_default ON public.complaints;
CREATE TRIGGER complaints_duty_default BEFORE INSERT OR UPDATE OF country_code ON public.complaints
  FOR EACH ROW EXECUTE FUNCTION public.complaint_duty_default();

DO $do$ DECLARE d text; i int; pairs text[][] := ARRAY[
  ARRAY['edit_complaint_details(uuid,uuid,jsonb,text)', $p$'summary','desired_outcome'$p$, $p$'summary','desired_outcome','duty_outcome'$p$],
  ARRAY['edit_complaint_details(uuid,uuid,jsonb,text)', $p$desired_outcome=n.desired_outcome,$p$, $p$desired_outcome=n.desired_outcome,duty_outcome=n.duty_outcome,$p$],
  ARRAY['complaint_details_guard()', $p$'summary','desired_outcome'$p$, $p$'summary','desired_outcome','duty_outcome'$p$]];
BEGIN
  FOR i IN 1..array_length(pairs, 1) LOOP
    d := pg_get_functiondef(('public.' || pairs[i][1])::regprocedure);
    IF position(pairs[i][3] in d) > 0 THEN CONTINUE; END IF;
    IF position(pairs[i][2] in d) = 0 THEN RAISE EXCEPTION '%: expected text not found', pairs[i][1]; END IF;
    EXECUTE replace(d, pairs[i][2], pairs[i][3]);
  END LOOP;
END $do$;

-- Existing UK complaints get the default (not anonymised or in privacy processing).
UPDATE public.complaints SET duty_outcome = public.duty_outcome_default(category::text)
WHERE country_code = 'GB' AND duty_outcome IS NULL AND anonymised_at IS NULL AND NOT privacy_processing
  AND public.duty_outcome_default(category::text) IS NOT NULL;

-- Demo: one UK fee complaint is about how the fee was explained (consumer understanding), and the UK scam
-- victim has a recorded vulnerability, so the vulnerable-versus-others comparison has data.
DO $do$ DECLARE d text;
  anchor text := E'\n\n  PERFORM public.demo_seed_act_as(NULL);\n  UPDATE public.organisations SET qa_sample_pct = 10 WHERE id = o;';
  added text := $p$

  -- Consumer Duty (UK): outcome chosen by the handler, and a vulnerable UK customer.
  PERFORM public.demo_seed_act_as(NULL);
  UPDATE public.complaints SET duty_outcome = 'understanding' WHERE org_id = o AND complainant_name = 'Charlotte Evans';
  INSERT INTO public.complaint_vulnerability(org_id, complaint_id, drivers, source, customer_consented, adjustments, adjustments_note)
  SELECT o, x.id, ARRAY['life_event'], 'agent', true, ARRAY['extra_time','preferred_channel'], 'Lost her savings to a scam; extra time to send evidence.'
  FROM public.complaints x WHERE x.org_id = o AND x.complainant_name = 'Emily Carter'
  ON CONFLICT DO NOTHING;$p$;
BEGIN
  d := pg_get_functiondef('public.demo_seed()'::regprocedure);
  IF position('Consumer Duty (UK): outcome chosen' in d) > 0 THEN RETURN; END IF;
  IF position(anchor in d) = 0 THEN RAISE EXCEPTION 'demo_seed: expected text not found'; END IF;
  EXECUTE replace(d, anchor, added || anchor);
END $do$;
