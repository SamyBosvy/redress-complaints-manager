-- Several deadline regimes per country (upgrade 17). Safe to re-run.
-- A rule set's final and extended deadlines can now be counted in business days, calendar days, calendar
-- weeks or calendar months, and each rule set records its legal basis. Countries get a second rule for
-- complaints that are not about payment services or e-money (product "other"):
--   GB  payment services / e-money: 15 business days, 35 after a holding response (DISP 1.6.2AR)
--       other complaints: 8 weeks (DISP 1.6.2R)
--   IE  other complaints: 40 working days (CPC 2025 Reg 105(4)(e); payment services are exempt by 105(5))
--   FR  other complaints: 2 months, acknowledgement within 10 business days (ACPR 2022-R-01)
--   ES  other complaints: 1 month (Ley 10/2025)
--   PL  other complaints: 30 days, up to 60 days in particularly complicated cases (ustawa o rozpatrywaniu
--       reklamacji, art. 6–7)
-- The date maths is extended_due_date(), now used for final deadlines too.

ALTER TABLE public.rule_sets ADD COLUMN IF NOT EXISTS final_unit text NOT NULL DEFAULT 'business_days';
ALTER TABLE public.rule_sets ADD COLUMN IF NOT EXISTS legal_basis text;

-- Same constraint name as 0062, widened, so re-running 0062 leaves it alone.
ALTER TABLE public.rule_sets DROP CONSTRAINT IF EXISTS rule_sets_extended_unit_check;
ALTER TABLE public.rule_sets ADD CONSTRAINT rule_sets_extended_unit_check CHECK (
  final_unit IN ('business_days','calendar_days','calendar_weeks','calendar_months')
  AND extended_unit IN ('business_days','calendar_days','calendar_weeks','calendar_months')
  AND (final_unit <> 'calendar_months' OR final_days BETWEEN 1 AND 12)
  AND (extended_unit <> 'calendar_months' OR extended_days BETWEEN 1 AND 12)
  AND (final_unit <> 'calendar_weeks' OR final_days BETWEEN 1 AND 52)
  AND (extended_unit <> 'calendar_weeks' OR extended_days BETWEEN 1 AND 52)
  AND (legal_basis IS NULL OR length(legal_basis) <= 200));

CREATE OR REPLACE FUNCTION public.extended_due_date(_org uuid, _country text, _start date, _n integer, _unit text)
RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE _unit
    WHEN 'calendar_months' THEN (_start + make_interval(months => _n))::date
    WHEN 'calendar_weeks' THEN _start + 7 * _n
    WHEN 'calendar_days' THEN _start + _n
    ELSE public.add_business_days(_org, _country, _start, _n) END
$$;

DO $do$ DECLARE f text; d text; pair text[];
BEGIN
  FOREACH pair SLICE 1 IN ARRAY ARRAY[
    ARRAY['complaints_before_insert()', 'public.add_business_days(NEW.org_id, NEW.country_code, d, r.final_days)', 'public.extended_due_date(NEW.org_id, NEW.country_code, d, r.final_days, r.final_unit)'],
    ARRAY['complaint_deadlines(uuid,text,text,timestamp with time zone)', 'public.add_business_days(_org,_country,d,r.final_days)', 'public.extended_due_date(_org,_country,d,r.final_days,r.final_unit)'],
    ARRAY['reopen_deadlines(uuid,uuid,text)', 'public.add_business_days(_org,c.country_code,d,r.final_days)', 'public.extended_due_date(_org,c.country_code,d,r.final_days,r.final_unit)']]
  LOOP
    d := pg_get_functiondef(('public.' || pair[1])::regprocedure);
    IF position(pair[3] in d) = 0 THEN
      IF position(pair[2] in d) = 0 THEN RAISE EXCEPTION '%: expected text not found', pair[1]; END IF;
      EXECUTE replace(d, pair[2], pair[3]);
    END IF;
  END LOOP;
END $do$;

-- Name the legal basis of the two rules every firm may already have.
UPDATE public.rule_sets SET legal_basis = 'PSD2 art. 101: 15 business days, 35 after a holding response'
WHERE legal_basis IS NULL AND name = 'PSD2 payment services' AND final_unit = 'business_days' AND final_days = 15 AND extended_days = 35;
UPDATE public.rule_sets SET legal_basis = 'RDL 19/2018 art. 69: 15 business days, one month after a holding response'
WHERE legal_basis IS NULL AND name = 'Spain – RDL 19/2018 (one month)';

-- Demo: a second rule per country for complaints outside payment services, and one UK example on 8 weeks.
DO $do$ DECLARE d text;
  anchor text := $a$

  -- Fast resolution example (UK, DISP 1.5).$a$;
  added text := $a$

  -- Second deadline regime per country: complaints that are not about payment services or e-money.
  PERFORM public.demo_seed_act_as(mgr);
  WITH r(cc, name, ack, fin, fin_u, ext, ext_u, basis) AS (VALUES
    ('GB', 'UK – other complaints (8 weeks)', 1, 8, 'calendar_weeks', 8, 'calendar_weeks', 'FCA DISP 1.6.2R: final response within 8 weeks'),
    ('IE', 'Ireland – other complaints (40 working days)', 1, 40, 'business_days', 40, 'business_days', 'CPC 2025 Reg 105(4)(e): resolve within 40 working days'),
    ('FR', 'France – other complaints (2 months)', 10, 2, 'calendar_months', 2, 'calendar_months', 'ACPR 2022-R-01: acknowledge within 10 business days, answer within 2 months'),
    ('ES', 'Spain – other complaints (1 month)', 1, 1, 'calendar_months', 1, 'calendar_months', 'Ley 10/2025: answer within one month'),
    ('PL', 'Poland – other complaints (30 days)', 1, 30, 'calendar_days', 60, 'calendar_days', 'Ustawa o rozpatrywaniu reklamacji art. 6–7: 30 days, up to 60 in complicated cases')),
  ins AS (INSERT INTO public.rule_sets(org_id, name, ack_days, final_days, final_unit, extended_days, extended_unit, legal_basis, is_default)
    SELECT o, r.name, r.ack, r.fin, r.fin_u, r.ext, r.ext_u, r.basis, false FROM r RETURNING id, name)
  INSERT INTO public.rule_set_assignments(org_id, rule_set_id, country_code, product)
  SELECT o, ins.id, r.cc, 'other' FROM ins JOIN r ON r.name = ins.name;
  UPDATE public.rule_sets SET legal_basis = 'PSD2 art. 101: 15 business days, 35 after a holding response' WHERE org_id = o AND legal_basis IS NULL AND name = 'PSD2 payment services';
  UPDATE public.rule_sets SET legal_basis = 'RDL 19/2018 art. 69: 15 business days, one month after a holding response' WHERE org_id = o AND legal_basis IS NULL AND name LIKE 'Spain – RDL 19/2018%';

  PERFORM public.demo_seed_act_as(agt);
  rcv := date_trunc('day', now()) - interval '10 days' + interval '10 hours';
  INSERT INTO public.complaints(org_id, received_at, channel, country_code, language, complainant_name, complainant_email, customer_ref,
    vulnerable, product, category, summary, desired_outcome, assigned_to, priority)
  VALUES (o, rcv, 'email', 'GB', 'en', 'Ruth Ellison', 'ruth.ellison@example.com', 'CUS-49992', false, 'other', 'customer_service',
    'Cashback rewards points from her November purchases were never added to her rewards balance.', 'Add the missing points.', agt, 'standard')
  RETURNING * INTO c;
  PERFORM public.demo_seed_stamp(c.id, rcv);
  t := rcv + interval '1 day';
  INSERT INTO public.letters(org_id, complaint_id, kind, language, subject, body, sent_at)
  VALUES (o, c.id, 'acknowledgement', 'en', 'Your complaint ' || c.reference,
    E'Dear Ruth Ellison,\n\nThank you for contacting us. We received your complaint on ' || to_char(rcv, 'DD Mon YYYY') || ' and our reference is ' || c.reference
    || E'. We are looking into it now.\n\nWe will send you our final response by ' || to_char(c.final_due, 'DD Mon YYYY')
    || E'.\n\nYou can read how we handle complaints at https://northwind-payments.example/complaints.\n\nYours sincerely,\nNorthwind Payments EMI', t);
  UPDATE public.complaints SET status = 'acknowledged' WHERE id = c.id;
  PERFORM public.demo_seed_stamp(c.id, t);
  UPDATE public.complaints SET status = 'under_investigation' WHERE id = c.id;
  PERFORM public.demo_seed_stamp(c.id, t + interval '1 hour');

  -- Fast resolution example (UK, DISP 1.5).$a$;
BEGIN
  d := pg_get_functiondef('public.demo_seed()'::regprocedure);
  IF position('Second deadline regime per country' in d) = 0 THEN
    IF position(anchor in d) = 0 THEN RAISE EXCEPTION 'demo_seed: expected text not found'; END IF;
    EXECUTE replace(d, anchor, added);
  END IF;
END $do$;
