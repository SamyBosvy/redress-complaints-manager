-- What acknowledgement letters must say, per country (upgrade 16). Safe to re-run.
--   GB  DISP 1.6.1R(1) + DISP 1.2.1R(3)(b): reassurance, when the final response comes, the complaints procedure.
--   IE  CPC 2025 Reg 105(4)(a): complaints procedure, the ombudsman route and its contact details.
--   FR  ACPR 2022-R-01 §3.1.1: how to reach the firm's complaints information page.
--   ES  Ley 10/2025: reference number and resolution deadline.
-- The full checklist lives in src/lib/ack-rules.ts; the database enforces the two checks it can test
-- reliably: the firm's procedure link (GB, IE, FR, once the firm has set one) and the ombudsman's name (IE,
-- route open).

ALTER TABLE public.organisations ADD COLUMN IF NOT EXISTS complaints_procedure_url text;
DO $do$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'organisations_procedure_url_check') THEN
    ALTER TABLE public.organisations ADD CONSTRAINT organisations_procedure_url_check
      CHECK (complaints_procedure_url IS NULL OR (complaints_procedure_url ~ '^https?://[^\s]+$' AND length(complaints_procedure_url) <= 300));
  END IF;
END $do$;

DO $do$ DECLARE d text;
  anchor text := $a$IF NEW.kind='summary_resolution' AND$a$;
  added text := $a$IF NEW.kind='acknowledgement' THEN IF c.country_code IN ('GB','IE','FR') AND EXISTS(SELECT 1 FROM public.organisations o WHERE o.id=NEW.org_id AND length(trim(coalesce(o.complaints_procedure_url,'')))>0 AND position(lower(trim(o.complaints_procedure_url)) in lower(NEW.body))=0) THEN RAISE EXCEPTION 'The acknowledgement must link to the firm''s complaints procedure'; END IF; IF c.country_code='IE' AND public.adr_route_open(c.regulated,c.country_code,c.complainant_type) AND EXISTS(SELECT 1 FROM public.org_countries oc WHERE oc.org_id=NEW.org_id AND oc.country_code='IE' AND length(trim(coalesce(oc.adr_name,'')))>0 AND NEW.body NOT ILIKE '%' || oc.adr_name || '%') THEN RAISE EXCEPTION 'An Irish acknowledgement must tell the customer about the ombudsman and give its contact details'; END IF; END IF; IF NEW.kind='summary_resolution' AND$a$;
BEGIN
  d := pg_get_functiondef('public.letters_guard()'::regprocedure);
  IF position('must link to the firm' in d) = 0 THEN
    IF position(anchor in d) = 0 THEN RAISE EXCEPTION 'letters_guard: expected text not found'; END IF;
    EXECUTE replace(d, anchor, added);
  END IF;
END $do$;

-- English starter acknowledgement: add the procedure link and the ombudsman paragraph (removed by the
-- composer when the complaint has no ombudsman route). Firms' edited templates are left alone.
DO $do$ DECLARE d text;
  old_body text := $a$Dear {customer_name},\n\nThank you for contacting us. We received your complaint on {date_received} and our reference is {reference}.\n\nWe will send you our final response by {final_deadline}.\n\nYours sincerely,\n{agent_name}\n{firm_name}$a$;
  new_body text := $a$Dear {customer_name},\n\nThank you for contacting us. We received your complaint on {date_received} and our reference is {reference}. We are looking into it now.\n\nWe will send you our final response by {final_deadline}.\n\nYou can read how we handle complaints at {complaints_procedure_url}.\n\nIf you are not satisfied with our final response, you can refer your complaint to the {adr_body_name}, free of charge. You can contact them at {adr_body_contact}.\n\nYours sincerely,\n{agent_name}\n{firm_name}$a$;
BEGIN
  d := pg_get_functiondef('public.seed_templates(uuid)'::regprocedure);
  IF position('{complaints_procedure_url}' in d) = 0 THEN
    IF position(old_body in d) = 0 THEN RAISE EXCEPTION 'seed_templates: expected text not found'; END IF;
    EXECUTE replace(d, old_body, new_body);
  END IF;
  UPDATE public.templates SET body = replace(new_body, '\n', E'\n')
  WHERE kind = 'acknowledgement' AND language = 'en' AND body = replace(old_body, '\n', E'\n');
END $do$;

-- Demo: the firm has a procedure page, and its acknowledgements link to it (Irish ones also name the FSPO).
DO $do$ DECLARE d text;
  a1 text := $a$to_char(c.final_due, 'DD Mon YYYY') || E'.\n\nYours sincerely,\nNorthwind Payments EMI', t);$a$;
  n1 text := $a$to_char(c.final_due, 'DD Mon YYYY') || E'.\n\nYou can read how we handle complaints at https://northwind-payments.example/complaints.'
      || CASE WHEN rec.cc = 'IE' THEN E'\n\n' || adr_text ELSE '' END || E'\n\nYours sincerely,\nNorthwind Payments EMI', t);$a$;
  a2 text := $a$

  -- Fast resolution example (UK, DISP 1.5).$a$;
  n2 text := $a$

  -- Complaints procedure page (acknowledgement letters link to it).
  UPDATE public.organisations SET complaints_procedure_url = 'https://northwind-payments.example/complaints' WHERE id = o;

  -- Fast resolution example (UK, DISP 1.5).$a$;
BEGIN
  d := pg_get_functiondef('public.demo_seed()'::regprocedure);
  IF position('northwind-payments.example/complaints' in d) = 0 THEN
    IF position(a1 in d) = 0 OR position(a2 in d) = 0 THEN RAISE EXCEPTION 'demo_seed: expected text not found'; END IF;
    EXECUTE replace(replace(d, a1, n1), a2, n2);
  END IF;
END $do$;
