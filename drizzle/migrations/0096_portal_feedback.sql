-- Upgrade 36: after the final response, the customer can say how satisfied they are (1–5) with an optional
-- comment, from their status page. One answer per complaint, given only once the complaint has been answered.
-- Feeds Reports next to the uphold rate as Consumer Duty outcome evidence. Safe to re-run.
CREATE TABLE IF NOT EXISTS public.portal_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organisations(id),
  complaint_id uuid NOT NULL UNIQUE REFERENCES public.complaints(id),
  link_id uuid NOT NULL REFERENCES public.portal_links(id),
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text CHECK (comment IS NULL OR length(comment) BETWEEN 1 AND 1000),
  created_at timestamptz NOT NULL DEFAULT now()
);
DROP TRIGGER IF EXISTS audit_capture ON public.portal_feedback;
CREATE TRIGGER audit_capture AFTER INSERT OR UPDATE OR DELETE ON public.portal_feedback FOR EACH ROW EXECUTE FUNCTION public.audit_capture();
ALTER TABLE public.portal_feedback ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.portal_feedback FROM PUBLIC;
DO $do$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN REVOKE ALL ON public.portal_feedback FROM anon; END IF; END $do$;
GRANT SELECT ON public.portal_feedback TO authenticated;
DROP POLICY IF EXISTS portal_feedback_read ON public.portal_feedback;
CREATE POLICY portal_feedback_read ON public.portal_feedback FOR SELECT TO authenticated USING (public.is_org_member(org_id));
DROP POLICY IF EXISTS case_restriction ON public.portal_feedback;
CREATE POLICY case_restriction ON public.portal_feedback AS RESTRICTIVE FOR ALL TO authenticated USING (public.can_view_case(org_id, complaint_id));

CREATE OR REPLACE FUNCTION public.portal_send_feedback(_token text, _rating integer, _comment text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE l public.portal_links; c public.complaints; cm text := nullif(btrim(coalesce(_comment, '')), '');
BEGIN
  l := public.portal_link_for(_token);
  IF l.id IS NULL THEN RAISE EXCEPTION 'This link is not valid'; END IF;
  SELECT * INTO c FROM public.complaints WHERE id = l.complaint_id;
  IF c.status::text NOT IN ('final_response_sent', 'closed', 'escalated_to_adr') THEN RAISE EXCEPTION 'You can tell us how we did once we have answered your complaint.'; END IF;
  IF _rating IS NULL OR _rating NOT BETWEEN 1 AND 5 THEN RAISE EXCEPTION 'Choose a score from 1 to 5'; END IF;
  IF length(cm) > 1000 THEN RAISE EXCEPTION 'Keep it under 1,000 characters'; END IF;
  IF EXISTS (SELECT 1 FROM public.portal_feedback WHERE complaint_id = c.id) THEN RAISE EXCEPTION 'Thank you, we already have your answer.'; END IF;
  INSERT INTO public.portal_feedback(org_id, complaint_id, link_id, rating, comment) VALUES (c.org_id, c.id, l.id, _rating, cm);
  INSERT INTO public.complaint_events(org_id, complaint_id, actor, kind, detail) VALUES (c.org_id, c.id, NULL, 'customer_feedback', jsonb_build_object('rating', _rating));
END $$;
REVOKE ALL ON FUNCTION public.portal_send_feedback(text, integer, text) FROM PUBLIC;
DO $do$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.portal_send_feedback(text, integer, text) TO anon'; END IF; END $do$;

-- portal_view also says whether feedback was already given, so the page shows the question only once.
DO $do$ DECLARE d text;
  old_txt text := $o$'reference', c.reference, 'language', c.language,$o$;
  new_txt text := $n$'reference', c.reference, 'language', c.language, 'feedback_given', EXISTS (SELECT 1 FROM public.portal_feedback pf WHERE pf.complaint_id = c.id),$n$;
BEGIN
  d := pg_get_functiondef('public.portal_view(text)'::regprocedure);
  IF position('feedback_given' in d) > 0 THEN RETURN; END IF;
  IF position(old_txt in d) = 0 THEN RAISE EXCEPTION 'portal_view: expected text not found'; END IF;
  EXECUTE replace(d, old_txt, new_txt);
END $do$;

-- Anonymising a complaint erases the comment.
CREATE OR REPLACE FUNCTION public.portal_feedback_erase()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.portal_feedback SET comment = NULL WHERE complaint_id = NEW.id AND comment IS NOT NULL;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.portal_feedback_erase() FROM PUBLIC;
DROP TRIGGER IF EXISTS complaints_feedback_erase ON public.complaints;
CREATE TRIGGER complaints_feedback_erase AFTER UPDATE OF anonymised_at ON public.complaints
  FOR EACH ROW WHEN (NEW.anonymised_at IS NOT NULL AND OLD.anonymised_at IS NULL) EXECUTE FUNCTION public.portal_feedback_erase();

-- Demo: two answers on closed UK complaints (links created for them; their tokens are never shown).
CREATE OR REPLACE FUNCTION public.demo_seed_feedback(_org uuid)
RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
DECLARE r record; lid uuid;
BEGIN
  FOR r IN SELECT x.id, x.complainant_name, x.closed_at FROM public.complaints x WHERE x.org_id = _org AND x.status = 'closed' AND x.complainant_name IN ('James Whitfield', 'Harry Collins')
    AND NOT EXISTS (SELECT 1 FROM public.portal_feedback f WHERE f.complaint_id = x.id) LOOP
    INSERT INTO public.portal_links(org_id, complaint_id, token_hash, created_at) VALUES (_org, r.id, encode(sha256(gen_random_uuid()::text::bytea), 'hex'), coalesce(r.closed_at, now()) - interval '2 days') RETURNING id INTO lid;
    INSERT INTO public.portal_feedback(org_id, complaint_id, link_id, rating, comment, created_at)
    VALUES (_org, r.id, lid, CASE WHEN r.complainant_name = 'James Whitfield' THEN 4 ELSE 2 END,
      CASE WHEN r.complainant_name = 'James Whitfield' THEN 'Clear letter and the refund arrived quickly.' ELSE 'It took too long to get an answer and I had to chase twice.' END,
      LEAST(now(), coalesce(r.closed_at, now()) + interval '1 day'));
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.demo_seed_feedback(uuid) FROM PUBLIC;
DO $do$ DECLARE d text;
  anchor text := E'\n\n  PERFORM public.demo_seed_act_as(NULL);\n  UPDATE public.organisations SET qa_sample_pct = 10 WHERE id = o;';
  added text := $p$
  -- Satisfaction answers (0096).
  PERFORM public.demo_seed_feedback(o);$p$;
BEGIN
  d := pg_get_functiondef('public.demo_seed()'::regprocedure);
  IF position('Satisfaction answers (0096)' in d) > 0 THEN RETURN; END IF;
  IF position(anchor in d) = 0 THEN RAISE EXCEPTION 'demo_seed: expected text not found'; END IF;
  EXECUTE replace(d, anchor, added || anchor);
END $do$;
DO $do$ DECLARE o uuid; BEGIN SELECT org_id INTO o FROM public.demo_state; IF o IS NOT NULL THEN PERFORM public.demo_seed_feedback(o); END IF; END $do$;
