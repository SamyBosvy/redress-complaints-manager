-- Spain. (1) Its extended deadline is one month from receipt, not 35 business days
-- (RDL 19/2018 art. 69.2), so rule sets can count the extended deadline in calendar months and
-- every deadline calculation uses extended_due_date(). (2) Spanish starter letters, whose final
-- responses state the route to the Banco de España complaints service (Ley 10/2025), seeded for
-- every firm. (3) The demo firm covers Spain: Banco de España as ADR body, Spanish national
-- holidays to Dec 2027, the one-month rule, and three Spanish customers. Safe to re-run.
ALTER TABLE public.rule_sets ADD COLUMN IF NOT EXISTS extended_unit text NOT NULL DEFAULT 'business_days';
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='rule_sets_extended_unit_check' AND conrelid='public.rule_sets'::regclass) THEN
    ALTER TABLE public.rule_sets ADD CONSTRAINT rule_sets_extended_unit_check CHECK (extended_unit IN ('business_days','calendar_months') AND (extended_unit='business_days' OR extended_days BETWEEN 1 AND 12));
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.extended_due_date(_org uuid, _country text, _start date, _n integer, _unit text)
RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN _unit = 'calendar_months' THEN (_start + make_interval(months => _n))::date
              ELSE public.add_business_days(_org, _country, _start, _n) END
$$;

DO $do$ DECLARE f text; d text; pairs text[][] := ARRAY[
  ARRAY['complaints_before_insert()', 'public.add_business_days(NEW.org_id, NEW.country_code, d, r.extended_days)', 'public.extended_due_date(NEW.org_id, NEW.country_code, d, r.extended_days, r.extended_unit)'],
  ARRAY['complaint_deadlines(uuid,text,text,timestamp with time zone)', 'public.add_business_days(_org,_country,d,r.extended_days)', 'public.extended_due_date(_org,_country,d,r.extended_days,r.extended_unit)'],
  ARRAY['reopen_deadlines(uuid,uuid,text)', 'public.add_business_days(_org,c.country_code,d,r.extended_days)', 'public.extended_due_date(_org,c.country_code,d,r.extended_days,r.extended_unit)']];
  i int;
BEGIN
  FOR i IN 1..array_length(pairs,1) LOOP
    d := pg_get_functiondef(('public.'||pairs[i][1])::regprocedure);
    IF position(pairs[i][3] in d) > 0 THEN CONTINUE; END IF;
    IF position(pairs[i][2] in d) = 0 THEN RAISE EXCEPTION '%: expected text not found', pairs[i][1]; END IF;
    EXECUTE replace(d, pairs[i][2], pairs[i][3]);
  END LOOP;
END $do$;

CREATE OR REPLACE FUNCTION public.seed_templates_es(_org uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE adr text := E'\n\nSi no está conforme con nuestra respuesta, puede presentar su reclamación, de forma gratuita, ante {adr_body_name}. Datos de contacto: {adr_body_contact}.';
BEGIN
  INSERT INTO public.templates (org_id, kind, language, subject, body) VALUES
  (_org,'acknowledgement','es','Su reclamación {reference}', E'Estimado/a {customer_name}:\n\nGracias por ponerse en contacto con nosotros. Recibimos su reclamación el {date_received} y su número de referencia es {reference}.\n\nLe enviaremos nuestra respuesta definitiva a más tardar el {final_deadline}.\n\nAtentamente,\n{agent_name}\n{firm_name}'),
  (_org,'holding','es','Información sobre su reclamación {reference}', E'Estimado/a {customer_name}:\n\nSeguimos investigando su reclamación {reference}. No hemos podido completar la investigación porque [reason for the delay].\n\nLe enviaremos nuestra respuesta definitiva a más tardar el {final_deadline}.\n\nAtentamente,\n{agent_name}\n{firm_name}'),
  (_org,'final_upheld','es','Respuesta definitiva a su reclamación {reference}', E'Estimado/a {customer_name}:\n\nHemos finalizado la investigación de su reclamación recibida el {date_received}. Estimamos su reclamación.\n\n[Conclusiones y solución]' || adr || E'\n\nAtentamente,\n{agent_name}\n{firm_name}'),
  (_org,'final_partially_upheld','es','Respuesta definitiva a su reclamación {reference}', E'Estimado/a {customer_name}:\n\nHemos finalizado la investigación de su reclamación recibida el {date_received}. Estimamos parcialmente su reclamación.\n\n[Conclusiones y solución]' || adr || E'\n\nAtentamente,\n{agent_name}\n{firm_name}'),
  (_org,'final_not_upheld','es','Respuesta definitiva a su reclamación {reference}', E'Estimado/a {customer_name}:\n\nHemos finalizado la investigación de su reclamación recibida el {date_received}. No estimamos su reclamación.\n\n[Conclusiones y motivos]' || adr || E'\n\nAtentamente,\n{agent_name}\n{firm_name}'),
  (_org,'information_request','es','Información necesaria para su reclamación {reference}', E'Estimado/a {customer_name}:\n\nPara investigar su reclamación {reference}, necesitamos la siguiente información:\n\n[Información necesaria]\n\nAtentamente,\n{agent_name}\n{firm_name}'),
  (_org,'closure','es','Su reclamación {reference} se ha cerrado', E'Estimado/a {customer_name}:\n\nHemos cerrado su reclamación {reference}.\n\nAtentamente,\n{agent_name}\n{firm_name}')
  ON CONFLICT DO NOTHING;
END $$;
REVOKE EXECUTE ON FUNCTION public.seed_templates_es(uuid) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN EXECUTE 'REVOKE EXECUTE ON FUNCTION public.seed_templates_es(uuid) FROM anon'; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN EXECUTE 'REVOKE EXECUTE ON FUNCTION public.seed_templates_es(uuid) FROM authenticated'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.seed_templates(_org uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE adr text := E'\n\n{adr_referral}';
BEGIN
  INSERT INTO public.templates (org_id, kind, language, subject, body) VALUES
  (_org,'acknowledgement','en','Your complaint {reference}', E'Dear {customer_name},\n\nThank you for contacting us. We received your complaint on {date_received} and our reference is {reference}.\n\nWe will send you our final response by {final_deadline}.\n\nYours sincerely,\n{agent_name}\n{firm_name}'),
  (_org,'holding','en','Update on your complaint {reference}', E'Dear {customer_name},\n\nWe are still investigating your complaint {reference}. We have not been able to complete our investigation because [reason for the delay].\n\nWe will send you our final response by {final_deadline}.\n\nYours sincerely,\n{agent_name}\n{firm_name}'),
  (_org,'final_upheld','en','Final response to your complaint {reference}', E'Dear {customer_name},\n\nWe have completed our investigation of your complaint received on {date_received}. We uphold your complaint.\n\n[Findings and remedy]' || adr || E'\n\nYours sincerely,\n{agent_name}\n{firm_name}'),
  (_org,'final_partially_upheld','en','Final response to your complaint {reference}', E'Dear {customer_name},\n\nWe have completed our investigation of your complaint received on {date_received}. We partially uphold your complaint.\n\n[Findings and remedy]' || adr || E'\n\nYours sincerely,\n{agent_name}\n{firm_name}'),
  (_org,'final_not_upheld','en','Final response to your complaint {reference}', E'Dear {customer_name},\n\nWe have completed our investigation of your complaint received on {date_received}. We do not uphold your complaint.\n\n[Findings and reasons]' || adr || E'\n\nYours sincerely,\n{agent_name}\n{firm_name}'),
  (_org,'information_request','en','Information needed for your complaint {reference}', E'Dear {customer_name},\n\nTo investigate your complaint {reference}, we need the following information:\n\n[Information needed]\n\nYours sincerely,\n{agent_name}\n{firm_name}'),
  (_org,'closure','en','Your complaint {reference} is closed', E'Dear {customer_name},\n\nWe have now closed your complaint {reference}.\n\nYours sincerely,\n{agent_name}\n{firm_name}')
  ON CONFLICT DO NOTHING;
  PERFORM public.seed_templates_es(_org);
END $$;

CREATE OR REPLACE FUNCTION public.demo_seed() RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  prev_claims text := current_setting('request.jwt.claims', true);
  prev_sub text := current_setting('request.jwt.claim.sub', true);
  prev_role text := current_setting('request.jwt.claim.role', true);
  prev_claim text := current_setting('request.jwt.claim', true);
  mgr uuid; agt uuid; qa uuid; ro uuid; o uuid;
  rec record; c public.complaints; handler uuid; rcv timestamptz; t timestamptz; fin timestamptz;
  v_adr text; v_adr_contact text; adr_text text; v_kind public.template_kind; lid uuid; rc uuid;
  n int := 0; v_user uuid;
BEGIN
  SELECT u.id INTO mgr FROM auth.users u JOIN public.demo_accounts d ON d.email = lower(btrim(u.email)) WHERE u.email_confirmed_at IS NOT NULL AND d.role = 'complaints_manager' LIMIT 1;
  SELECT u.id INTO agt FROM auth.users u JOIN public.demo_accounts d ON d.email = lower(btrim(u.email)) WHERE u.email_confirmed_at IS NOT NULL AND d.role = 'agent' LIMIT 1;
  SELECT u.id INTO qa  FROM auth.users u JOIN public.demo_accounts d ON d.email = lower(btrim(u.email)) WHERE u.email_confirmed_at IS NOT NULL AND d.role = 'qa_reviewer' LIMIT 1;
  SELECT u.id INTO ro  FROM auth.users u JOIN public.demo_accounts d ON d.email = lower(btrim(u.email)) WHERE u.email_confirmed_at IS NOT NULL AND d.role = 'read_only' LIMIT 1;
  IF mgr IS NULL OR agt IS NULL OR qa IS NULL OR ro IS NULL THEN RAISE EXCEPTION 'Demo accounts are not ready (all four must exist with a verified email)'; END IF;

  PERFORM public.demo_seed_act_as(NULL);
  UPDATE public.profiles SET full_name = 'Aoife Byrne' WHERE id = mgr;
  UPDATE public.profiles SET full_name = 'Tomás Walsh' WHERE id = agt;
  UPDATE public.profiles SET full_name = 'Marta Nowak' WHERE id = qa;
  UPDATE public.profiles SET full_name = 'Pieter de Vries' WHERE id = ro;

  INSERT INTO public.organisations(legal_name, licence_type, home_country, regulator, setup_complete, qa_required, qa_sample_pct,
    trial_ends_at, created_by, firm_address, base_currency, complaints_email, time_zone, copilot_enabled,
    registered_office, company_number, regulator_reference)
  VALUES ('Northwind Payments EMI (demo)', 'e_money_institution', 'IE', 'Central Bank of Ireland', true, true, 0,
    now() + interval '10 years', mgr, E'2 Example Quay\nDublin 1\nIreland', 'EUR', 'complaints@northwind.example', 'Europe/Dublin', true,
    E'2 Example Quay, Dublin 1, Ireland', 'DEMO-000000', 'DEMO-C00000')
  RETURNING id INTO o;
  INSERT INTO public.org_members(org_id, user_id, role) VALUES (o, mgr, 'complaints_manager'), (o, agt, 'agent'), (o, qa, 'qa_reviewer'), (o, ro, 'read_only');
  INSERT INTO public.rule_sets(org_id, name, ack_days, final_days, extended_days, is_default) VALUES (o, 'PSD2 payment services', 1, 15, 35, true);
  PERFORM public.seed_templates(o);
  INSERT INTO public.org_countries(org_id, country_code, adr_name, adr_website, adr_contact) VALUES
    (o, 'IE', 'Financial Services and Pensions Ombudsman', 'https://www.fspo.ie', 'Lincoln House, Lincoln Place, Dublin 2, D02 VH29, +353 1 567 7000, info@fspo.ie'),
    (o, 'FR', 'Médiateur de l''ASF', 'https://www.lemediateur.asf-france.com', 'Médiateur de l''ASF, 75854 Paris Cedex 17'),
    (o, 'PL', 'Rzecznik Finansowy', 'https://rf.gov.pl', 'Biuro Rzecznika Finansowego, Al. Jerozolimskie 87, 02-001 Warszawa'),
    (o, 'NL', 'Kifid', 'https://www.kifid.nl', 'Kifid, Postbus 93257, 2509 AG Den Haag'),
    (o, 'ES', 'Banco de España – Departamento de Conducta de Entidades', 'https://clientebancario.bde.es', 'C/ Alcalá 48, 28014 Madrid; 900 54 54 54 or +34 91 338 88 30; online through the Banco de España Sede Electrónica (sedeelectronica.bde.es)');
  WITH rs AS (INSERT INTO public.rule_sets(org_id, name, ack_days, final_days, extended_days, extended_unit, is_default)
    VALUES (o, 'Spain – RDL 19/2018 (one month)', 1, 15, 1, 'calendar_months', false) RETURNING id)
  INSERT INTO public.rule_set_assignments(org_id, rule_set_id, country_code, product) SELECT o, rs.id, 'ES', NULL FROM rs;
  INSERT INTO public.holidays(org_id, country_code, holiday_date, name)
  SELECT o, cc, d::date, nm FROM (VALUES
    ('IE','2026-12-25','Christmas Day'),('IE','2026-12-26','St Stephen''s Day'),('IE','2026-12-28','St Stephen''s Day (substitute day)'),('IE','2027-01-01','New Year''s Day'),('IE','2027-02-01','St Brigid''s Day'),('IE','2027-03-17','St Patrick''s Day'),('IE','2027-03-29','Easter Monday'),
    ('IE','2027-05-03','May bank holiday'),('IE','2027-06-07','June bank holiday'),('IE','2027-08-02','August bank holiday'),('IE','2027-10-25','October bank holiday'),('IE','2027-12-25','Christmas Day'),('IE','2027-12-26','St Stephen''s Day'),('IE','2027-12-27','St Stephen''s Day (substitute day)'),
    ('FR','2026-12-25','Noël'),('FR','2027-01-01','Jour de l''an'),('FR','2027-03-29','Lundi de Pâques'),
    ('FR','2027-05-01','Fête du travail'),('FR','2027-05-06','Ascension'),('FR','2027-05-08','Victoire 1945'),('FR','2027-05-17','Lundi de Pentecôte'),('FR','2027-07-14','Fête nationale'),('FR','2027-08-15','Assomption'),('FR','2027-11-01','Toussaint'),('FR','2027-11-11','Armistice 1918'),('FR','2027-12-25','Noël'),
    ('PL','2026-12-24','Wigilia Bożego Narodzenia'),('PL','2026-12-25','Boże Narodzenie'),('PL','2026-12-26','Drugi dzień Bożego Narodzenia'),('PL','2027-01-01','Nowy Rok'),('PL','2027-01-06','Trzech Króli'),('PL','2027-03-28','Wielkanoc'),('PL','2027-03-29','Poniedziałek Wielkanocny'),
    ('PL','2027-05-01','Święto Pracy'),('PL','2027-05-03','Święto Konstytucji 3 Maja'),('PL','2027-05-16','Zielone Świątki'),('PL','2027-05-27','Boże Ciało'),('PL','2027-08-15','Wniebowzięcie Najświętszej Maryi Panny'),('PL','2027-11-01','Wszystkich Świętych'),('PL','2027-11-11','Narodowe Święto Niepodległości'),('PL','2027-12-24','Wigilia Bożego Narodzenia'),('PL','2027-12-25','Boże Narodzenie'),('PL','2027-12-26','Drugi dzień Bożego Narodzenia'),
    ('NL','2026-12-25','Eerste Kerstdag'),('NL','2026-12-26','Tweede Kerstdag'),('NL','2027-01-01','Nieuwjaarsdag'),('NL','2027-03-28','Eerste Paasdag'),('NL','2027-03-29','Tweede Paasdag'),
    ('NL','2027-04-27','Koningsdag'),('NL','2027-05-06','Hemelvaartsdag'),('NL','2027-05-16','Eerste Pinksterdag'),('NL','2027-05-17','Tweede Pinksterdag'),('NL','2027-12-25','Eerste Kerstdag'),('NL','2027-12-26','Tweede Kerstdag'),
    ('ES','2026-12-06','Día de la Constitución Española'),('ES','2026-12-08','La Inmaculada Concepción'),('ES','2026-12-25','Navidad'),('ES','2027-01-01','Año Nuevo'),('ES','2027-01-06','Día de los Reyes Magos'),('ES','2027-03-26','Viernes Santo'),
    ('ES','2027-05-01','Día del Trabajador'),('ES','2027-08-15','Asunción'),('ES','2027-10-12','Fiesta Nacional de España'),('ES','2027-11-01','Todos los Santos'),('ES','2027-12-06','Día de la Constitución Española'),('ES','2027-12-08','La Inmaculada Concepción'),('ES','2027-12-25','Navidad')
  ) AS h(cc, d, nm);

  FOR rec IN SELECT * FROM (VALUES
  -- name, email, country, channel, product, category, summary, desired outcome, days ago, handler, priority, target, outcome, redress, currency, goodwill, root cause, vulnerability driver
  ('Siobhán Kelly','siobhan.kelly@example.com','IE','email','card','fees_and_charges','Charged a €3.50 foreign-exchange fee on a card payment in euro.','Refund of the fee.',0,NULL,'standard','R',NULL,NULL,NULL,NULL,NULL,NULL),
  ('Julien Moreau','julien.moreau@example.com','FR','web_form','e_money_wallet','account_blocked_or_closed','Wallet blocked after a top-up; cannot access €410.','Unblock the wallet.',1,NULL,'high','R',NULL,NULL,NULL,NULL,NULL,NULL),
  ('Katarzyna Wiśniewska','k.wisniewska@example.com','PL','phone','credit_transfer','payment_delay_or_failure','Transfer to a landlord not received after three days.','Confirm the transfer and pay any late fee.',6,'agent','standard','R',NULL,NULL,NULL,NULL,NULL,NULL),
  ('Daan Visser','daan.visser@example.com','NL','chat','card','customer_service','Chat agent closed the conversation without answering.','An answer and an apology.',7,'agent','standard','R',NULL,NULL,NULL,NULL,NULL,NULL),
  ('Ciarán Doyle','ciaran.doyle@example.com','IE','email','direct_debit','payment_delay_or_failure','Gym direct debit collected twice in one month.','Refund of the duplicate collection.',4,'agent','standard','A',NULL,NULL,NULL,NULL,NULL,NULL),
  ('Camille Laurent','camille.laurent@example.com','FR','letter','e_money_wallet','fees_and_charges','Monthly inactivity fee charged although the wallet was used.','Refund of inactivity fees.',5,'manager','standard','A',NULL,NULL,NULL,NULL,NULL,NULL),
  ('Piotr Zieliński','piotr.zielinski@example.com','PL','phone','card','unauthorised_transaction','Three card payments he does not recognise, total 890 PLN.','Refund of the payments.',6,'agent','high','A',NULL,NULL,NULL,NULL,NULL,'health'),
  ('Carmen Ruiz','carmen.ruiz@example.com','ES','email','merchant_acquiring','refund_or_chargeback','Customer refund issued through the terminal never reached her shop customer.','Trace the refund.',7,'agent','standard','A',NULL,NULL,NULL,NULL,NULL,NULL),
  ('Niamh O''Brien','niamh.obrien@example.com','IE','social_media','e_money_wallet','fraud_or_scam','Sent €1,200 to an investment scam via the wallet after a fake advert.','Recover the money.',8,'agent','high','A',NULL,NULL,NULL,NULL,NULL,NULL),
  ('Seán Murphy','sean.murphy@example.com','IE','email','credit_transfer','payment_delay_or_failure','SEPA instant transfer took two days.','Explanation and compensation.',10,'agent','standard','I',NULL,NULL,NULL,NULL,NULL,NULL),
  ('Élodie Bernard','elodie.bernard@example.com','FR','email','card','refund_or_chargeback','Chargeback for an undelivered order rejected without reasons.','Reopen the chargeback.',12,'agent','standard','I',NULL,NULL,NULL,NULL,NULL,NULL),
  ('Tomasz Kamiński','t.kaminski@example.com','PL','web_form','payment_account','account_blocked_or_closed','Account closed with seven days'' notice, no reason given.','Reopen the account or explain why.',14,'manager','standard','I',NULL,NULL,NULL,NULL,NULL,NULL),
  ('Aoife Ryan','aoife.ryan@example.com','IE','phone','card','fees_and_charges','ATM fee charged twice for one withdrawal abroad.','Refund of the second fee.',17,'agent','standard','I',NULL,NULL,NULL,NULL,NULL,NULL),
  ('Lotte Bakker','lotte.bakker@example.com','NL','email','e_money_wallet','customer_service','Asked three times for statements in large print.','Statements in an accessible format.',18,'agent','standard','I',NULL,NULL,NULL,NULL,NULL,'capability'),
  ('Antoine Dubois','antoine.dubois@example.com','FR','letter','credit_transfer','unauthorised_transaction','Transfer of €2,300 made after a call from someone posing as the bank.','Full refund.',24,'agent','high','I',NULL,NULL,NULL,NULL,NULL,NULL),
  ('Eoin Walsh','eoin.walsh@example.com','IE','chat','direct_debit','other','Direct debit mandate still active after cancelling.','Cancel the mandate.',9,'agent','standard','I',NULL,NULL,NULL,NULL,NULL,NULL),
  ('Lucía Fernández','lucia.fernandez@example.com','ES','web_form','card','payment_delay_or_failure','Card declined at checkout although the balance was enough.','Explanation.',11,'manager','standard','I',NULL,NULL,NULL,NULL,NULL,NULL),
  ('Gráinne Nolan','grainne.nolan@example.com','IE','email','payment_account','data_protection','Statements sent to an old address after an update.','Confirmation the data was corrected.',16,'agent','standard','H',NULL,NULL,NULL,NULL,NULL,NULL),
  ('Magdalena Wójcik','m.wojcik@example.com','PL','email','merchant_acquiring','payment_delay_or_failure','Card settlements for her shop delayed by a week.','Settlement and compensation.',20,'agent','high','H',NULL,NULL,NULL,NULL,NULL,NULL),
  ('Léa Petit','lea.petit@example.com','FR','letter','e_money_wallet','fraud_or_scam','Wallet used after her phone was stolen.','Refund of €640.',30,'manager','standard','H',NULL,NULL,NULL,NULL,NULL,NULL),
  ('Bram van Dijk','bram.vandijk@example.com','NL','phone','card','refund_or_chargeback','Hotel refund of €310 not credited after a bereavement cancellation.','Credit of the refund.',26,'agent','standard','H',NULL,NULL,NULL,NULL,NULL,'life_event'),
  ('Patrick Byrne','patrick.byrne@example.com','IE','email','card','fees_and_charges','Card replacement fee charged for a card the bank cancelled.','Refund of €10 fee.',13,'agent','standard','Q','upheld',10,'EUR',NULL,'Incorrect fees applied',NULL),
  ('Hugo Martin','hugo.martin@example.com','FR','web_form','credit_transfer','customer_service','Says the payee name check gave a false warning.','Apology.',15,'agent','standard','Q','not_upheld',NULL,NULL,NULL,'Customer error – no firm fault',NULL),
  ('Anna Lewandowska','anna.lewandowska@example.com','PL','email','payment_account','fees_and_charges','Monthly fee increased without two months'' notice.','Refund of the difference.',19,'manager','standard','Q','partially_upheld',24,'PLN',NULL,'Communication failure',NULL),
  ('Joris Smit','joris.smit@example.com','NL','email','e_money_wallet','payment_delay_or_failure','Top-up by bank transfer took four days.','Compensation.',14,'agent','standard','QR','upheld',5,'EUR',NULL,'System/technical error',NULL),
  ('Orla Fitzgerald','orla.fitzgerald@example.com','IE','phone','card','unauthorised_transaction','Online payment of €75 she did not make.','Refund.',12,'agent','high','F','upheld',75,'EUR',NULL,'Fraud controls',NULL),
  ('Michał Nowicki','m.nowicki@example.com','PL','web_form','credit_transfer','payment_delay_or_failure','International transfer returned by the receiving bank.','Refund of fees.',16,'agent','standard','F','not_upheld',NULL,NULL,NULL,'Third-party/partner error',NULL),
  ('Manon Leroy','manon.leroy@example.com','FR','email','e_money_wallet','account_blocked_or_closed','Wallet limited during identity checks for three weeks.','Compensation for the delay.',22,'manager','standard','F','partially_upheld',30,'EUR',NULL,'Process not followed',NULL),
  ('Javier Martín','javier.martin@example.com','ES','chat','card','fees_and_charges','Charged a cash-advance fee for a casino-coded merchant.','Refund of the fee.',13,'agent','standard','F','upheld',8.50,'EUR',NULL,'Incorrect fees applied',NULL),
  ('Declan Hughes','declan.hughes@example.com','IE','email','direct_debit','refund_or_chargeback','Direct debit refund claim refused.','Refund under the SEPA guarantee.',20,'agent','standard','C','upheld',25,'EUR',NULL,'Process not followed',NULL),
  ('Sophie Lambert','sophie.lambert@example.com','FR','letter','card','fees_and_charges','Disputes the annual card fee.','Refund.',25,'agent','standard','C','not_upheld',NULL,NULL,NULL,'Policy/product design',NULL),
  ('Paweł Kowalczyk','p.kowalczyk@example.com','PL','phone','payment_account','customer_service','Rude call-centre agent and no call-back.','Apology and compensation.',30,'manager','standard','C','partially_upheld',120,'PLN',20,'Communication failure',NULL),
  ('Emma de Boer','emma.deboer@example.com','NL','web_form','credit_transfer','payment_delay_or_failure','Salary transfer delayed by an outage.','Interest and costs.',35,'agent','standard','C','upheld',15,'EUR',NULL,'System/technical error',NULL),
  ('Conor Gallagher','conor.gallagher@example.com','IE','email','card','unauthorised_transaction','Says a subscription renewal was not authorised.','Refund.',40,'agent','standard','C','not_upheld',NULL,NULL,NULL,'Customer error – no firm fault',NULL),
  ('Róisín Quinn','roisin.quinn@example.com','IE','letter','e_money_wallet','fraud_or_scam','Lost €240 to a fake delivery text; says warnings were weak.','Refund.',45,'agent','high','CH','upheld',240,'EUR',NULL,'Fraud controls',NULL),
  ('Mathieu Garnier','mathieu.garnier@example.com','FR','email','merchant_acquiring','fees_and_charges','Terminal rental charged after the contract ended.','Refund of two months.',50,'manager','standard','C','partially_upheld',60,'EUR',NULL,'Process not followed',NULL),
  ('Agnieszka Mazur','a.mazur@example.com','PL','chat','card','refund_or_chargeback','Chargeback request for a cancelled flight.','Refund.',18,'agent','standard','W','withdrawn',NULL,NULL,NULL,'Other',NULL),
  ('Ruben Vos','ruben.vos@example.com','NL','phone','payment_account','account_blocked_or_closed','Account restricted after a large cash deposit.','Remove the restriction.',55,'agent','standard','C','not_upheld',NULL,NULL,NULL,'Policy/product design',NULL),
  ('Fionnuala Brennan','f.brennan@example.com','IE','email','credit_transfer','fraud_or_scam','Paid a fake invoice; says the payee warning came too late.','Refund of €3,800.',40,'agent','high','AP','not_upheld',NULL,NULL,NULL,'Customer error – no firm fault',NULL),
  ('Isabelle Roux','isabelle.roux@example.com','FR','letter','card','fees_and_charges','Overdraft-style fee on a prepaid card.','Refund of all fees.',70,'manager','standard','AC','not_upheld',NULL,NULL,NULL,'Policy/product design',NULL)
  ) AS v(name,email,cc,channel,product,category,summary,desired,days,who,priority,target,outcome,redress,cur,goodwill,root,driver)
  LOOP
    n := n + 1;
    handler := CASE rec.who WHEN 'agent' THEN agt WHEN 'manager' THEN mgr ELSE NULL END;
    rcv := date_trunc('hour', now()) - make_interval(days => rec.days) - interval '3 hours';
    SELECT oc.adr_name, oc.adr_contact INTO v_adr, v_adr_contact FROM public.org_countries oc WHERE oc.org_id = o AND oc.country_code = rec.cc;
    adr_text := CASE WHEN rec.cc = 'ES' THEN
      'If you are not satisfied with our response, you can refer your complaint, free of charge, to the complaints service of the Banco de España (Departamento de Conducta de Entidades). You can contact it at C/ Alcalá 48, 28014 Madrid, by phone on 900 54 54 54 or +34 91 338 88 30, or online through the Banco de España Sede Electrónica (sedeelectronica.bde.es).'
      WHEN rec.cc = 'IE' THEN
      'If you are not satisfied with our response, you have the right to refer your complaint to the Financial Services and Pensions Ombudsman (FSPO), free of charge. The FSPO is an independent body that deals with complaints about financial service providers. You can contact the FSPO at Lincoln House, Lincoln Place, Dublin 2, D02 VH29, by phone on +353 1 567 7000, by email at info@fspo.ie or online at www.fspo.ie.'
      ELSE 'If you are not satisfied with our response, you can refer your complaint to ' || v_adr || ', free of charge: ' || v_adr_contact || '.' END;

    -- Logged by the handler (or the manager for unassigned web/social complaints).
    PERFORM public.demo_seed_act_as(coalesce(handler, mgr));
    INSERT INTO public.complaints(org_id, received_at, channel, country_code, language, complainant_name, complainant_email, customer_ref,
      vulnerable, product, category, summary, desired_outcome, assigned_to, priority)
    VALUES (o, rcv, rec.channel::public.complaint_channel, rec.cc, 'en', rec.name, rec.email, 'CUS-' || (40000 + n * 37)::text,
      rec.driver IS NOT NULL, rec.product::public.complaint_product, rec.category::public.complaint_category, rec.summary, rec.desired,
      handler, rec.priority::public.complaint_priority)
    RETURNING * INTO c;
    IF rec.driver IS NOT NULL THEN
      UPDATE public.complaint_vulnerability SET drivers = ARRAY[rec.driver], customer_consented = true,
        adjustments = CASE rec.driver WHEN 'capability' THEN ARRAY['alternative_format','simplified_language'] ELSE ARRAY['extra_time','preferred_channel'] END,
        adjustments_note = CASE rec.driver WHEN 'health' THEN 'Customer is in hospital; call only after 4pm.'
          WHEN 'capability' THEN 'Large-print statements requested.' ELSE 'Recent bereavement; extra time to send documents.' END
      WHERE complaint_id = c.id;
    END IF;
    PERFORM public.demo_seed_stamp(c.id, rcv);
    CONTINUE WHEN rec.target = 'R';

    t := rcv + interval '1 day';
    INSERT INTO public.letters(org_id, complaint_id, kind, language, subject, body, sent_at)
    VALUES (o, c.id, 'acknowledgement', 'en', 'Your complaint ' || c.reference,
      'Dear ' || rec.name || E',\n\nThank you for contacting us. We received your complaint on ' || to_char(rcv, 'DD Mon YYYY') || ' and our reference is ' || c.reference
      || E'.\n\nWe will send you our final response by ' || to_char(c.final_due, 'DD Mon YYYY') || E'.\n\nYours sincerely,\nNorthwind Payments EMI', t);
    UPDATE public.complaints SET status = 'acknowledged' WHERE id = c.id;
    PERFORM public.demo_seed_stamp(c.id, t);
    CONTINUE WHEN rec.target = 'A';

    t := rcv + interval '2 days';
    UPDATE public.complaints SET status = 'under_investigation' WHERE id = c.id;
    PERFORM public.demo_seed_stamp(c.id, t);
    CONTINUE WHEN rec.target = 'I';

    IF rec.target = 'W' THEN
      t := rcv + interval '5 days';
      SELECT id INTO rc FROM public.root_causes WHERE org_id = o AND name = rec.root;
      UPDATE public.complaints SET outcome = 'withdrawn', withdrawal_reason = 'Customer confirmed the airline refunded the flight directly.',
        root_cause_id = rc, adr_rights_given = true, redress_none = true, goodwill_none = true, status = 'closed' WHERE id = c.id;
      UPDATE public.complaints SET closed_at = t WHERE id = c.id;
      PERFORM public.demo_seed_stamp(c.id, t);
      CONTINUE;
    END IF;

    IF rec.target IN ('H', 'CH') THEN
      t := rcv + interval '12 days';
      INSERT INTO public.letters(org_id, complaint_id, kind, language, subject, body, sent_at)
      VALUES (o, c.id, 'holding', 'en', 'Update on your complaint ' || c.reference,
        'Dear ' || rec.name || E',\n\nWe are still investigating your complaint ' || c.reference || '. We are waiting for information from a third party and need more time. We will send you our final response by '
        || to_char(c.extended_due, 'DD Mon YYYY') || E'.\n\n' || adr_text || E'\n\nYours sincerely,\nNorthwind Payments EMI', t);
      UPDATE public.complaints SET status = 'holding_response_sent', holding_sent_at = t,
        holding_reason = 'Waiting for evidence from a third party (card scheme or partner bank).' WHERE id = c.id;
      PERFORM public.demo_seed_stamp(c.id, t);
      CONTINUE WHEN rec.target = 'H';
    END IF;

    -- Final response drafted by the handler, then four-eyes QA by the QA reviewer.
    fin := rcv + CASE WHEN rec.target = 'CH' THEN interval '25 days' ELSE interval '9 days' END;
    v_kind := CASE rec.outcome WHEN 'upheld' THEN 'final_upheld' WHEN 'partially_upheld' THEN 'final_partially_upheld' ELSE 'final_not_upheld' END;
    INSERT INTO public.letters(org_id, complaint_id, kind, language, subject, body, sent_at)
    VALUES (o, c.id, v_kind, 'en', 'Final response to your complaint ' || c.reference,
      'Dear ' || rec.name || E',\n\nWe have completed our investigation of your complaint received on ' || to_char(rcv, 'DD Mon YYYY') || '. '
      || CASE rec.outcome WHEN 'upheld' THEN 'We uphold your complaint and will credit ' || rec.redress || ' ' || rec.cur || ' to your account within five business days.'
        WHEN 'partially_upheld' THEN 'We partially uphold your complaint and will credit ' || rec.redress || ' ' || rec.cur || ' to your account.'
        ELSE 'We do not uphold your complaint. Our records show the transaction was processed correctly and in line with your terms and conditions.' END
      || E'\n\n' || adr_text || E'\n\nYours sincerely,\nNorthwind Payments EMI', fin)
    RETURNING id INTO lid;
    UPDATE public.complaints SET status = 'pending_qa' WHERE id = c.id;
    PERFORM public.demo_seed_stamp(c.id, fin);
    UPDATE public.qa_reviews SET created_at = fin WHERE complaint_id = c.id AND kind = 'approval' AND created_at = now();
    CONTINUE WHEN rec.target = 'Q';

    t := fin + interval '1 day';
    PERFORM public.demo_seed_act_as(qa);
    IF rec.target = 'QR' THEN
      UPDATE public.qa_reviews SET status = 'returned', comments = 'Please add the date the top-up arrived and the compensation calculation before this goes out.',
        scorecard = '{"accuracy":{"result":"fail"},"fair_outcome":{"result":"pass"},"clear_communication":{"result":"fail"},"deadlines_met":{"result":"pass"},"adr_rights":{"result":"pass"}}'::jsonb
      WHERE complaint_id = c.id AND kind = 'approval' AND status = 'pending';
      UPDATE public.qa_reviews SET decided_at = t WHERE complaint_id = c.id AND kind = 'approval';
      PERFORM public.demo_seed_stamp(c.id, t);
      CONTINUE;
    END IF;
    UPDATE public.qa_reviews SET status = 'approved', comments = 'Clear and fair. Approved.',
      scorecard = '{"accuracy":{"result":"pass"},"fair_outcome":{"result":"pass"},"clear_communication":{"result":"pass"},"deadlines_met":{"result":"pass"},"adr_rights":{"result":"pass"}}'::jsonb
    WHERE complaint_id = c.id AND kind = 'approval' AND status = 'pending';
    UPDATE public.qa_reviews SET decided_at = t WHERE complaint_id = c.id AND kind = 'approval';
    UPDATE public.letters SET sent_at = t WHERE id = lid;
    PERFORM public.demo_seed_stamp(c.id, t);

    PERFORM public.demo_seed_act_as(coalesce(handler, mgr));
    SELECT id INTO rc FROM public.root_causes WHERE org_id = o AND name = rec.root;
    UPDATE public.complaints SET outcome = rec.outcome::public.complaint_outcome, root_cause_id = rc, adr_rights_given = true,
      redress_amount = rec.redress, redress_currency = CASE WHEN rec.redress IS NULL THEN NULL ELSE rec.cur END, redress_none = rec.redress IS NULL,
      goodwill_amount = rec.goodwill, goodwill_currency = CASE WHEN rec.goodwill IS NULL THEN NULL ELSE rec.cur END, goodwill_none = rec.goodwill IS NULL
    WHERE id = c.id;
    PERFORM public.demo_seed_stamp(c.id, t);
    CONTINUE WHEN rec.target = 'F';

    IF rec.target IN ('AP', 'AC') THEN
      PERFORM public.demo_seed_act_as(mgr);
      INSERT INTO public.adr_cases(org_id, complaint_id, adr_reference, escalated_on, firm_notified_on, firm_response_due, firm_response_sent_on, decision, decision_on, notes)
      VALUES (o, c.id, CASE rec.cc WHEN 'IE' THEN 'FSPO-26-' ELSE 'ADR-26-' END || (3100 + n)::text,
        (rcv + interval '20 days')::date, (rcv + interval '21 days')::date, (rcv + interval '42 days')::date,
        CASE WHEN rec.target = 'AC' THEN (rcv + interval '35 days')::date END,
        CASE WHEN rec.target = 'AC' THEN 'upheld_firm' ELSE 'pending' END,
        CASE WHEN rec.target = 'AC' THEN (rcv + interval '50 days')::date END,
        'Customer referred the complaint after our final response.');
      PERFORM public.demo_seed_stamp(c.id, rcv + interval '20 days');
      CONTINUE WHEN rec.target = 'AP';
      t := rcv + interval '52 days';
    ELSE
      t := fin + interval '2 days';
    END IF;
    UPDATE public.complaints SET status = 'closed' WHERE id = c.id;
    UPDATE public.complaints SET closed_at = t WHERE id = c.id;
    PERFORM public.demo_seed_stamp(c.id, t);
  END LOOP;

  -- QA sampling of closed cases: one passed, one failed, one waiting.
  PERFORM public.demo_seed_act_as(mgr);
  INSERT INTO public.qa_reviews(org_id, complaint_id, kind)
  SELECT o, id, 'sample' FROM public.complaints WHERE org_id = o AND status = 'closed' AND outcome <> 'withdrawn' ORDER BY received_at LIMIT 3;
  PERFORM public.demo_seed_act_as(qa);
  UPDATE public.qa_reviews SET status = 'passed', comments = 'Well evidenced; deadline met.',
    scorecard = '{"accuracy":{"result":"pass"},"fair_outcome":{"result":"pass"},"clear_communication":{"result":"pass"},"deadlines_met":{"result":"pass"},"adr_rights":{"result":"pass"}}'::jsonb
  WHERE id = (SELECT q.id FROM public.qa_reviews q JOIN public.complaints x ON x.id = q.complaint_id WHERE q.org_id = o AND q.kind = 'sample' ORDER BY x.received_at LIMIT 1);
  UPDATE public.qa_reviews SET status = 'failed', comments = 'Outcome fair, but the letter did not explain how the fee was calculated.',
    scorecard = '{"accuracy":{"result":"pass"},"fair_outcome":{"result":"pass"},"clear_communication":{"result":"fail"},"deadlines_met":{"result":"pass"},"adr_rights":{"result":"pass"}}'::jsonb
  WHERE id = (SELECT q.id FROM public.qa_reviews q JOIN public.complaints x ON x.id = q.complaint_id WHERE q.org_id = o AND q.kind = 'sample' ORDER BY x.received_at LIMIT 1 OFFSET 1);
  UPDATE public.qa_reviews SET created_at = now() - interval '3 days', decided_at = CASE WHEN decided_at IS NOT NULL THEN now() - interval '2 days' END
  WHERE org_id = o AND kind = 'sample';

  -- Ready-made AI triage results, so visitors see the copilot without spending AI calls.
  PERFORM public.demo_seed_act_as(agt);
  INSERT INTO public.complaint_triage(org_id, created_by, created_at, channel, language, message_redacted, message_sha256, rule_signals, ai_status,
    verdict, confidence, reasons, suggested_product, suggested_category, vulnerability_signals, needs_person, needs_person_reasons)
  SELECT o, agt, now() - make_interval(hours => h), ch::public.complaint_channel, 'en', msg, encode(sha256(convert_to(msg, 'UTF8')), 'hex'), sig::jsonb, 'ok',
    verdict, conf, reasons::jsonb, prod::public.complaint_product, cat::public.complaint_category, vul::jsonb, np, npr
  FROM (VALUES
    (30, 'email', 'I was charged a €4.50 fee on a transfer to my sister''s account that your website says is free. This is unacceptable and I want a refund.',
     '{"explicit":[],"escalation":[],"dissatisfaction":["unacceptable","refund"],"vulnerability":[]}', 'complaint', 0.91,
     '[{"quote":"This is unacceptable and I want a refund.","why":"Clear dissatisfaction with a fee and a request for a remedy."},{"quote":"your website says is free","why":"Customer says the fee contradicts published pricing."}]',
     'credit_transfer', 'fees_and_charges', '[]', true, ARRAY['Identified as a complaint.']),
    (50, 'chat', 'My husband passed away last month and I can''t get into his Northwind wallet to pay for the funeral. Nobody has answered my emails for two weeks.',
     '{"explicit":[],"escalation":[],"dissatisfaction":[],"vulnerability":["passed away"]}', 'complaint', 0.84,
     '[{"quote":"Nobody has answered my emails for two weeks.","why":"Dissatisfaction with service and delay."},{"quote":"I can''t get into his Northwind wallet","why":"Access problem the customer wants resolved."}]',
     'e_money_wallet', 'customer_service', '["passed away"]', true, ARRAY['Identified as a complaint.', 'Possible customer vulnerability.']),
    (70, 'email', 'Hi, how long does a SEPA transfer to Poland usually take? I want to pay rent before Friday. Thanks!',
     '{"explicit":[],"escalation":[],"dissatisfaction":[],"vulnerability":[]}', 'not_complaint', 0.96,
     '[{"quote":"how long does a SEPA transfer to Poland usually take?","why":"An information request with no dissatisfaction."}]',
     'credit_transfer', 'other', '[]', false, ARRAY[]::text[])
  ) AS v(h, ch, msg, sig, verdict, conf, reasons, prod, cat, vul, np, npr);

  -- Only notifications that still need action stay unread.
  FOREACH v_user IN ARRAY ARRAY[mgr, agt, qa, ro] LOOP
    PERFORM public.demo_seed_act_as(v_user);
    UPDATE public.notifications nt SET read_at = now() WHERE nt.user_id = v_user AND nt.org_id = o AND nt.read_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM public.complaints x WHERE x.id = nt.complaint_id AND x.status = 'pending_qa');
  END LOOP;

  PERFORM public.demo_seed_act_as(NULL);
  UPDATE public.organisations SET qa_sample_pct = 10 WHERE id = o;
  PERFORM set_config('request.jwt.claims', coalesce(prev_claims, ''), true);
  PERFORM set_config('request.jwt.claim.sub', coalesce(prev_sub, ''), true);
  PERFORM set_config('request.jwt.claim.role', coalesce(prev_role, ''), true);
  PERFORM set_config('request.jwt.claim', coalesce(prev_claim, ''), true);
  RETURN o;
END $$;

DO $$ DECLARE r text; BEGIN
  REVOKE ALL ON FUNCTION public.demo_seed(), public.demo_seed_act_as(uuid), public.demo_seed_stamp(uuid, timestamptz) FROM PUBLIC;
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION public.demo_seed(), public.demo_seed_act_as(uuid), public.demo_seed_stamp(uuid, timestamptz) FROM %I', r);
    END IF;
  END LOOP;
END $$;

SELECT public.seed_templates_es(id) FROM public.organisations;

-- The current demo firm gets Spain now; its Spanish customers arrive with the next daily reset.
INSERT INTO public.org_countries(org_id, country_code, adr_name, adr_website, adr_contact)
SELECT s.org_id, 'ES', 'Banco de España – Departamento de Conducta de Entidades', 'https://clientebancario.bde.es', 'C/ Alcalá 48, 28014 Madrid; 900 54 54 54 or +34 91 338 88 30; online through the Banco de España Sede Electrónica (sedeelectronica.bde.es)'
FROM public.demo_state s WHERE s.id = 1 AND s.org_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.organisations o WHERE o.id = s.org_id)
ON CONFLICT (org_id, country_code) DO NOTHING;
INSERT INTO public.holidays(org_id, country_code, holiday_date, name)
SELECT s.org_id, h.cc, h.d::date, h.nm FROM public.demo_state s CROSS JOIN (VALUES
    ('ES','2026-12-06','Día de la Constitución Española'),('ES','2026-12-08','La Inmaculada Concepción'),('ES','2026-12-25','Navidad'),('ES','2027-01-01','Año Nuevo'),('ES','2027-01-06','Día de los Reyes Magos'),('ES','2027-03-26','Viernes Santo'),
    ('ES','2027-05-01','Día del Trabajador'),('ES','2027-08-15','Asunción'),('ES','2027-10-12','Fiesta Nacional de España'),('ES','2027-11-01','Todos los Santos'),('ES','2027-12-06','Día de la Constitución Española'),('ES','2027-12-08','La Inmaculada Concepción'),('ES','2027-12-25','Navidad')
) AS h(cc, d, nm)
WHERE s.id = 1 AND EXISTS (SELECT 1 FROM public.org_countries oc WHERE oc.org_id = s.org_id AND oc.country_code = 'ES')
ON CONFLICT (org_id, country_code, holiday_date) DO NOTHING;
DO $$ DECLARE o uuid; rid uuid; BEGIN
  SELECT org_id INTO o FROM public.demo_state WHERE id = 1;
  IF o IS NULL OR NOT EXISTS (SELECT 1 FROM public.organisations WHERE id = o) OR EXISTS (SELECT 1 FROM public.rule_set_assignments WHERE org_id = o AND country_code = 'ES') THEN RETURN; END IF;
  INSERT INTO public.rule_sets(org_id, name, ack_days, final_days, extended_days, extended_unit, is_default)
  VALUES (o, 'Spain – RDL 19/2018 (one month)', 1, 15, 1, 'calendar_months', false) RETURNING id INTO rid;
  INSERT INTO public.rule_set_assignments(org_id, rule_set_id, country_code, product) VALUES (o, rid, 'ES', NULL);
END $$;
