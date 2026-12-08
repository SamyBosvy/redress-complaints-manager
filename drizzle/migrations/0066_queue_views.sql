-- Saved queue views: a name plus the queue filters/sort. Personal by default; Team Leads and Org Admins
-- can share a view with the whole firm. Only simple filter keys are stored (no report drill-down ids).
-- Safe to re-run.

-- Only simple queue filters, as strings, in a small object.
CREATE OR REPLACE FUNCTION public.queue_view_search_ok(_s jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT jsonb_typeof(_s) = 'object' AND length(_s::text) <= 2000
    AND NOT EXISTS (SELECT 1 FROM jsonb_each(_s) e
      WHERE e.key NOT IN ('tab','q','status','category','product','country','agent','vulnerable','sort','dir')
         OR jsonb_typeof(e.value) <> 'string')
$$;

CREATE TABLE IF NOT EXISTS public.queue_views (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  owner uuid NOT NULL DEFAULT auth.uid(),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 60),
  search jsonb NOT NULL DEFAULT '{}'::jsonb,
  shared boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT queue_views_search_check CHECK (public.queue_view_search_ok(search))
);
CREATE UNIQUE INDEX IF NOT EXISTS queue_views_owner_name ON public.queue_views(org_id, owner, lower(trim(name)));
CREATE INDEX IF NOT EXISTS queue_views_org_shared ON public.queue_views(org_id) WHERE shared;

-- Owner and timestamps are server-set; sharing needs Team Lead or Org Admin.
CREATE OR REPLACE FUNCTION public.queue_views_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.owner := auth.uid(); NEW.created_at := now();
  ELSE
    IF NEW.id <> OLD.id OR NEW.org_id <> OLD.org_id OR NEW.owner <> OLD.owner THEN RAISE EXCEPTION 'View identity cannot change'; END IF;
    NEW.created_at := OLD.created_at;
  END IF;
  NEW.name := trim(NEW.name);
  NEW.updated_at := now();
  IF NEW.shared AND (TG_OP = 'INSERT' OR NOT OLD.shared)
     AND NOT public.has_org_role(NEW.org_id, ARRAY['org_admin','complaints_manager']::public.app_role[]) THEN
    RAISE EXCEPTION 'Only Team Leads and Org Admins can share views with the team';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS queue_views_guard ON public.queue_views;
CREATE TRIGGER queue_views_guard BEFORE INSERT OR UPDATE ON public.queue_views FOR EACH ROW EXECUTE FUNCTION public.queue_views_guard();
DROP TRIGGER IF EXISTS audit_capture ON public.queue_views;
CREATE TRIGGER audit_capture AFTER INSERT OR UPDATE OR DELETE ON public.queue_views FOR EACH ROW EXECUTE FUNCTION public.audit_capture();

ALTER TABLE public.queue_views ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.queue_views FROM PUBLIC;
DO $do$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE 'REVOKE ALL ON public.queue_views FROM anon'; END IF;
END $do$;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.queue_views TO authenticated;

DROP POLICY IF EXISTS queue_views_read ON public.queue_views;
CREATE POLICY queue_views_read ON public.queue_views FOR SELECT TO authenticated
  USING (public.is_org_member(org_id) AND (owner = auth.uid() OR shared));
DROP POLICY IF EXISTS queue_views_insert ON public.queue_views;
CREATE POLICY queue_views_insert ON public.queue_views FOR INSERT TO authenticated
  WITH CHECK (public.is_org_member(org_id));
-- Owners edit their own views; Team Leads and Org Admins can also edit or remove shared views.
DROP POLICY IF EXISTS queue_views_update ON public.queue_views;
CREATE POLICY queue_views_update ON public.queue_views FOR UPDATE TO authenticated
  USING (public.is_org_member(org_id) AND (owner = auth.uid() OR (shared AND public.has_org_role(org_id, ARRAY['org_admin','complaints_manager']::public.app_role[]))))
  WITH CHECK (public.is_org_member(org_id));
DROP POLICY IF EXISTS queue_views_delete ON public.queue_views;
CREATE POLICY queue_views_delete ON public.queue_views FOR DELETE TO authenticated
  USING (public.is_org_member(org_id) AND (owner = auth.uid() OR (shared AND public.has_org_role(org_id, ARRAY['org_admin','complaints_manager']::public.app_role[]))));

-- Demo: two shared views from the Team Lead, so visitors see the feature straight away.
DO $do$ DECLARE d text;
  anchor text := $a$  -- Regulated vs unregulated examples.$a$;
  added text := $a$  -- Shared queue views from the Team Lead.
  PERFORM public.demo_seed_act_as(mgr);
  INSERT INTO public.queue_views(org_id, name, search, shared) VALUES
    (o, 'Overdue – oldest first', '{"tab":"overdue","sort":"time_left","dir":"asc"}', true),
    (o, 'Vulnerable customers', '{"tab":"all","vulnerable":"true","sort":"time_left","dir":"asc"}', true);

  -- Regulated vs unregulated examples.$a$;
BEGIN
  d := pg_get_functiondef('public.demo_seed()'::regprocedure);
  IF position('Shared queue views from the Team Lead' in d) = 0 THEN
    IF position(anchor in d) = 0 THEN RAISE EXCEPTION 'demo_seed: expected text not found'; END IF;
    EXECUTE replace(d, anchor, added);
  END IF;
END $do$;

-- Live demo firm: add the same two views now (once).
DO $do$ DECLARE o uuid; mgr uuid;
BEGIN
  SELECT org_id INTO o FROM public.demo_state LIMIT 1;
  IF o IS NULL THEN RETURN; END IF;
  SELECT user_id INTO mgr FROM public.org_members WHERE org_id = o AND role = 'complaints_manager' AND active LIMIT 1;
  IF mgr IS NULL OR EXISTS (SELECT 1 FROM public.queue_views WHERE org_id = o) THEN RETURN; END IF;
  PERFORM public.demo_seed_act_as(mgr);
  INSERT INTO public.queue_views(org_id, name, search, shared) VALUES
    (o, 'Overdue – oldest first', '{"tab":"overdue","sort":"time_left","dir":"asc"}', true),
    (o, 'Vulnerable customers', '{"tab":"all","vulnerable":"true","sort":"time_left","dir":"asc"}', true);
  PERFORM public.demo_seed_act_as(NULL);
END $do$;
