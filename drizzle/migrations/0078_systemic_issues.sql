-- Systemic-issue alerts (upgrade 23). UK FCA DISP 1.3.3R: management controls to identify and remedy
-- recurring or systemic problems (analyse causes common to types of complaint, consider whether they affect
-- other products, correct them); DISP 1.3.3BG lists the processes (identify, prioritise, decide whether and
-- how to correct, report to senior people). Safe to re-run.
--   refresh_systemic_alerts(_org): a group of complaints is flagged when, in the last N days (default 14),
--   at least M (default 3) share a category + product (by date received) or a root cause (by date closed)
--   AND that is at least twice the average for the previous four periods of the same length. Called when
--   a Team Lead or Org Admin opens the queue or Reports. One open alert per group; its figures update
--   until someone reviews it. New alerts notify Team Leads and Org Admins.
--   review_systemic_alert: Team Lead / Org Admin records the decision (remedy, monitor, not systemic) and
--   what was done (10–2000 characters). Alerts are never deleted.

ALTER TABLE public.organisations ADD COLUMN IF NOT EXISTS systemic_window_days integer NOT NULL DEFAULT 14;
ALTER TABLE public.organisations ADD COLUMN IF NOT EXISTS systemic_min_count integer NOT NULL DEFAULT 3;
DO $do$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'organisations_systemic_check' AND conrelid = 'public.organisations'::regclass) THEN
    ALTER TABLE public.organisations ADD CONSTRAINT organisations_systemic_check CHECK (systemic_window_days BETWEEN 7 AND 90 AND systemic_min_count BETWEEN 2 AND 100);
  END IF;
END $do$;

CREATE TABLE IF NOT EXISTS public.systemic_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organisations(id),
  signal text NOT NULL CHECK (signal IN ('category', 'root_cause')),
  category text, product text, root_cause text,
  window_days integer NOT NULL, complaints integer NOT NULL, baseline numeric(8,2) NOT NULL,
  window_from date NOT NULL, window_to date NOT NULL,
  first_detected timestamptz NOT NULL DEFAULT now(), last_detected timestamptz NOT NULL DEFAULT now(),
  decision text CHECK (decision IN ('remedy', 'monitor', 'not_systemic')),
  review_note text CHECK (review_note IS NULL OR length(trim(review_note)) BETWEEN 10 AND 2000),
  reviewed_by uuid, reviewed_at timestamptz,
  CHECK ((reviewed_at IS NULL) = (decision IS NULL) AND (decision IS NULL) = (review_note IS NULL)),
  CHECK ((signal = 'category' AND category IS NOT NULL AND product IS NOT NULL AND root_cause IS NULL) OR (signal = 'root_cause' AND root_cause IS NOT NULL AND category IS NULL AND product IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS systemic_alerts_one_open ON public.systemic_alerts (org_id, signal, coalesce(category, ''), coalesce(product, ''), coalesce(root_cause, '')) WHERE reviewed_at IS NULL;
CREATE INDEX IF NOT EXISTS systemic_alerts_org ON public.systemic_alerts (org_id, last_detected DESC);

DROP TRIGGER IF EXISTS audit_capture ON public.systemic_alerts;
CREATE TRIGGER audit_capture AFTER INSERT OR UPDATE OR DELETE ON public.systemic_alerts FOR EACH ROW EXECUTE FUNCTION public.audit_capture();
ALTER TABLE public.systemic_alerts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.systemic_alerts FROM PUBLIC;
DO $do$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE 'REVOKE ALL ON public.systemic_alerts FROM anon'; END IF;
END $do$;
GRANT SELECT ON public.systemic_alerts TO authenticated;
DROP POLICY IF EXISTS systemic_alerts_read ON public.systemic_alerts;
CREATE POLICY systemic_alerts_read ON public.systemic_alerts FOR SELECT TO authenticated USING (public.is_org_member(org_id));

-- Notification preference for the new kind.
ALTER TABLE public.notification_preferences DROP CONSTRAINT IF EXISTS notification_preferences_kind_check;
ALTER TABLE public.notification_preferences ADD CONSTRAINT notification_preferences_kind_check CHECK (kind IN ('mention','assigned','qa_pending','qa_returned','qa_sample','reopened','deadline_at_risk','deadline_overdue','reopen_requested','reopen_approved','reopen_rejected','systemic_issue'));

CREATE OR REPLACE FUNCTION public.refresh_systemic_alerts(_org uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE o public.organisations; today date; w integer; m integer; r record; aid uuid; title text;
BEGIN
  IF NOT public.has_org_role(_org, ARRAY['org_admin','complaints_manager']::public.app_role[]) THEN RAISE EXCEPTION 'Only Team Leads and Org Admins can run systemic-issue checks'; END IF;
  SELECT * INTO o FROM public.organisations WHERE id = _org;
  today := public.firm_date(_org, now()); w := o.systemic_window_days; m := o.systemic_min_count;
  FOR r IN
    WITH x AS (
      SELECT 'category'::text signal, category::text cat, product::text prod, NULL::text rc, public.firm_date(_org, received_at) d
        FROM public.complaints WHERE org_id = _org AND received_at >= now() - make_interval(days => 5 * w + 2)
      UNION ALL
      SELECT 'root_cause', NULL, NULL, root_cause_category, public.firm_date(_org, closed_at)
        FROM public.complaints WHERE org_id = _org AND root_cause_category IS NOT NULL AND closed_at >= now() - make_interval(days => 5 * w + 2))
    SELECT signal, cat, prod, rc,
           count(*) FILTER (WHERE d > today - w AND d <= today)::int cur,
           round(count(*) FILTER (WHERE d > today - 5 * w AND d <= today - w)::numeric / 4, 2) base
    FROM x GROUP BY 1, 2, 3, 4
    HAVING count(*) FILTER (WHERE d > today - w AND d <= today) >= m
  LOOP
    CONTINUE WHEN r.cur < 2 * r.base;
    UPDATE public.systemic_alerts SET complaints = r.cur, baseline = r.base, window_days = w, window_from = today - w + 1, window_to = today, last_detected = now()
      WHERE org_id = _org AND reviewed_at IS NULL AND signal = r.signal AND category IS NOT DISTINCT FROM r.cat AND product IS NOT DISTINCT FROM r.prod AND root_cause IS NOT DISTINCT FROM r.rc;
    CONTINUE WHEN FOUND;
    INSERT INTO public.systemic_alerts(org_id, signal, category, product, root_cause, window_days, complaints, baseline, window_from, window_to)
      VALUES (_org, r.signal, r.cat, r.prod, r.rc, w, r.cur, r.base, today - w + 1, today) RETURNING id INTO aid;
    title := 'Possible systemic issue: ' || r.cur || ' complaints ' || CASE WHEN r.signal = 'root_cause' THEN 'with root cause "' || r.rc || '"' ELSE 'about ' || replace(r.cat, '_', ' ') || ' (' || replace(r.prod, '_', ' ') || ')' END || ' in ' || w || ' days';
    INSERT INTO public.notifications(org_id, user_id, kind, title, link_path, dedupe_key)
      SELECT _org, mb.user_id, 'systemic_issue', title, '/app/reports', 'systemic:' || aid::text
      FROM public.org_members mb WHERE mb.org_id = _org AND mb.active AND mb.role IN ('org_admin', 'complaints_manager')
      ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;
  END LOOP;
  RETURN (SELECT count(*)::int FROM public.systemic_alerts WHERE org_id = _org AND reviewed_at IS NULL);
END $$;

CREATE OR REPLACE FUNCTION public.review_systemic_alert(_org uuid, _id uuid, _decision text, _note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_org_role(_org, ARRAY['org_admin','complaints_manager']::public.app_role[]) THEN RAISE EXCEPTION 'Only Team Leads and Org Admins can review systemic issues'; END IF;
  IF _decision IS NULL OR _decision NOT IN ('remedy', 'monitor', 'not_systemic') THEN RAISE EXCEPTION 'Choose a decision'; END IF;
  IF coalesce(length(trim(_note)), 0) NOT BETWEEN 10 AND 2000 THEN RAISE EXCEPTION 'Record what you decided and why (at least 10 characters)'; END IF;
  UPDATE public.systemic_alerts SET decision = _decision, review_note = trim(_note), reviewed_by = auth.uid(), reviewed_at = now()
    WHERE id = _id AND org_id = _org AND reviewed_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'This alert is not open'; END IF;
END $$;

REVOKE ALL ON FUNCTION public.refresh_systemic_alerts(uuid), public.review_systemic_alert(uuid, uuid, text, text) FROM PUBLIC;
DO $do$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE 'REVOKE ALL ON FUNCTION public.refresh_systemic_alerts(uuid), public.review_systemic_alert(uuid, uuid, text, text) FROM anon'; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.refresh_systemic_alerts(uuid), public.review_systemic_alert(uuid, uuid, text, text) TO authenticated'; END IF;
END $do$;

-- Demo: one reviewed example (evidence trail) and today's check, run as the Team Lead.
DO $do$ DECLARE d text;
  anchor text := E'\n\n  PERFORM public.demo_seed_act_as(NULL);\n  UPDATE public.organisations SET qa_sample_pct = 10 WHERE id = o;';
  added text := $p$

  -- Systemic issues (DISP 1.3.3R): a reviewed example and today's check.
  PERFORM public.demo_seed_act_as(mgr);
  INSERT INTO public.systemic_alerts(org_id, signal, root_cause, window_days, complaints, baseline, window_from, window_to, first_detected, last_detected, decision, review_note, reviewed_by, reviewed_at)
  VALUES (o, 'root_cause', 'Process not followed', 14, 3, 0.25, public.firm_date(o, now()) - 74, public.firm_date(o, now()) - 61, now() - interval '61 days', now() - interval '61 days', 'remedy',
    'Refund complaints were closed without the second check. Checklist step added and the team briefed; card refunds checked too (not affected); two customers put right.', mgr, now() - interval '58 days');
  PERFORM public.refresh_systemic_alerts(o);$p$;
BEGIN
  d := pg_get_functiondef('public.demo_seed()'::regprocedure);
  IF position('Systemic issues (DISP 1.3.3R): a reviewed example' in d) > 0 THEN RETURN; END IF;
  IF position(anchor in d) = 0 THEN RAISE EXCEPTION 'demo_seed: expected text not found'; END IF;
  EXECUTE replace(d, anchor, added || anchor);
END $do$;
