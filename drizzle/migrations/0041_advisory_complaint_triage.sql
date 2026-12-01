ALTER TABLE public.organisations ADD COLUMN copilot_enabled boolean NOT NULL DEFAULT false;
CREATE FUNCTION public.copilot_settings_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN IF NEW.copilot_enabled IS DISTINCT FROM OLD.copilot_enabled AND NOT public.has_org_role(OLD.id,ARRAY['org_admin']::public.app_role[]) THEN RAISE EXCEPTION 'Only Org Admins may change AI triage'; END IF; RETURN NEW; END $$;
CREATE TRIGGER copilot_settings_guard BEFORE UPDATE ON public.organisations FOR EACH ROW EXECUTE FUNCTION public.copilot_settings_guard();
CREATE TABLE public.complaint_triage (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES public.organisations(id), created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 channel public.complaint_channel NOT NULL, language text NOT NULL CHECK(language ~ '^[a-z]{2}$'), message_redacted text NOT NULL CHECK(length(message_redacted) BETWEEN 1 AND 20000), message_sha256 text NOT NULL CHECK(message_sha256 ~ '^[a-f0-9]{64}$'),
 redactions jsonb NOT NULL DEFAULT '{}', rule_signals jsonb NOT NULL DEFAULT '{}', ai_status text NOT NULL CHECK(ai_status IN ('ok','disabled','error')), verdict text NOT NULL CHECK(verdict IN ('complaint','not_complaint','unsure')), confidence numeric(3,2) NOT NULL CHECK(confidence BETWEEN 0 AND 1), reasons jsonb NOT NULL DEFAULT '[]',
 suggested_product public.complaint_product, suggested_category public.complaint_category, suggested_root_cause_id uuid REFERENCES public.root_causes(id), vulnerability_signals jsonb NOT NULL DEFAULT '[]', needs_person boolean NOT NULL, needs_person_reasons text[] NOT NULL DEFAULT '{}',
 decision text NOT NULL DEFAULT 'pending' CHECK(decision IN ('pending','logged','not_complaint','dismissed')), decided_by uuid, decided_at timestamptz, complaint_id uuid REFERENCES public.complaints(id), CHECK((decision='logged')=(complaint_id IS NOT NULL))
);
GRANT SELECT, UPDATE(decision,complaint_id) ON public.complaint_triage TO authenticated;
GRANT ALL ON public.complaint_triage TO service_role;
ALTER TABLE public.complaint_triage ENABLE ROW LEVEL SECURITY;
CREATE POLICY triage_read ON public.complaint_triage FOR SELECT TO authenticated USING(public.has_org_role(org_id,ARRAY['org_admin','complaints_manager','qa_reviewer','read_only']::public.app_role[]) OR (created_by=auth.uid() AND public.has_org_role(org_id,ARRAY['agent']::public.app_role[])));
CREATE POLICY triage_decide ON public.complaint_triage FOR UPDATE TO authenticated USING(decision='pending' AND (public.has_org_role(org_id,ARRAY['org_admin','complaints_manager']::public.app_role[]) OR (created_by=auth.uid() AND public.has_org_role(org_id,ARRAY['agent','qa_reviewer']::public.app_role[])))) WITH CHECK(public.has_org_role(org_id,ARRAY['org_admin','complaints_manager']::public.app_role[]) OR (created_by=auth.uid() AND public.has_org_role(org_id,ARRAY['agent','qa_reviewer']::public.app_role[])));
CREATE INDEX triage_org_recent ON public.complaint_triage(org_id,created_at DESC);
CREATE INDEX triage_user_recent ON public.complaint_triage(created_by,created_at DESC);
CREATE INDEX triage_complaint ON public.complaint_triage(complaint_id) WHERE complaint_id IS NOT NULL;
CREATE FUNCTION public.triage_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF TG_OP='DELETE' THEN
  IF current_setting('redress.triage_erasure',true)='yes' AND (auth.role()='service_role' OR pg_trigger_depth()>1) THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'Triage records cannot be deleted';
 END IF;
 IF NEW.suggested_root_cause_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.root_causes WHERE id=NEW.suggested_root_cause_id AND org_id=NEW.org_id AND active) THEN RAISE EXCEPTION 'Invalid root cause'; END IF;
 IF NEW.complaint_id IS NOT NULL THEN
  PERFORM 1 FROM public.complaints WHERE id=NEW.complaint_id AND org_id=NEW.org_id AND anonymised_at IS NULL AND NOT privacy_processing FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Complaint must be available in the same firm'; END IF;
 END IF;
 IF TG_OP='UPDATE' THEN
  IF OLD.decision<>'pending' THEN RAISE EXCEPTION 'Triage decision is final'; END IF;
  IF auth.role()='service_role' AND NEW.decision=OLD.decision THEN
   IF (NEW.id,NEW.org_id,NEW.created_by,NEW.created_at,NEW.channel,NEW.language,NEW.message_redacted,NEW.message_sha256,NEW.redactions,NEW.rule_signals,NEW.complaint_id,NEW.decided_by,NEW.decided_at) IS DISTINCT FROM (OLD.id,OLD.org_id,OLD.created_by,OLD.created_at,OLD.channel,OLD.language,OLD.message_redacted,OLD.message_sha256,OLD.redactions,OLD.rule_signals,OLD.complaint_id,OLD.decided_by,OLD.decided_at) THEN RAISE EXCEPTION 'Assessment identity cannot change'; END IF;
   RETURN NEW;
  END IF;
  IF NOT (public.has_org_role(OLD.org_id,ARRAY['org_admin','complaints_manager']::public.app_role[]) OR (OLD.created_by=auth.uid() AND public.has_org_role(OLD.org_id,ARRAY['agent','qa_reviewer']::public.app_role[]))) THEN RAISE EXCEPTION 'Not authorised to decide'; END IF;
  IF NEW.decision='pending' OR (to_jsonb(NEW)-ARRAY['decision','complaint_id','decided_by','decided_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['decision','complaint_id','decided_by','decided_at']) THEN RAISE EXCEPTION 'Only a final decision and complaint link may change'; END IF;
  NEW.decided_by:=auth.uid(); NEW.decided_at:=now();
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER triage_guard BEFORE INSERT OR UPDATE OR DELETE ON public.complaint_triage FOR EACH ROW EXECUTE FUNCTION public.triage_guard();
CREATE OR REPLACE FUNCTION public.audit_minimise(_table text,_row jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path=public AS $$ SELECT CASE WHEN _row IS NULL THEN NULL WHEN _table='complaint_triage' THEN _row-ARRAY['message_redacted','reasons','vulnerability_signals','rule_signals'] WHEN _table='account_recovery' THEN _row-'hashes' WHEN _table='org_invites' THEN _row-ARRAY['token_hash','email'] WHEN _table='complaints' THEN _row-ARRAY['complainant_name','complainant_email','complainant_phone','customer_ref','vulnerable_note','summary','desired_outcome','holding_reason','root_cause_note','root_cause_category','withdrawal_reason'] WHEN _table='complaint_events' THEN _row-'detail' WHEN _table='letters' THEN _row-ARRAY['subject','body'] WHEN _table='qa_reviews' THEN _row-ARRAY['comments','scorecard'] WHEN _table='notifications' THEN _row-'title' WHEN _table='public_form_submissions' THEN _row-'privacy_notice' WHEN _table='adr_cases' THEN _row-ARRAY['notes','adr_reference'] WHEN _table='complaint_vulnerability' THEN _row-ARRAY['drivers','adjustments_note'] WHEN _table='complaint_attachments' THEN _row-ARRAY['file_name','description','removal_reason','storage_path'] ELSE _row END $$;
CREATE TRIGGER audit_capture AFTER INSERT OR UPDATE OR DELETE ON public.complaint_triage FOR EACH ROW EXECUTE FUNCTION public.audit_capture();
-- Reserve and persist rules first, under user+firm locks, so concurrent AI calls cannot exceed limits.
CREATE FUNCTION public.reserve_triage(_org uuid,_user uuid,_channel public.complaint_channel,_language text,_message text,_hash text,_redactions jsonb,_rules jsonb,_assessment jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE rid uuid; zone text; BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Service only'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.org_members WHERE org_id=_org AND user_id=_user AND active AND role IN ('org_admin','complaints_manager','agent','qa_reviewer')) THEN RAISE EXCEPTION 'Not authorised'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('triage-user:'||_user::text,0)); PERFORM pg_advisory_xact_lock(hashtextextended('triage-org:'||_org::text,0));
 SELECT time_zone INTO zone FROM public.organisations WHERE id=_org;
 IF (SELECT count(*) FROM public.complaint_triage WHERE created_by=_user AND created_at>now()-interval '1 hour')>=60 THEN RAISE EXCEPTION 'Limit reached: 60 assessments per user per hour'; END IF;
 IF (SELECT count(*) FROM public.complaint_triage WHERE org_id=_org AND created_at>=date_trunc('day',now() AT TIME ZONE zone) AT TIME ZONE zone)>=1000 THEN RAISE EXCEPTION 'Limit reached: 1000 assessments per firm per day'; END IF;
 INSERT INTO public.complaint_triage(org_id,created_by,channel,language,message_redacted,message_sha256,redactions,rule_signals,ai_status,verdict,confidence,reasons,vulnerability_signals,needs_person,needs_person_reasons)
 VALUES(_org,_user,_channel,_language,_message,_hash,_redactions,_rules,_assessment->>'ai_status',_assessment->>'verdict',(_assessment->>'confidence')::numeric,_assessment->'reasons',_assessment->'vulnerability_signals',(_assessment->>'needs_person')::boolean,ARRAY(SELECT jsonb_array_elements_text(_assessment->'needs_person_reasons'))) RETURNING id INTO rid;
 RETURN rid;
END $$;
REVOKE ALL ON FUNCTION public.reserve_triage(uuid,uuid,public.complaint_channel,text,text,text,jsonb,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_triage(uuid,uuid,public.complaint_channel,text,text,text,jsonb,jsonb,jsonb) TO service_role;
CREATE FUNCTION public.erase_linked_triage() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN
 IF NEW.anonymised_at IS NOT NULL AND OLD.anonymised_at IS NULL THEN
  PERFORM set_config('redress.triage_erasure','yes',true); DELETE FROM public.complaint_triage WHERE complaint_id=NEW.id AND org_id=NEW.org_id; PERFORM set_config('redress.triage_erasure','',true);
 END IF; RETURN NEW;
END $$;
CREATE TRIGGER erase_linked_triage AFTER UPDATE OF anonymised_at ON public.complaints FOR EACH ROW EXECUTE FUNCTION public.erase_linked_triage();
CREATE FUNCTION public.triage_retention_job() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE n integer; BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Service only'; END IF;
 PERFORM set_config('redress.triage_erasure','yes',true); DELETE FROM public.complaint_triage WHERE complaint_id IS NULL AND created_at<now()-interval '90 days'; GET DIAGNOSTICS n=ROW_COUNT; PERFORM set_config('redress.triage_erasure','',true); RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.triage_retention_job() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.triage_retention_job() TO service_role;