-- Demo seed: "received N days ago" was now() minus N days minus 3 hours, so in the first three
-- hours after midnight (Dublin) every case landed a calendar day earlier, and the 1-day-old case
-- showed as an overdue acknowledgement (3 instead of 2). Received times now never fall before
-- local midnight, so each case keeps its intended calendar day. Safe to re-run.
DO $do$ DECLARE d text;
  old_line text := $a$    rcv := date_trunc('hour', now()) - make_interval(days => rec.days) - interval '3 hours';$a$;
  new_line text := $a$    rcv := GREATEST(date_trunc('hour', now()) - interval '3 hours', (public.firm_date(o, now())::timestamp + interval '1 minute') AT TIME ZONE 'Europe/Dublin') - make_interval(days => rec.days);$a$;
BEGIN
  d := pg_get_functiondef('public.demo_seed()'::regprocedure);
  IF position(new_line in d) > 0 THEN RETURN; END IF;
  IF position(old_line in d) = 0 THEN RAISE EXCEPTION 'demo_seed: expected text not found'; END IF;
  EXECUTE replace(d, old_line, new_line);
END $do$;
