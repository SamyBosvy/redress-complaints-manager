-- Fixes from the 9 Dec 2026 app-wide scan. Safe to re-run.
--   1. A final response approved by QA was logged as "Letter sent: final" with no language: the timeline event
--      now carries the letter's own type and language.
--   2. refresh_systemic_alerts rewrote every open alert on each queue view (an audit row per page view): it now
--      only updates an alert when its figures or window actually change.
--   3. Workload left out Team Leads and Org Admins who handle complaints themselves: anyone with open cases now
--      has a row (agents always do).
--   4. Demo seed: holidays for Aug–Nov 2026 (deadlines of the oldest demo cases skipped 11 Nov, 26 Oct, 12 Oct),
--      ombudsman file dates on business days, Carmen Ruiz is a micro-enterprise (her shop), Emily Carter's ADR
--      record carries the FOS reference, and QA notifications for reviews already decided are not left behind.

CREATE OR REPLACE FUNCTION public.qa_reviews_after_decide()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE c public.complaints%ROWTYPE; lk text; ll text;
BEGIN
  IF NEW.kind='approval' AND OLD.status='pending' AND NEW.status='approved' THEN
    UPDATE public.letters SET status='sent',sent_at=now(),approved_by=NEW.reviewer WHERE id=NEW.letter_id RETURNING kind::text, language INTO lk, ll;
    UPDATE public.complaints SET status='final_response_sent' WHERE id=NEW.complaint_id AND status='pending_qa';
    INSERT INTO public.complaint_events(org_id,complaint_id,actor,kind,detail)
    VALUES(NEW.org_id,NEW.complaint_id,NEW.reviewer,'letter_sent',jsonb_build_object('letter_id',NEW.letter_id,'template',coalesce(lk,'final'),'language',coalesce(ll,''),'qa','approved'));
  ELSIF NEW.kind='approval' AND OLD.status='pending' AND NEW.status='returned' THEN
    INSERT INTO public.complaint_events(org_id,complaint_id,actor,kind,detail)
    VALUES(NEW.org_id,NEW.complaint_id,NEW.reviewer,'qa_returned',jsonb_build_object('letter_id',NEW.letter_id) || CASE WHEN nullif(trim(NEW.comments),'') IS NOT NULL THEN jsonb_build_object('comment',left(NEW.comments,1000)) ELSE '{}'::jsonb END);
    UPDATE public.complaints SET status='under_investigation' WHERE id=NEW.complaint_id AND status='pending_qa' RETURNING * INTO c;
    IF c.assigned_to IS NOT NULL THEN
      INSERT INTO public.notifications(org_id,user_id,kind,title,complaint_id) VALUES(NEW.org_id,c.assigned_to,'qa_returned','Final response returned by QA: ' || c.reference,NEW.complaint_id);
    END IF;
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.refresh_systemic_alerts(_org uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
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
    SELECT id INTO aid FROM public.systemic_alerts
      WHERE org_id = _org AND reviewed_at IS NULL AND signal = r.signal AND category IS NOT DISTINCT FROM r.cat AND product IS NOT DISTINCT FROM r.prod AND root_cause IS NOT DISTINCT FROM r.rc
      LIMIT 1;
    IF aid IS NOT NULL THEN
      -- Only a real change is written (and audited); a page view with nothing new writes nothing.
      UPDATE public.systemic_alerts SET complaints = r.cur, baseline = r.base, window_days = w, window_from = today - w + 1, window_to = today, last_detected = now()
        WHERE id = aid AND (complaints, baseline, window_days, window_from, window_to) IS DISTINCT FROM (r.cur, r.base, w, today - w + 1, today);
      CONTINUE;
    END IF;
    INSERT INTO public.systemic_alerts(org_id, signal, category, product, root_cause, window_days, complaints, baseline, window_from, window_to)
      VALUES (_org, r.signal, r.cat, r.prod, r.rc, w, r.cur, r.base, today - w + 1, today) RETURNING id INTO aid;
    title := 'Possible systemic issue: ' || r.cur || ' complaints ' || CASE WHEN r.signal = 'root_cause' THEN 'with root cause "' || r.rc || '"' ELSE 'about ' || replace(r.cat, '_', ' ') || ' (' || replace(r.prod, '_', ' ') || ')' END || ' in ' || w || ' days';
    INSERT INTO public.notifications(org_id, user_id, kind, title, link_path, dedupe_key)
      SELECT _org, mb.user_id, 'systemic_issue', title, '/app/reports', 'systemic:' || aid::text
      FROM public.org_members mb WHERE mb.org_id = _org AND mb.active AND mb.role IN ('org_admin', 'complaints_manager')
      ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;
  END LOOP;
  RETURN (SELECT count(*)::int FROM public.systemic_alerts WHERE org_id = _org AND reviewed_at IS NULL);
END $function$;

CREATE OR REPLACE FUNCTION public.workload_summary(_org uuid)
RETURNS TABLE(user_id uuid, agent_name text, open_cases bigint, overdue bigint, due_soon bigint, ack_overdue bigint, vulnerable_open bigint, high_priority_open bigint, received_30 bigint, max_open_cases integer, accepting_new boolean, away_from date, away_until date, languages text[])
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$ BEGIN
 IF NOT public.has_org_role(_org,ARRAY['org_admin','complaints_manager','qa_reviewer','read_only']::public.app_role[]) THEN RAISE EXCEPTION 'Workload access denied'; END IF;
 RETURN QUERY WITH agents AS(
   SELECT m.user_id,coalesce(nullif(p.full_name,''),p.email,'Former user') name FROM public.org_members m LEFT JOIN public.profiles p ON p.id=m.user_id
   WHERE m.org_id=_org AND m.active AND (m.role='agent' OR EXISTS(SELECT 1 FROM public.complaints x WHERE x.org_id=_org AND x.assigned_to=m.user_id AND x.status<>'closed'))
   UNION ALL SELECT NULL::uuid,'Unassigned'::text),
 cases AS(SELECT c.*,(CASE WHEN c.holding_sent_at IS NOT NULL THEN c.extended_due ELSE c.final_due END) AS due_in_force,(c.status IN ('received','acknowledged','under_investigation','holding_response_sent','pending_qa','reopened')) AS clock_running FROM public.complaints c WHERE c.org_id=_org),
 counts AS(SELECT c.assigned_to,count(*) FILTER(WHERE c.status<>'closed') op,count(*) FILTER(WHERE c.clock_running AND c.due_in_force<public.firm_date(_org,now())) od,count(*) FILTER(WHERE c.clock_running AND c.due_in_force>=public.firm_date(_org,now()) AND c.due_in_force<=public.add_business_days(_org,c.country_code,public.firm_date(_org,now()),3)) ds,count(*) FILTER(WHERE c.status='received' AND c.ack_due<public.firm_date(_org,now())) ack,count(*) FILTER(WHERE c.status<>'closed' AND c.vulnerable) vuln,count(*) FILTER(WHERE c.status<>'closed' AND c.priority='high') hi,count(*) FILTER(WHERE public.firm_date(_org,c.received_at)>=public.firm_date(_org,now())-29 AND public.firm_date(_org,c.received_at)<=public.firm_date(_org,now())) recent FROM cases c GROUP BY c.assigned_to)
 SELECT a.user_id,a.name,coalesce(c.op,0),coalesce(c.od,0),coalesce(c.ds,0),coalesce(c.ack,0),coalesce(c.vuln,0),coalesce(c.hi,0),coalesce(c.recent,0),cap.max_open_cases,coalesce(cap.accepting_new,true),cap.away_from,cap.away_until,coalesce(cap.languages,'{}'::text[]) FROM agents a LEFT JOIN counts c ON c.assigned_to IS NOT DISTINCT FROM a.user_id LEFT JOIN public.agent_capacity cap ON cap.org_id=_org AND cap.user_id=a.user_id ORDER BY a.user_id NULLS LAST;
END $function$;

DO $do$ DECLARE d text;
  anchor text := E'\n\n  PERFORM public.demo_seed_act_as(NULL);\n  UPDATE public.organisations SET qa_sample_pct = 10 WHERE id = o;';
  hol_anchor text := E'  INSERT INTO public.holidays(org_id, country_code, holiday_date, name)\n  SELECT o, cc, d::date, nm FROM (VALUES\n    (''IE'',''2026-12-25''';
  hol text := $h$  -- Scan fix: holidays the oldest demo complaints run across (Aug–Nov 2026).
  INSERT INTO public.holidays(org_id, country_code, holiday_date, name)
  SELECT o, cc, d::date, nm FROM (VALUES
    ('IE','2026-08-03','August bank holiday'),('IE','2026-10-26','October bank holiday'),
    ('GB','2026-08-31','Summer bank holiday'),
    ('FR','2026-08-15','Assomption'),('FR','2026-11-01','Toussaint'),('FR','2026-11-11','Armistice 1918'),
    ('PL','2026-08-15','Wniebowzięcie Najświętszej Maryi Panny'),('PL','2026-11-01','Wszystkich Świętych'),('PL','2026-11-11','Narodowe Święto Niepodległości'),
    ('ES','2026-08-15','Asunción de la Virgen'),('ES','2026-10-12','Fiesta Nacional de España'),('ES','2026-11-01','Todos los Santos')
  ) v(cc, d, nm) ON CONFLICT (org_id, country_code, holiday_date) DO NOTHING;
$h$;
  added text := $p$

  -- Scan fixes (0087): realistic demo details.
  PERFORM public.demo_seed_act_as(NULL);
  UPDATE public.complaints SET complainant_type = 'micro_enterprise' WHERE org_id = o AND complainant_name = 'Carmen Ruiz';
  UPDATE public.adr_cases a SET adr_reference = oc.reference FROM public.ombudsman_cases oc
    WHERE oc.org_id = o AND oc.adr_case_id = a.id AND a.adr_reference IS DISTINCT FROM oc.reference;
  DELETE FROM public.notifications n WHERE n.org_id = o AND n.kind IN ('qa_pending', 'qa_sample')
    AND NOT EXISTS (SELECT 1 FROM public.qa_reviews q WHERE q.complaint_id = n.complaint_id AND q.status::text = 'pending');$p$;
BEGIN
  d := pg_get_functiondef('public.demo_seed()'::regprocedure);
  IF position('Scan fixes (0087)' in d) > 0 THEN RETURN; END IF;
  IF position(anchor in d) = 0 OR position(hol_anchor in d) = 0 THEN RAISE EXCEPTION 'demo_seed: expected text not found'; END IF;
  d := replace(d, hol_anchor, hol || hol_anchor);
  d := replace(d, 'public.firm_date(o, now()) + 17', 'public.add_business_days(o, ''IE'', public.firm_date(o, now()), 12)');
  d := replace(d, '''ready'', ''referred'', public.firm_date(o, now()) + 14', '''ready'', ''referred'', public.add_business_days(o, ''ES'', public.firm_date(o, now()), 10)');
  d := replace(d, anchor, added || anchor);
  EXECUTE d;
END $do$;
