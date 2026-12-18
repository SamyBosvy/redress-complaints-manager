-- Click-through fixes (18 Dec 2026). Idempotent.
-- 1) Audit: AI triage rows are written by the server; record the person who ran the assessment, not "System".
DO $$
DECLARE def text;
BEGIN
  def := pg_get_functiondef('public.audit_capture()'::regprocedure);
  IF position('complaint_triage' in def) = 0 THEN
    def := replace(def, 'VALUES(org,auth.uid(),TG_TABLE_NAME,rid,lower(TG_OP)',
      'VALUES(org,coalesce(auth.uid(),CASE WHEN TG_TABLE_NAME=''complaint_triage'' THEN nullif(coalesce(n->>''created_by'',o->>''created_by''),'''')::uuid END),TG_TABLE_NAME,rid,lower(TG_OP)');
    EXECUTE def;
  END IF;
END $$;
-- 2) Demo: Claire Fontaine wrote in French, so the translation card has something to translate.
--    Appended after the seed stops acting as a demo user (the details guard only applies to people) (0076's own text is left alone so 0076 stays re-runnable).
DO $$
DECLARE def text;
  anchor constant text := E'\n\n  PERFORM public.demo_seed_act_as(NULL);\n  UPDATE public.organisations SET qa_sample_pct = 10 WHERE id = o;';
BEGIN
  def := pg_get_functiondef('public.demo_seed()'::regprocedure);
  IF position('Le remboursement des 25 EUR' in def) = 0 THEN
    IF position(anchor in def) = 0 THEN RAISE EXCEPTION 'demo_seed anchor not found'; END IF;
    def := replace(def, anchor, anchor || E'\n  UPDATE public.complaints SET summary = ''Vous m’avez facturé 25 EUR pour une attestation de compte alors que votre conseiller m’avait dit qu’elle était gratuite. En plus, votre courrier a mis cinq jours à arriver.'', desired_outcome = ''Le remboursement des 25 EUR.'' WHERE org_id = o AND customer_ref = ''CUS-49995'' AND country_code = ''FR'';');
    EXECUTE def;
  END IF;
END $$;
UPDATE public.complaints SET
  summary = 'Vous m’avez facturé 25 EUR pour une attestation de compte alors que votre conseiller m’avait dit qu’elle était gratuite. En plus, votre courrier a mis cinq jours à arriver.',
  desired_outcome = 'Le remboursement des 25 EUR.'
WHERE complainant_name = 'Claire Fontaine'
  AND summary = 'Charged 25 EUR for an account certificate (attestation) she was told would be free. Letter posted five days before it arrived.'
  AND org_id IN (SELECT org_id FROM public.demo_state);
