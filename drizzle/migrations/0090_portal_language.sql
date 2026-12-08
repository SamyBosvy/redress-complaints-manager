-- Customer portal in the customer's language. Safe to re-run.
--   portal_view also returns the complaint's correspondence language, so /status/<token> opens in it
--   (the page has its own switcher for the 14 public-form languages). Nothing else returned changes.

DO $do$ DECLARE d text;
  old_txt text := $o$'reference', c.reference, 'firm', o.legal_name,$o$;
  new_txt text := $n$'reference', c.reference, 'language', c.language, 'firm', o.legal_name,$n$;
BEGIN
  d := pg_get_functiondef('public.portal_view(text)'::regprocedure);
  IF position($l$'language', c.language$l$ in d) > 0 THEN RETURN; END IF;
  IF position(old_txt in d) = 0 THEN RAISE EXCEPTION 'portal_view: expected text not found'; END IF;
  EXECUTE replace(d, old_txt, new_txt);
END $do$;
