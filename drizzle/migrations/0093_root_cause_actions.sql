-- Root cause → action plan → did it work (UK FCA DISP 1.3; FCA review of complaints and root cause analysis,
-- Dec 2024: firms treated the analysis as the end point rather than using it to drive change).
-- One row per corrective action against a managed root cause: an owner, a due date, what will change;
-- "done" needs evidence of the change; after the check date a Team Lead records whether complaints with that
-- cause actually went down. Nothing is deleted; once the effectiveness review is recorded the action is locked.
CREATE TABLE IF NOT EXISTS public.root_cause_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organisations(id),
  root_cause_id uuid NOT NULL,
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 5 AND 200),
  action text NOT NULL CHECK (length(btrim(action)) BETWEEN 10 AND 2000),
  owner uuid,
  due_on date NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'cancelled')),
  evidence text CHECK (evidence IS NULL OR length(btrim(evidence)) BETWEEN 10 AND 2000),
  done_on date,
  check_on date,
  effective text CHECK (effective IS NULL OR effective IN ('yes', 'partly', 'no')),
  effectiveness_note text CHECK (effectiveness_note IS NULL OR length(btrim(effectiveness_note)) BETWEEN 10 AND 2000),
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT root_cause_actions_cause_fk FOREIGN KEY (org_id, root_cause_id) REFERENCES public.root_causes(org_id, id)
);
CREATE INDEX IF NOT EXISTS root_cause_actions_org ON public.root_cause_actions (org_id, root_cause_id);

CREATE OR REPLACE FUNCTION public.root_cause_action_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.owner IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.org_members m WHERE m.org_id = NEW.org_id AND m.user_id = NEW.owner AND m.active) THEN
    RAISE EXCEPTION 'The owner must be an active member of the firm';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.reviewed_at IS NOT NULL THEN RAISE EXCEPTION 'This action has been reviewed and is locked'; END IF;
    IF OLD.status IN ('done', 'cancelled') AND NEW.status = 'open' THEN RAISE EXCEPTION 'A finished action cannot be reopened; add a new one'; END IF;
    IF NEW.org_id IS DISTINCT FROM OLD.org_id OR NEW.root_cause_id IS DISTINCT FROM OLD.root_cause_id OR NEW.created_by IS DISTINCT FROM OLD.created_by OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'These action details cannot change';
    END IF;
    IF OLD.status <> 'open' AND (NEW.title, NEW.action, NEW.due_on, NEW.evidence, NEW.done_on) IS DISTINCT FROM (OLD.title, OLD.action, OLD.due_on, OLD.evidence, OLD.done_on) THEN
      RAISE EXCEPTION 'A finished action cannot be edited';
    END IF;
  ELSE
    NEW.created_by := auth.uid(); NEW.created_at := now(); NEW.reviewed_at := NULL; NEW.reviewed_by := NULL;
  END IF;
  IF NEW.status = 'done' THEN
    IF NEW.evidence IS NULL THEN RAISE EXCEPTION 'Record the evidence that the change was made'; END IF;
    NEW.done_on := coalesce(NEW.done_on, public.firm_date(NEW.org_id, now()));
    IF NEW.done_on > public.firm_date(NEW.org_id, now()) THEN RAISE EXCEPTION 'The completion date cannot be in the future'; END IF;
    NEW.check_on := coalesce(NEW.check_on, NEW.done_on + 90);
    IF NEW.check_on <= NEW.done_on THEN RAISE EXCEPTION 'The effectiveness check must come after completion'; END IF;
  ELSIF NEW.status = 'open' THEN
    NEW.done_on := NULL; NEW.check_on := NULL;
  END IF;
  IF NEW.effective IS NOT NULL OR NEW.effectiveness_note IS NOT NULL THEN
    IF NEW.status <> 'done' THEN RAISE EXCEPTION 'Only a completed action can be reviewed'; END IF;
    IF NEW.effective IS NULL OR NEW.effectiveness_note IS NULL THEN RAISE EXCEPTION 'Give the result and a note'; END IF;
    IF public.firm_date(NEW.org_id, now()) < NEW.check_on AND coalesce(current_setting('redress.demo_seed', true), '') <> 'on' THEN
      RAISE EXCEPTION 'Review effectiveness on or after the check date';
    END IF;
    NEW.reviewed_by := auth.uid(); NEW.reviewed_at := now();
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS root_cause_action_guard ON public.root_cause_actions;
CREATE TRIGGER root_cause_action_guard BEFORE INSERT OR UPDATE ON public.root_cause_actions FOR EACH ROW EXECUTE FUNCTION public.root_cause_action_guard();
REVOKE ALL ON FUNCTION public.root_cause_action_guard() FROM PUBLIC;

DROP TRIGGER IF EXISTS audit_capture ON public.root_cause_actions;
CREATE TRIGGER audit_capture AFTER INSERT OR UPDATE OR DELETE ON public.root_cause_actions FOR EACH ROW EXECUTE FUNCTION public.audit_capture();
ALTER TABLE public.root_cause_actions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.root_cause_actions FROM PUBLIC;
DO $do$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN REVOKE ALL ON public.root_cause_actions FROM anon; END IF; END $do$;
GRANT SELECT, INSERT, UPDATE ON public.root_cause_actions TO authenticated;
DROP POLICY IF EXISTS root_cause_actions_read ON public.root_cause_actions;
CREATE POLICY root_cause_actions_read ON public.root_cause_actions FOR SELECT TO authenticated USING (public.is_org_member(org_id));
DROP POLICY IF EXISTS root_cause_actions_insert ON public.root_cause_actions;
CREATE POLICY root_cause_actions_insert ON public.root_cause_actions FOR INSERT TO authenticated WITH CHECK (public.has_org_role(org_id, ARRAY['org_admin','complaints_manager']::public.app_role[]));
DROP POLICY IF EXISTS root_cause_actions_update ON public.root_cause_actions;
CREATE POLICY root_cause_actions_update ON public.root_cause_actions FOR UPDATE TO authenticated
  USING (public.has_org_role(org_id, ARRAY['org_admin','complaints_manager']::public.app_role[]) OR owner = auth.uid())
  WITH CHECK (public.has_org_role(org_id, ARRAY['org_admin','complaints_manager']::public.app_role[]) OR owner = auth.uid());

-- Demo: one action finished and reviewed, one finished and waiting for its check date, one open.
DO $do$ DECLARE d text;
  anchor text := E'\n\n  PERFORM public.demo_seed_act_as(NULL);\n  UPDATE public.organisations SET qa_sample_pct = 10 WHERE id = o;';
  added text := $p$

  -- Root cause actions (0093).
  PERFORM public.demo_seed_act_as(mgr);
  PERFORM set_config('redress.demo_seed', 'on', true);
  INSERT INTO public.root_cause_actions(org_id, root_cause_id, title, action, owner, due_on, status, evidence, done_on, check_on, effective, effectiveness_note)
  SELECT o, rcx.id, 'Show the card fee before a cross-border payment', 'Add the card cross-border fee and the exchange-rate margin to the payment confirmation screen, so customers see the total before they pay.',
    mgr, current_date - 75, 'done', 'Release 4.18 went live with the fee and margin on the confirmation screen; screenshots and release note filed with the change record.',
    current_date - 70, current_date - 5, 'partly', 'Complaints about the card fee itself dropped after the release, but complaints about the exchange-rate margin continue, so the cause is only partly fixed.'
  FROM public.root_causes rcx WHERE rcx.org_id = o AND rcx.name = 'Incorrect fees applied';
  INSERT INTO public.root_cause_actions(org_id, root_cause_id, title, action, owner, due_on, status, evidence, done_on)
  SELECT o, rcx.id, 'Hold duplicate direct debit submissions', 'Add a duplicate check to the direct debit scheduler so the same mandate, amount and date cannot be submitted twice in one day.',
    mgr, current_date - 10, 'done', 'Scheduler change deployed with an alert on any blocked duplicate; tested against the 17 November file.', current_date - 12
  FROM public.root_causes rcx WHERE rcx.org_id = o AND rcx.name = 'System/technical error';
  INSERT INTO public.root_cause_actions(org_id, root_cause_id, title, action, owner, due_on)
  SELECT o, rcx.id, 'Refresher on holding-letter timing', 'Train the team on sending the holding letter before day 15 and add a My day reminder at day 12.',
    mgr, current_date + 14
  FROM public.root_causes rcx WHERE rcx.org_id = o AND rcx.name = 'Process not followed';
  PERFORM set_config('redress.demo_seed', 'off', true);$p$;
BEGIN
  d := pg_get_functiondef('public.demo_seed()'::regprocedure);
  IF position('Root cause actions (0093)' in d) > 0 THEN RETURN; END IF;
  IF position(anchor in d) = 0 THEN RAISE EXCEPTION 'demo_seed: expected text not found'; END IF;
  EXECUTE replace(d, anchor, added || anchor);
END $do$;

-- The current demo firm gets the same actions (the next daily reset seeds them the same way).
DO $do$ DECLARE o uuid; mgr uuid; BEGIN
  SELECT org_id INTO o FROM public.demo_state;
  IF o IS NULL OR EXISTS (SELECT 1 FROM public.root_cause_actions WHERE org_id = o) THEN RETURN; END IF;
  SELECT m.user_id INTO mgr FROM public.org_members m JOIN auth.users u ON u.id = m.user_id JOIN public.demo_accounts d ON d.email = lower(btrim(u.email))
    WHERE m.org_id = o AND m.active AND d.role = 'complaints_manager' LIMIT 1;
  PERFORM set_config('redress.demo_seed', 'on', true);
  INSERT INTO public.root_cause_actions(org_id, root_cause_id, title, action, owner, due_on, status, evidence, done_on, check_on, effective, effectiveness_note)
  SELECT o, rcx.id, 'Show the card fee before a cross-border payment', 'Add the card cross-border fee and the exchange-rate margin to the payment confirmation screen, so customers see the total before they pay.',
    mgr, current_date - 75, 'done', 'Release 4.18 went live with the fee and margin on the confirmation screen; screenshots and release note filed with the change record.',
    current_date - 70, current_date - 5, 'partly', 'Complaints about the card fee itself dropped after the release, but complaints about the exchange-rate margin continue, so the cause is only partly fixed.'
  FROM public.root_causes rcx WHERE rcx.org_id = o AND rcx.name = 'Incorrect fees applied';
  INSERT INTO public.root_cause_actions(org_id, root_cause_id, title, action, owner, due_on, status, evidence, done_on)
  SELECT o, rcx.id, 'Hold duplicate direct debit submissions', 'Add a duplicate check to the direct debit scheduler so the same mandate, amount and date cannot be submitted twice in one day.',
    mgr, current_date - 10, 'done', 'Scheduler change deployed with an alert on any blocked duplicate; tested against the 17 November file.', current_date - 12
  FROM public.root_causes rcx WHERE rcx.org_id = o AND rcx.name = 'System/technical error';
  INSERT INTO public.root_cause_actions(org_id, root_cause_id, title, action, owner, due_on)
  SELECT o, rcx.id, 'Refresher on holding-letter timing', 'Train the team on sending the holding letter before day 15 and add a My day reminder at day 12.',
    mgr, current_date + 14
  FROM public.root_causes rcx WHERE rcx.org_id = o AND rcx.name = 'Process not followed';
  PERFORM set_config('redress.demo_seed', 'off', true);
END $do$;
