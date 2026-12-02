-- Copilot part 2: one advisory AI reply draft per eligible triage assessment.
-- Safe to re-run. Drafts exist only where no person is required (not a complaint, no vulnerability, AI ok, confidence >= 0.75).
ALTER TABLE public.complaint_triage ADD COLUMN IF NOT EXISTS reply_draft text, ADD COLUMN IF NOT EXISTS reply_drafted_at timestamptz;
ALTER TABLE public.complaint_triage DROP CONSTRAINT IF EXISTS triage_reply_draft_valid;
ALTER TABLE public.complaint_triage ADD CONSTRAINT triage_reply_draft_valid CHECK (
 (reply_draft IS NULL AND reply_drafted_at IS NULL)
 OR (reply_draft IS NOT NULL AND reply_drafted_at IS NOT NULL AND length(reply_draft) BETWEEN 1 AND 8000 AND NOT needs_person AND verdict='not_complaint' AND ai_status='ok')
);
CREATE OR REPLACE FUNCTION public.triage_reply_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.reply_draft IS NOT NULL OR NEW.reply_drafted_at IS NOT NULL THEN RAISE EXCEPTION 'Reply drafts are added after assessment'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.reply_draft IS DISTINCT FROM OLD.reply_draft OR NEW.reply_drafted_at IS DISTINCT FROM OLD.reply_drafted_at THEN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Reply drafts are written by Redress only'; END IF;
  IF OLD.reply_draft IS NOT NULL THEN RAISE EXCEPTION 'A reply has already been drafted'; END IF;
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS triage_reply_guard ON public.complaint_triage;
CREATE TRIGGER triage_reply_guard BEFORE INSERT OR UPDATE ON public.complaint_triage FOR EACH ROW EXECUTE FUNCTION public.triage_reply_guard();
CREATE OR REPLACE FUNCTION public.audit_minimise(_table text,_row jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path=public AS $$ SELECT CASE WHEN _row IS NULL THEN NULL WHEN _table='complaint_triage' THEN _row-ARRAY['message_redacted','reasons','vulnerability_signals','rule_signals','reply_draft'] WHEN _table='account_recovery' THEN _row-'hashes' WHEN _table='org_invites' THEN _row-ARRAY['token_hash','email'] WHEN _table='complaints' THEN _row-ARRAY['complainant_name','complainant_email','complainant_phone','customer_ref','vulnerable_note','summary','desired_outcome','holding_reason','root_cause_note','root_cause_category','withdrawal_reason'] WHEN _table='complaint_events' THEN _row-'detail' WHEN _table='letters' THEN _row-ARRAY['subject','body'] WHEN _table='qa_reviews' THEN _row-ARRAY['comments','scorecard'] WHEN _table='notifications' THEN _row-'title' WHEN _table='public_form_submissions' THEN _row-'privacy_notice' WHEN _table='adr_cases' THEN _row-ARRAY['notes','adr_reference'] WHEN _table='complaint_vulnerability' THEN _row-ARRAY['drivers','adjustments_note'] WHEN _table='complaint_attachments' THEN _row-ARRAY['file_name','description','removal_reason','storage_path'] ELSE _row END $$;
