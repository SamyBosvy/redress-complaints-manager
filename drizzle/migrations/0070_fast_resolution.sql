-- Fast resolution lane. Safe to re-run.
--   UK (FCA DISP 1.5): a complaint resolved by close of the third business day after the day it was
--   received, where the complainant has indicated acceptance (not necessarily in writing), can close
--   with a summary resolution communication (SRC) instead of the full process. The SRC refers to the
--   complaint and tells the complainant they can refer it to the Financial Ombudsman Service.
--   Ireland (CPC 2025, Reg 105(3)): if a complaint is resolved to the consumer's satisfaction within
--   5 working days of receipt, the full procedure (acknowledgement, updates, final response) need not
--   apply; the complaint must still be logged (Reg 106).
--   Other countries: no fast lane.
-- The lane needs the customer's acceptance recorded (Record acceptance, with a note) inside the window.

ALTER TABLE public.complaints ADD COLUMN IF NOT EXISTS quick_resolution boolean NOT NULL DEFAULT false;
ALTER TABLE public.complaints ADD COLUMN IF NOT EXISTS quick_accepted_at timestamptz;
ALTER TABLE public.complaints ADD COLUMN IF NOT EXISTS quick_acceptance_note text;

DO $do$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'complaints_quick_resolution_check') THEN
    ALTER TABLE public.complaints ADD CONSTRAINT complaints_quick_resolution_check CHECK (
      CASE WHEN quick_resolution THEN quick_accepted_at IS NOT NULL AND length(trim(coalesce(quick_acceptance_note, ''))) BETWEEN 10 AND 1000
           ELSE quick_accepted_at IS NULL AND quick_acceptance_note IS NULL END);
  END IF;
END $do$;

-- Last day of the fast-resolution window (NULL = no fast lane for this country).
CREATE OR REPLACE FUNCTION public.quick_resolution_deadline(_org uuid, _country text, _received timestamptz)
RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE _country
    WHEN 'GB' THEN public.add_business_days(_org, 'GB', (_received AT TIME ZONE 'UTC')::date, 3)
    WHEN 'IE' THEN public.add_business_days(_org, 'IE', (_received AT TIME ZONE 'UTC')::date, 5)
  END
$$;
REVOKE ALL ON FUNCTION public.quick_resolution_deadline(uuid, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.quick_resolution_deadline(uuid, text, timestamptz) TO authenticated;

-- The fast-lane fields change only through record_quick_resolution (or are cleared on reopen).
CREATE OR REPLACE FUNCTION public.complaint_quick_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF (NEW.quick_resolution, NEW.quick_accepted_at, NEW.quick_acceptance_note)
     IS DISTINCT FROM (OLD.quick_resolution, OLD.quick_accepted_at, OLD.quick_acceptance_note)
     AND auth.uid() IS NOT NULL
     AND NOT (NEW.status = 'reopened' AND NOT NEW.quick_resolution)
     AND current_setting('redress.quick_case', true) IS DISTINCT FROM OLD.id::text THEN
    RAISE EXCEPTION 'Use Record acceptance in the fast resolution panel';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS complaints_quick_guard ON public.complaints;
CREATE TRIGGER complaints_quick_guard BEFORE UPDATE ON public.complaints FOR EACH ROW EXECUTE FUNCTION public.complaint_quick_guard();

-- Record (or, with _accepted_at NULL, clear) the customer's acceptance of the resolution.
CREATE OR REPLACE FUNCTION public.record_quick_resolution(_org uuid, _case uuid, _accepted_at timestamptz, _note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.complaints; due date; note text := nullif(trim(coalesce(_note, '')), '');
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  SELECT * INTO c FROM public.complaints WHERE org_id = _org AND id = _case FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'Complaint unavailable'; END IF;
  IF c.privacy_processing OR c.legal_hold OR c.anonymised_at IS NOT NULL THEN RAISE EXCEPTION 'This complaint is locked'; END IF;
  IF NOT (public.has_org_role(_org, ARRAY['org_admin','complaints_manager']::public.app_role[])
      OR (coalesce(c.assigned_to = auth.uid(), false) AND public.has_org_role(_org, ARRAY['agent']::public.app_role[]))) THEN
    RAISE EXCEPTION 'You cannot record a fast resolution on this complaint';
  END IF;
  IF c.status NOT IN ('received','acknowledged','under_investigation','holding_response_sent') THEN
    RAISE EXCEPTION 'A fast resolution can only be recorded while the complaint is still open and before a final response';
  END IF;
  IF _accepted_at IS NULL THEN
    IF NOT c.quick_resolution THEN RETURN; END IF;
    IF EXISTS (SELECT 1 FROM public.letters l WHERE l.complaint_id = _case AND l.kind = 'summary_resolution' AND l.status = 'sent') THEN
      RAISE EXCEPTION 'A summary resolution communication has been sent: close the complaint, or reopen it later if needed';
    END IF;
    PERFORM set_config('redress.quick_case', _case::text, true);
    UPDATE public.complaints SET quick_resolution = false, quick_accepted_at = NULL, quick_acceptance_note = NULL WHERE id = _case;
    PERFORM set_config('redress.quick_case', '', true);
    INSERT INTO public.complaint_events(org_id, complaint_id, actor, kind, detail)
    VALUES (_org, _case, auth.uid(), 'quick_resolution_cleared', jsonb_build_object('previous_accepted_at', c.quick_accepted_at));
    RETURN;
  END IF;
  due := public.quick_resolution_deadline(_org, c.country_code, c.received_at);
  IF due IS NULL THEN RAISE EXCEPTION 'The fast resolution lane applies to UK and Irish complaints only'; END IF;
  IF coalesce(length(note), 0) NOT BETWEEN 10 AND 1000 THEN RAISE EXCEPTION 'Describe how the customer accepted the resolution (at least 10 characters)'; END IF;
  IF _accepted_at < c.received_at OR _accepted_at > now() + interval '5 minutes' THEN RAISE EXCEPTION 'The acceptance date must be between receipt and now'; END IF;
  IF (_accepted_at AT TIME ZONE 'UTC')::date > due THEN
    RAISE EXCEPTION 'The customer accepted after the fast resolution window (ended %): use the full process', to_char(due, 'DD Mon YYYY');
  END IF;
  PERFORM set_config('redress.quick_case', _case::text, true);
  UPDATE public.complaints SET quick_resolution = true, quick_accepted_at = _accepted_at, quick_acceptance_note = note WHERE id = _case;
  PERFORM set_config('redress.quick_case', '', true);
  INSERT INTO public.complaint_events(org_id, complaint_id, actor, kind, detail)
  VALUES (_org, _case, auth.uid(), 'quick_resolution_recorded',
    jsonb_build_object('accepted_at', _accepted_at, 'note', note, 'window_ends', due, 'country', c.country_code));
END $$;
REVOKE ALL ON FUNCTION public.record_quick_resolution(uuid, uuid, timestamptz, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_quick_resolution(uuid, uuid, timestamptz, text) TO authenticated;

-- Letters: the SRC is for UK complaints whose acceptance is recorded, before any final response.
DO $do$ DECLARE d text;
  anchor text := $a$IF NEW.kind='holding' AND c.status NOT IN$a$;
  added text := $a$IF NEW.kind='summary_resolution' AND (c.country_code<>'GB' OR NOT c.quick_resolution OR c.status NOT IN ('received','acknowledged','under_investigation','holding_response_sent')) THEN RAISE EXCEPTION 'A summary resolution communication needs a UK complaint with the customer''s acceptance recorded'; END IF; IF NEW.kind='holding' AND c.status NOT IN$a$;
BEGIN
  d := pg_get_functiondef('public.letters_guard()'::regprocedure);
  IF position('summary_resolution' in d) = 0 THEN
    IF position(anchor in d) = 0 THEN RAISE EXCEPTION 'letters_guard: expected text not found'; END IF;
    EXECUTE replace(d, anchor, added);
  END IF;
END $do$;

-- Closing: the fast lane skips the final response. UK needs a sent SRC (with the FOS referral when the
-- route is open); Ireland needs nothing more than the logged acceptance, and no ADR rights.
-- Reopening clears the fast lane, so the reopened complaint follows the full process.
DO $do$ DECLARE d text;
  a1 text := $a$IF public.adr_route_open(NEW.regulated, NEW.country_code, NEW.complainant_type) AND NOT NEW.adr_rights_given THEN RAISE EXCEPTION 'Confirm ADR referral rights before closing'; END IF;$a$;
  n1 text := $a$IF NOT (NEW.quick_resolution AND NEW.country_code='IE') THEN IF public.adr_route_open(NEW.regulated, NEW.country_code, NEW.complainant_type) AND NOT NEW.adr_rights_given THEN RAISE EXCEPTION 'Confirm ADR referral rights before closing'; END IF; END IF;$a$;
  a2 text := $a$ELSE IF OLD.status<>'final_response_sent' AND NOT (OLD.status='escalated_to_adr'$a$;
  n2 text := $a$ELSIF NEW.quick_resolution THEN IF NEW.outcome IS NULL THEN RAISE EXCEPTION 'Set the outcome before closing'; END IF; IF OLD.status NOT IN ('received','acknowledged','under_investigation','holding_response_sent') THEN RAISE EXCEPTION 'Invalid status change: % to %',OLD.status,NEW.status; END IF; IF public.quick_resolution_deadline(NEW.org_id,NEW.country_code,NEW.received_at) IS NULL OR NEW.quick_accepted_at IS NULL OR (NEW.quick_accepted_at AT TIME ZONE 'UTC')::date > public.quick_resolution_deadline(NEW.org_id,NEW.country_code,NEW.received_at) THEN RAISE EXCEPTION 'Record the customer''s acceptance inside the fast resolution window before closing'; END IF; IF NEW.country_code='GB' THEN SELECT * INTO final_letter FROM public.letters l WHERE l.complaint_id=NEW.id AND l.kind='summary_resolution' AND l.status='sent' ORDER BY l.sent_at DESC LIMIT 1; IF final_letter.id IS NULL THEN RAISE EXCEPTION 'Send the summary resolution communication before closing'; END IF; SELECT oc.adr_name INTO adr FROM public.org_countries oc WHERE oc.org_id=NEW.org_id AND oc.country_code=NEW.country_code; IF public.adr_route_open(NEW.regulated, NEW.country_code, NEW.complainant_type) THEN IF adr IS NULL OR length(trim(adr))=0 THEN RAISE EXCEPTION 'Set an ADR body for this country before closing'; END IF; IF final_letter.body NOT ILIKE '%' || adr || '%' THEN RAISE EXCEPTION 'The summary resolution communication must include the ADR referral'; END IF; ELSIF coalesce(length(trim(adr)),0)>0 AND final_letter.body ILIKE '%' || adr || '%' THEN RAISE EXCEPTION 'This complaint has no ombudsman route: the summary resolution communication must not offer a referral to %', adr; END IF; END IF; ELSE IF OLD.status<>'final_response_sent' AND NOT (OLD.status='escalated_to_adr'$a$;
  a3 text := $a$ELSIF NEW.status='reopened' AND OLD.status IN ('closed','final_response_sent') THEN NULL;$a$;
  n3 text := $a$ELSIF NEW.status='reopened' AND OLD.status IN ('closed','final_response_sent') THEN NEW.quick_resolution := false; NEW.quick_accepted_at := NULL; NEW.quick_acceptance_note := NULL;$a$;
BEGIN
  d := pg_get_functiondef('public.complaints_status_guard()'::regprocedure);
  IF position('NEW.quick_resolution' in d) = 0 THEN
    IF position(a1 in d) = 0 OR position(a2 in d) = 0 OR position(a3 in d) = 0 THEN RAISE EXCEPTION 'complaints_status_guard: expected text not found'; END IF;
    EXECUTE replace(replace(replace(d, a1, n1), a2, n2), a3, n3);
  END IF;
END $do$;

-- English SRC template (UK), for every firm and for new firms.
INSERT INTO public.templates (org_id, kind, language, subject, body)
SELECT o.id, 'summary_resolution', 'en', 'Your complaint {reference} is resolved',
  E'Dear {customer_name},\n\nThank you for raising your complaint with us on {date_received}. Our reference is {reference}.\n\n[What we agreed with you to resolve it]\n\nWe are pleased that you have accepted this resolution, so we now consider your complaint resolved.\n\nIf you later become dissatisfied with the resolution of your complaint, you may be able to refer it to the {adr_body_name}, free of charge. You can contact them at {adr_body_contact}.\n\nYours sincerely,\n{agent_name}\n{firm_name}'
FROM public.organisations o
ON CONFLICT DO NOTHING;

DO $do$ DECLARE d text;
  anchor text := $a$  (_org,'information_request','en'$a$;
  added text := $a$  (_org,'summary_resolution','en','Your complaint {reference} is resolved', E'Dear {customer_name},\n\nThank you for raising your complaint with us on {date_received}. Our reference is {reference}.\n\n[What we agreed with you to resolve it]\n\nWe are pleased that you have accepted this resolution, so we now consider your complaint resolved.\n\nIf you later become dissatisfied with the resolution of your complaint, you may be able to refer it to the {adr_body_name}, free of charge. You can contact them at {adr_body_contact}.\n\nYours sincerely,\n{agent_name}\n{firm_name}'),
  (_org,'information_request','en'$a$;
BEGIN
  d := pg_get_functiondef('public.seed_templates(uuid)'::regprocedure);
  IF position('summary_resolution' in d) = 0 THEN
    IF position(anchor in d) = 0 THEN RAISE EXCEPTION 'seed_templates: expected text not found'; END IF;
    EXECUTE replace(d, anchor, added);
  END IF;
END $do$;

-- Demo: one UK complaint settled on the phone the day after it arrived, closed with an SRC.
DO $do$ DECLARE d text;
  anchor text := $a$

  -- QA sampling of closed cases$a$;
  added text := $a$

  -- Fast resolution example (UK, DISP 1.5).
  PERFORM public.demo_seed_act_as(agt);
  rcv := date_trunc('hour', now()) - interval '6 days' - interval '3 hours';
  INSERT INTO public.complaints(org_id, received_at, channel, country_code, language, complainant_name, complainant_email, customer_ref,
    vulnerable, product, category, summary, desired_outcome, assigned_to, priority)
  VALUES (o, rcv, 'phone', 'GB', 'en', 'Lucy Hammond', 'lucy.hammond@example.com', 'CUS-49991', false, 'card', 'fees_and_charges',
    'Charged a £5 replacement-card fee for a card she had reported faulty.', 'Refund of the fee.', agt, 'standard')
  RETURNING * INTO c;
  PERFORM public.demo_seed_stamp(c.id, rcv);
  t := rcv + interval '20 hours';
  PERFORM public.record_quick_resolution(o, c.id, t, 'Called the customer back: she accepted the £5 refund on the phone.');
  PERFORM public.demo_seed_stamp(c.id, t);
  t := rcv + interval '21 hours';
  INSERT INTO public.letters(org_id, complaint_id, kind, language, subject, body, sent_at)
  VALUES (o, c.id, 'summary_resolution', 'en', 'Your complaint ' || c.reference || ' is resolved',
    E'Dear Lucy Hammond,\n\nThank you for raising your complaint with us on ' || to_char(rcv, 'DD Mon YYYY') || '. Our reference is ' || c.reference
    || E'.\n\nWe should not have charged you for replacing a faulty card. We have refunded the £5 fee to your account, as we agreed on the phone.\n\nWe are pleased that you have accepted this resolution, so we now consider your complaint resolved.\n\nIf you later become dissatisfied with the resolution of your complaint, you may be able to refer it to the Financial Ombudsman Service, free of charge. You can contact the Financial Ombudsman Service at Exchange Tower, London E14 9SR, by phone on 0800 023 4567, or online at www.financial-ombudsman.org.uk.\n\nYours sincerely,\nNorthwind Payments EMI', t);
  PERFORM public.demo_seed_stamp(c.id, t);
  SELECT id INTO rc FROM public.root_causes WHERE org_id = o AND name = 'Incorrect fees applied';
  UPDATE public.complaints SET outcome = 'upheld', root_cause_id = rc, adr_rights_given = true, redress_amount = 5, redress_currency = 'GBP',
    redress_none = false, goodwill_none = true, status = 'closed' WHERE id = c.id;
  UPDATE public.complaints SET closed_at = t WHERE id = c.id;
  PERFORM public.demo_seed_stamp(c.id, t);

  -- QA sampling of closed cases$a$;
BEGIN
  d := pg_get_functiondef('public.demo_seed()'::regprocedure);
  IF position('Fast resolution example' in d) = 0 THEN
    IF position(anchor in d) = 0 THEN RAISE EXCEPTION 'demo_seed: expected text not found'; END IF;
    EXECUTE replace(d, anchor, added);
  END IF;
END $do$;

