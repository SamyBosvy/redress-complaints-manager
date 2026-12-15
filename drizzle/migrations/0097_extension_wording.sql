-- The 35-business-day (Spain: one-month) limit applies only in exceptional circumstances beyond the firm's
-- control (PSD2 art. 101(2), FCA DISP 1.6.2AR, RDL 19/2018 art. 69). Reword the legal basis on existing rule
-- sets and in every function that still writes the old text (the demo seed). Idempotent.
UPDATE public.rule_sets SET legal_basis = 'PSD2 art. 101: 15 business days; up to 35 in exceptional circumstances beyond the firm''s control, with a holding response'
 WHERE legal_basis = 'PSD2 art. 101: 15 business days, 35 after a holding response';
UPDATE public.rule_sets SET legal_basis = 'RDL 19/2018 art. 69: 15 business days; up to one month in exceptional circumstances, with a holding response'
 WHERE legal_basis = 'RDL 19/2018 art. 69: 15 business days, one month after a holding response';
DO $$
DECLARE f record; def text;
BEGIN
  FOR f IN SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public' AND p.prokind = 'f'
             AND (p.prosrc LIKE '%15 business days, 35 after a holding response%' OR p.prosrc LIKE '%15 business days, one month after a holding response%')
  LOOP
    def := pg_get_functiondef(f.oid);
    def := replace(def, '15 business days, 35 after a holding response', '15 business days; up to 35 in exceptional circumstances beyond the firm''''s control, with a holding response');
    def := replace(def, '15 business days, one month after a holding response', '15 business days; up to one month in exceptional circumstances, with a holding response');
    EXECUTE def;
  END LOOP;
END $$;
