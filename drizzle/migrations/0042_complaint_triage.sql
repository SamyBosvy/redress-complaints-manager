-- Complaint triage copilot, part 1: early complaint identification and classification.
-- Suggestions are advisory only: nothing here creates a complaint, changes a status or contacts a customer.
-- Written to be safe to run again: it was applied to the database directly and recorded in drizzle.__drizzle_migrations.
ALTER TABLE public.organisations ADD COLUMN IF NOT EXISTS copilot_enabled boolean NOT NULL DEFAULT false;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS public.complaint_triage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  channel public.complaint_channel NOT NULL,
  language text NOT NULL CHECK (language ~ '^[a-z]{2}$'),
  message_redacted text NOT NULL CHECK (length(message_redacted) BETWEEN 1 AND 20000),
  message_sha256 text NOT NULL CHECK (message_sha256 ~ '^[0-9a-f]{64}$'),
  redactions jsonb NOT NULL DEFAULT '{}'::jsonb,
  rule_signals jsonb NOT NULL DEFAULT '[]'::jsonb,
  ai_status text NOT NULL CHECK (ai_status IN ('ok','disabled','unavailable','error')),
  model text,
  verdict text NOT NULL CHECK (verdict IN ('complaint','not_complaint','unsure')),
  confidence numeric(3,2) CHECK (confidence BETWEEN 0 AND 1),
  reasons jsonb NOT NULL DEFAULT '[]'::jsonb,
  suggested_product public.complaint_product,
  suggested_category public.complaint_category,
  suggested_root_cause_id uuid REFERENCES public.root_causes(id) ON DELETE SET NULL,
  vulnerability_signals jsonb NOT NULL DEFAULT '[]'::jsonb,
  needs_person boolean NOT NULL DEFAULT true,
  needs_person_reasons text[] NOT NULL DEFAULT '{}',
  decision text NOT NULL DEFAULT 'pending' CHECK (decision IN ('pending','logged','not_complaint','dismissed')),
  decided_by uuid,
  decided_at timestamptz,
  complaint_id uuid REFERENCES public.complaints(id) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS complaint_triage_org_created ON public.complaint_triage(org_id, created_at DESC, id DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS complaint_triage_creator_created ON public.complaint_triage(created_by, created_at DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS complaint_triage_complaint ON public.complaint_triage(complaint_id) WHERE complaint_id IS NOT NULL;
--> statement-breakpoint
ALTER TABLE public.complaint_triage ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON public.complaint_triage FROM anon, authenticated;
--> statement-breakpoint
GRANT SELECT, UPDATE ON public.complaint_triage TO authenticated;
--> statement-breakpoint
GRANT ALL ON public.complaint_triage TO service_role;
--> statement-breakpoint
-- Supervisors and read-only see the firm's triage history; everyone else sees only their own assessments.
DROP POLICY IF EXISTS triage_read ON public.complaint_triage;
--> statement-breakpoint
CREATE POLICY triage_read ON public.complaint_triage FOR SELECT TO authenticated USING (
  public.has_org_role(org_id, ARRAY['org_admin','complaints_manager','qa_reviewer','read_only']::public.app_role[])
  OR (created_by = auth.uid() AND public.has_org_role(org_id, ARRAY['agent']::public.app_role[]))
);
--> statement-breakpoint
-- Only the decision can be recorded by people; inserts come from the server after its own checks.
DROP POLICY IF EXISTS triage_decide ON public.complaint_triage;
--> statement-breakpoint
CREATE POLICY triage_decide ON public.complaint_triage FOR UPDATE TO authenticated USING (
  public.has_org_role(org_id, ARRAY['org_admin','complaints_manager']::public.app_role[])
  OR (created_by = auth.uid() AND public.has_org_role(org_id, ARRAY['agent','qa_reviewer']::public.app_role[]))
) WITH CHECK (
  public.has_org_role(org_id, ARRAY['org_admin','complaints_manager']::public.app_role[])
  OR (created_by = auth.uid() AND public.has_org_role(org_id, ARRAY['agent','qa_reviewer']::public.app_role[]))
);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.complaint_triage_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP IN ('DELETE','TRUNCATE') THEN
    IF current_user IN ('authenticated','anon') THEN RAISE EXCEPTION 'Triage records cannot be deleted'; END IF;
    RETURN OLD;
  END IF;
  IF current_user IN ('authenticated','anon') THEN
    IF (to_jsonb(NEW) - ARRAY['decision','decided_by','decided_at','complaint_id']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['decision','decided_by','decided_at','complaint_id']) THEN
      RAISE EXCEPTION 'Only the triage decision can change';
    END IF;
    IF OLD.decision <> 'pending' THEN RAISE EXCEPTION 'This triage decision has already been recorded'; END IF;
    IF NEW.decision = 'pending' THEN RAISE EXCEPTION 'Choose a decision'; END IF;
    IF NEW.decision = 'logged' THEN
      IF NEW.complaint_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.complaints c WHERE c.id = NEW.complaint_id AND c.org_id = NEW.org_id) THEN
        RAISE EXCEPTION 'Link the complaint that was logged';
      END IF;
    ELSIF NEW.complaint_id IS NOT NULL THEN
      RAISE EXCEPTION 'Only a logged complaint can be linked';
    END IF;
    NEW.decided_by := auth.uid();
    NEW.decided_at := now();
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS complaint_triage_guard ON public.complaint_triage;
--> statement-breakpoint
CREATE TRIGGER complaint_triage_guard BEFORE UPDATE OR DELETE ON public.complaint_triage FOR EACH ROW EXECUTE FUNCTION public.complaint_triage_guard();
--> statement-breakpoint
DROP TRIGGER IF EXISTS complaint_triage_no_truncate ON public.complaint_triage;
--> statement-breakpoint
CREATE TRIGGER complaint_triage_no_truncate BEFORE TRUNCATE ON public.complaint_triage FOR EACH STATEMENT EXECUTE FUNCTION public.complaint_triage_guard();
--> statement-breakpoint
DROP TRIGGER IF EXISTS complaint_triage_audit ON public.complaint_triage;
--> statement-breakpoint
CREATE TRIGGER complaint_triage_audit AFTER INSERT OR UPDATE OR DELETE ON public.complaint_triage FOR EACH ROW EXECUTE FUNCTION public.audit_capture();
--> statement-breakpoint
-- Customer text never enters the audit log. Same definition as before plus the complaint_triage branch.
CREATE OR REPLACE FUNCTION public.audit_minimise(_table text, _row jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$ SELECT CASE WHEN _row IS NULL THEN NULL WHEN _table='account_recovery' THEN _row-'hashes' WHEN _table='org_invites' THEN _row-ARRAY['token_hash','email'] WHEN _table='complaints' THEN _row-ARRAY['complainant_name','complainant_email','complainant_phone','customer_ref','vulnerable_note','summary','desired_outcome','holding_reason','root_cause_note','root_cause_category','withdrawal_reason'] WHEN _table='complaint_events' THEN _row-'detail' WHEN _table='letters' THEN _row-ARRAY['subject','body'] WHEN _table='qa_reviews' THEN _row-ARRAY['comments','scorecard'] WHEN _table='notifications' THEN _row-'title' WHEN _table='public_form_submissions' THEN _row-'privacy_notice' WHEN _table='adr_cases' THEN _row-ARRAY['notes','adr_reference'] WHEN _table='complaint_vulnerability' THEN _row-ARRAY['drivers','adjustments_note'] WHEN _table='complaint_attachments' THEN _row-ARRAY['file_name','description','removal_reason','storage_path'] WHEN _table='complaint_triage' THEN _row-ARRAY['message_redacted','reasons','vulnerability_signals','rule_signals'] ELSE _row END $function$;
--> statement-breakpoint
-- Erasure: when a complaint is anonymised, the triage text that led to it goes too.
CREATE OR REPLACE FUNCTION public.complaint_triage_anonymise() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.anonymised_at IS NOT NULL AND OLD.anonymised_at IS NULL THEN
    DELETE FROM public.complaint_triage WHERE complaint_id = NEW.id AND org_id = NEW.org_id;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.complaint_triage_anonymise() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
DROP TRIGGER IF EXISTS complaint_triage_anonymise ON public.complaints;
--> statement-breakpoint
CREATE TRIGGER complaint_triage_anonymise AFTER UPDATE OF anonymised_at ON public.complaints FOR EACH ROW EXECUTE FUNCTION public.complaint_triage_anonymise();
--> statement-breakpoint
-- Retention: assessments that did not become complaints are deleted after 90 days.
CREATE OR REPLACE FUNCTION public.triage_retention_job() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n integer;
BEGIN
  DELETE FROM public.complaint_triage WHERE complaint_id IS NULL AND created_at < now() - interval '90 days';
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.triage_retention_job() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.triage_retention_job() TO service_role;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
