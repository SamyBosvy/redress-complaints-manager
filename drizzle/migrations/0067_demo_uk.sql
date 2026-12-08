-- UK (FCA) demo data for the consolidated complaints return (COM001, PS25/19): the demo firm also serves
-- the United Kingdom, with the Financial Ombudsman Service, England & Wales bank holidays (Dec 2026 – Dec 2027,
-- same list as publicHolidays('GB')) and five UK customers in place of five Irish ones. Safe to re-run.
DO $do$ DECLARE d text; n int := 0;
  pairs text[][] := ARRAY[
    ARRAY[$a$('Seán Murphy','sean.murphy@example.com','IE','email','credit_transfer','payment_delay_or_failure','SEPA instant transfer took two days.','Explanation and compensation.',10,'agent','standard','I',NULL,NULL,NULL,NULL,NULL,NULL),$a$, $a$('Oliver Bennett','oliver.bennett@example.com','GB','email','credit_transfer','payment_delay_or_failure','Faster Payments transfer took two days.','Explanation and compensation.',10,'agent','standard','I',NULL,NULL,NULL,NULL,NULL,NULL),$a$],
    ARRAY[$a$('Aoife Ryan','aoife.ryan@example.com','IE','phone','card','fees_and_charges','ATM fee charged twice for one withdrawal abroad.','Refund of the second fee.',17,'agent','standard','I',NULL,NULL,NULL,NULL,NULL,NULL),$a$, $a$('Charlotte Evans','charlotte.evans@example.com','GB','phone','card','fees_and_charges','ATM fee charged twice for one withdrawal abroad.','Refund of the second fee.',17,'agent','standard','I',NULL,NULL,NULL,NULL,NULL,NULL),$a$],
    ARRAY[$a$('Declan Hughes','declan.hughes@example.com','IE','email','direct_debit','refund_or_chargeback','Direct debit refund claim refused.','Refund under the SEPA guarantee.',20,'agent','standard','C','upheld',25,'EUR',NULL,'Process not followed',NULL),$a$, $a$('Harry Collins','harry.collins@example.com','GB','email','direct_debit','refund_or_chargeback','Direct debit refund claim refused.','Refund under the Direct Debit Guarantee.',20,'agent','standard','C','upheld',25,'GBP',NULL,'Process not followed',NULL),$a$],
    ARRAY[$a$('Conor Gallagher','conor.gallagher@example.com','IE','email','card','unauthorised_transaction','Says a subscription renewal was not authorised.','Refund.',40,'agent','standard','C','not_upheld',NULL,NULL,NULL,'Customer error – no firm fault',NULL),$a$, $a$('James Whitfield','james.whitfield@example.com','GB','email','card','unauthorised_transaction','Says a subscription renewal was not authorised.','Refund.',40,'agent','standard','C','not_upheld',NULL,NULL,NULL,'Customer error – no firm fault',NULL),$a$],
    ARRAY[$a$('Fionnuala Brennan','f.brennan@example.com','IE','email','credit_transfer','fraud_or_scam','Paid a fake invoice; says the payee warning came too late.','Refund of €3,800.',40,'agent','high','AP','not_upheld',NULL,NULL,NULL,'Customer error – no firm fault',NULL),$a$, $a$('Emily Carter','emily.carter@example.com','GB','email','credit_transfer','fraud_or_scam','Paid a fake invoice; says the payee warning came too late.','Refund of £3,800.',40,'agent','high','AP','not_upheld',NULL,NULL,NULL,'Customer error – no firm fault',NULL),$a$]];
  es_anchor text := $a$sedeelectronica.bde.es)');$a$;
  gb_country text := $a$sedeelectronica.bde.es)'),
    (o, 'GB', 'Financial Ombudsman Service', 'https://www.financial-ombudsman.org.uk', 'Exchange Tower, London E14 9SR; 0800 023 4567; complaint.info@financial-ombudsman.org.uk');$a$;
  h_anchor text := $a$
  ) AS h(cc, d, nm);$a$;
  gb_holidays text := $a$,
    ('GB','2026-12-25','Christmas Day'),('GB','2026-12-26','Boxing Day'),('GB','2026-12-28','Boxing Day (substitute day)'),('GB','2027-01-01','New Year''s Day'),('GB','2027-03-26','Good Friday'),('GB','2027-03-29','Easter Monday'),('GB','2027-05-03','Early May bank holiday'),('GB','2027-05-31','Spring bank holiday'),('GB','2027-08-30','Summer bank holiday'),('GB','2027-12-25','Christmas Day'),('GB','2027-12-26','Boxing Day'),('GB','2027-12-27','Christmas Day (substitute day)'),('GB','2027-12-28','Boxing Day (substitute day)')
  ) AS h(cc, d, nm);$a$;
BEGIN
  d := pg_get_functiondef('public.demo_seed()'::regprocedure);
  IF position('Financial Ombudsman Service' in d) > 0 THEN RETURN; END IF;
  IF position(es_anchor in d) = 0 OR position(h_anchor in d) = 0 THEN RAISE EXCEPTION 'demo_seed: expected text not found'; END IF;
  d := replace(d, es_anchor, gb_country);
  d := replace(d, h_anchor, gb_holidays);
  FOR i IN 1..array_length(pairs, 1) LOOP
    IF position(pairs[i][1] in d) = 0 THEN RAISE EXCEPTION 'demo_seed: row % not found', i; END IF;
    d := replace(d, pairs[i][1], pairs[i][2]);
  END LOOP;
  EXECUTE d;
END $do$;
