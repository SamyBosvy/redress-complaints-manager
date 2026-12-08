-- France pack (upgrade 21). ACPR Recommendation 2022-R-01 (checked 8 Dec 2026). Safe to re-run.
--   §3.1.2: the written answer is due within two months of the date the customer SENT the first written
--   complaint (for a letter, the postmark date). complaints.customer_sent_on records that date; on French
--   two-month (calendar_months) rules the final and extended deadlines count from it. PSD2 business-day
--   rules still count from receipt (CMF L133-45).
--   §3.2: every answer names the mediator, how to refer and when. letters_guard refuses a French final
--   response that does not name the mediator while the route is open; the app checks how and when.
--   French starter letters are seeded for every firm (seed_templates_fr). Demo: Claire Fontaine.

ALTER TABLE public.complaints ADD COLUMN IF NOT EXISTS customer_sent_on date;

CREATE OR REPLACE FUNCTION public.complaint_sent_on_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE d date;
BEGIN
  IF NEW.customer_sent_on IS NULL THEN RETURN NEW; END IF;
  d := public.firm_date(NEW.org_id, NEW.received_at);
  IF NEW.customer_sent_on > d OR NEW.customer_sent_on < d - 365 THEN
    RAISE EXCEPTION 'The date the customer sent the complaint must be on or before the date you received it, and within a year of it';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS complaints_sent_on_guard ON public.complaints;
CREATE TRIGGER complaints_sent_on_guard BEFORE INSERT OR UPDATE OF customer_sent_on, received_at ON public.complaints
  FOR EACH ROW EXECUTE FUNCTION public.complaint_sent_on_guard();

-- Deadlines for a complaint, counting French two-month deadlines from the date the customer sent it.
CREATE OR REPLACE FUNCTION public.complaint_deadlines_from(_org uuid, _country text, _product text, _received timestamptz, _sent date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE d jsonb := public.complaint_deadlines(_org, _country, _product, _received); r public.rule_sets;
BEGIN
  IF _country <> 'FR' OR _sent IS NULL OR _sent >= public.firm_date(_org, _received) THEN RETURN d; END IF;
  SELECT * INTO r FROM public.rule_sets WHERE id = (d->>'rule_set_id')::uuid;
  IF r.final_unit IS DISTINCT FROM 'calendar_months' THEN RETURN d; END IF;
  RETURN d || jsonb_build_object('final_due', public.extended_due_date(_org, _country, _sent, r.final_days, r.final_unit),
                                 'extended_due', public.extended_due_date(_org, _country, _sent, r.extended_days, r.extended_unit));
END $$;
REVOKE EXECUTE ON FUNCTION public.complaint_deadlines_from(uuid, text, text, timestamptz, date) FROM PUBLIC;
DO $do$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE 'REVOKE EXECUTE ON FUNCTION public.complaint_deadlines_from(uuid, text, text, timestamptz, date) FROM anon'; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN EXECUTE 'REVOKE EXECUTE ON FUNCTION public.complaint_deadlines_from(uuid, text, text, timestamptz, date) FROM authenticated'; END IF;
END $do$;

DO $do$ DECLARE d text; i int; pairs text[][] := ARRAY[
  ARRAY['complaints_before_insert()',
    $p$r.extended_days, r.extended_unit);
  END IF;
  RETURN NEW;$p$,
    $p$r.extended_days, r.extended_unit);
    IF NEW.country_code = 'FR' AND r.final_unit = 'calendar_months' AND NEW.customer_sent_on IS NOT NULL AND NEW.customer_sent_on < d THEN
      NEW.final_due := public.extended_due_date(NEW.org_id, NEW.country_code, NEW.customer_sent_on, r.final_days, r.final_unit);
      NEW.extended_due := public.extended_due_date(NEW.org_id, NEW.country_code, NEW.customer_sent_on, r.extended_days, r.extended_unit);
    END IF;
  END IF;
  RETURN NEW;$p$],
  ARRAY['recalculate_complaint(uuid,uuid,text)',
    $p$public.complaint_deadlines(_org,c.country_code,c.product::text,c.received_at)$p$,
    $p$public.complaint_deadlines_from(_org,c.country_code,c.product::text,c.received_at,c.customer_sent_on)$p$],
  ARRAY['edit_complaint_details(uuid,uuid,jsonb,text)',
    $p$'customer_ref','country_code'$p$,
    $p$'customer_ref','customer_sent_on','country_code'$p$],
  ARRAY['edit_complaint_details(uuid,uuid,jsonb,text)',
    $p$IF n.received_at IS DISTINCT FROM c.received_at OR$p$,
    $p$IF n.received_at IS DISTINCT FROM c.received_at OR n.customer_sent_on IS DISTINCT FROM c.customer_sent_on OR$p$],
  ARRAY['edit_complaint_details(uuid,uuid,jsonb,text)',
    $p$deadlines:=public.complaint_deadlines(_org,n.country_code,n.product::text,n.received_at)$p$,
    $p$deadlines:=public.complaint_deadlines_from(_org,n.country_code,n.product::text,n.received_at,n.customer_sent_on)$p$],
  ARRAY['edit_complaint_details(uuid,uuid,jsonb,text)',
    $p$received_at=n.received_at,rule_set_id=n.rule_set_id$p$,
    $p$received_at=n.received_at,customer_sent_on=n.customer_sent_on,rule_set_id=n.rule_set_id$p$],
  ARRAY['complaint_details_guard()',
    $p$'customer_ref','country_code'$p$,
    $p$'customer_ref','customer_sent_on','country_code'$p$],
  ARRAY['letters_guard()',
    $p$IF NEW.kind='progress_update'$p$,
    $p$IF NEW.kind::text LIKE 'final_%' AND c.country_code='FR' AND public.adr_route_open(c.regulated,c.country_code,c.complainant_type) AND EXISTS(SELECT 1 FROM public.org_countries oc WHERE oc.org_id=NEW.org_id AND oc.country_code='FR' AND length(trim(coalesce(oc.adr_name,'')))>0 AND position(lower(trim(oc.adr_name)) in lower(NEW.body))=0) THEN RAISE EXCEPTION 'A French final response must name the mediator and say how and when to refer the complaint (ACPR 2022-R-01)'; END IF; IF NEW.kind='progress_update'$p$],
  ARRAY['seed_templates(uuid)',
    $p$PERFORM public.seed_templates_es(_org);$p$,
    $p$PERFORM public.seed_templates_es(_org);
  PERFORM public.seed_templates_fr(_org);$p$]];
BEGIN
  FOR i IN 1..array_length(pairs, 1) LOOP
    d := pg_get_functiondef(('public.' || pairs[i][1])::regprocedure);
    IF position(pairs[i][3] in d) > 0 THEN CONTINUE; END IF;
    IF position(pairs[i][2] in d) = 0 THEN RAISE EXCEPTION '%: expected text not found', pairs[i][1]; END IF;
    EXECUTE replace(d, pairs[i][2], pairs[i][3]);
  END LOOP;
END $do$;

-- French starter letters. Final responses name the mediator, how to reach it and when (ACPR 2022-R-01 §3.2;
-- one year from the written complaint: Code de la consommation L612-2).
CREATE OR REPLACE FUNCTION public.seed_templates_fr(_org uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE adr text := E'\n\nSi notre réponse ne vous satisfait pas, vous pouvez saisir gratuitement {adr_body_name} dès à présent, dans un délai d’un an à compter de votre réclamation écrite auprès de nos services. Coordonnées : {adr_body_contact}.';
        sig text := E'\n\nCordialement,\n{agent_name}\n{firm_name}';
BEGIN
  INSERT INTO public.templates (org_id, kind, language, subject, body) VALUES
  (_org,'acknowledgement','fr','Votre réclamation {reference}', E'Bonjour {customer_name},\n\nNous avons bien reçu votre réclamation le {date_received}. Sa référence est {reference}.\n\nNous vous adresserons notre réponse au plus tard le {final_deadline}.\n\nLes informations sur le traitement des réclamations sont disponibles sur notre page dédiée : {complaints_procedure_url}' || sig),
  (_org,'holding','fr','Point sur votre réclamation {reference}', E'Bonjour {customer_name},\n\nNous poursuivons l’examen de votre réclamation {reference}. Nous n’avons pas encore pu le terminer car [reason for the delay].\n\nNous vous adresserons notre réponse au plus tard le {final_deadline}.' || sig),
  (_org,'final_upheld','fr','Réponse à votre réclamation {reference}', E'Bonjour {customer_name},\n\nNous avons terminé l’examen de votre réclamation reçue le {date_received}. Nous y faisons droit.\n\n[Constatations et solution]' || adr || sig),
  (_org,'final_partially_upheld','fr','Réponse à votre réclamation {reference}', E'Bonjour {customer_name},\n\nNous avons terminé l’examen de votre réclamation reçue le {date_received}. Nous y faisons droit en partie.\n\n[Constatations, solution et motifs]' || adr || sig),
  (_org,'final_not_upheld','fr','Réponse à votre réclamation {reference}', E'Bonjour {customer_name},\n\nNous avons terminé l’examen de votre réclamation reçue le {date_received}. Nous ne pouvons pas y faire droit.\n\n[Constatations et motifs]' || adr || sig),
  (_org,'information_request','fr','Informations nécessaires pour votre réclamation {reference}', E'Bonjour {customer_name},\n\nAfin d’examiner votre réclamation {reference}, nous avons besoin des informations suivantes :\n\n[Informations nécessaires]' || sig),
  (_org,'closure','fr','Clôture de votre réclamation {reference}', E'Bonjour {customer_name},\n\nNous avons clôturé votre réclamation {reference}.' || sig)
  ON CONFLICT DO NOTHING;
END $$;
REVOKE EXECUTE ON FUNCTION public.seed_templates_fr(uuid) FROM PUBLIC;
DO $do$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE 'REVOKE EXECUTE ON FUNCTION public.seed_templates_fr(uuid) FROM anon'; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN EXECUTE 'REVOKE EXECUTE ON FUNCTION public.seed_templates_fr(uuid) FROM authenticated'; END IF;
END $do$;
SELECT public.seed_templates_fr(id) FROM public.organisations;

-- Demo: French final responses say when to go to the mediator; one French customer posted her letter
-- five days before it arrived, so her two-month deadline counts from the postmark.
DO $do$ DECLARE d text; i int; pairs text[][] := ARRAY[
  ARRAY[$p$adr_text := CASE WHEN rec.cc = 'ES' THEN$p$,
    $p$adr_text := CASE WHEN rec.cc = 'FR' THEN
      'If you are not satisfied with our response, you can refer your complaint to ' || v_adr || ', free of charge, now that you have our answer. You must do so within one year of your written complaint to us. You can contact the mediator at ' || v_adr_contact || '.'
      WHEN rec.cc = 'ES' THEN$p$],
  ARRAY[E'\n\n  -- Fast resolution example (UK, DISP 1.5).',
    $p$

  -- France: two-month answer counted from the date the customer posted the complaint (ACPR 2022-R-01 §3.1.2).
  PERFORM public.demo_seed_act_as(agt);
  rcv := date_trunc('day', now()) - interval '9 days' + interval '10 hours';
  INSERT INTO public.complaints(org_id, received_at, customer_sent_on, channel, country_code, language, complainant_name, complainant_email, customer_ref,
    vulnerable, product, category, summary, desired_outcome, assigned_to, priority)
  VALUES (o, rcv, public.firm_date(o, rcv) - 5, 'letter', 'FR', 'fr', 'Claire Fontaine', 'claire.fontaine@example.com', 'CUS-49995', false, 'other', 'fees_and_charges',
    'Charged 25 EUR for an account certificate (attestation) she was told would be free. Letter posted five days before it arrived.', 'Refund the 25 EUR fee.', agt, 'standard')
  RETURNING * INTO c;
  PERFORM public.demo_seed_stamp(c.id, rcv);
  t := rcv + interval '2 days';
  INSERT INTO public.letters(org_id, complaint_id, kind, language, subject, body, sent_at)
  VALUES (o, c.id, 'acknowledgement', 'fr', 'Votre réclamation ' || c.reference,
    E'Bonjour Claire Fontaine,\n\nNous avons bien reçu votre réclamation le ' || to_char(rcv, 'DD/MM/YYYY') || '. Sa référence est ' || c.reference
    || E'.\n\nNous vous adresserons notre réponse au plus tard le ' || to_char(c.final_due, 'DD/MM/YYYY')
    || E'.\n\nLes informations sur le traitement des réclamations sont disponibles sur notre page dédiée : https://northwind-payments.example/complaints\n\nCordialement,\nNorthwind Payments EMI', t);
  UPDATE public.complaints SET status = 'acknowledged' WHERE id = c.id;
  PERFORM public.demo_seed_stamp(c.id, t);
  UPDATE public.complaints SET status = 'under_investigation' WHERE id = c.id;
  PERFORM public.demo_seed_stamp(c.id, t + interval '1 hour');

  -- Fast resolution example (UK, DISP 1.5).$p$]];
BEGIN
  FOR i IN 1..array_length(pairs, 1) LOOP
    d := pg_get_functiondef('public.demo_seed()'::regprocedure);
    IF position(pairs[i][2] in d) > 0 THEN CONTINUE; END IF;
    IF position(pairs[i][1] in d) = 0 THEN RAISE EXCEPTION 'demo_seed: expected text not found (%)', i; END IF;
    EXECUTE replace(d, pairs[i][1], pairs[i][2]);
  END LOOP;
END $do$;
