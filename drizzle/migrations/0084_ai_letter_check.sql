-- AI letter checker (upgrade 29). Safe to re-run.
--   The composer can ask the AI to read a letter before it is sent: does it answer what the customer raised,
--   match the recorded outcome and amounts, avoid jargon and promises, and read clearly (FCA Consumer Duty
--   consumer understanding, PRIN 2A.5; DISP 1.6 / PSD2 art. 101 final responses addressing all points)?
--   Advisory only: it never blocks or changes a letter. Each check is an ai_activity row (feature
--   'letter_check', with the complaint) and, when completed, a timeline event with the counts only.
--   Restricted complaints keep their checks hidden from people who cannot see the case.

ALTER TABLE public.ai_activity ADD COLUMN IF NOT EXISTS complaint_id uuid;
ALTER TABLE public.ai_activity DROP CONSTRAINT IF EXISTS ai_activity_feature_check;
ALTER TABLE public.ai_activity ADD CONSTRAINT ai_activity_feature_check CHECK (feature IN ('triage_assessment', 'reply_draft', 'human_review', 'letter_check'));
DO $do$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_activity_letter_check_case') THEN
    ALTER TABLE public.ai_activity ADD CONSTRAINT ai_activity_letter_check_case CHECK (feature <> 'letter_check' OR complaint_id IS NOT NULL);
  END IF;
END $do$;
CREATE INDEX IF NOT EXISTS ai_activity_case ON public.ai_activity (complaint_id) WHERE complaint_id IS NOT NULL;

DROP POLICY IF EXISTS ai_activity_read ON public.ai_activity;
CREATE POLICY ai_activity_read ON public.ai_activity FOR SELECT TO authenticated USING (
  public.has_org_role(org_id, ARRAY['org_admin','complaints_manager','read_only']::public.app_role[]) AND public.can_view_case(org_id, complaint_id));

CREATE OR REPLACE FUNCTION public.ai_activity_letter_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.feature = 'letter_check' AND NEW.status = 'ok' AND NEW.complaint_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.complaints c WHERE c.id = NEW.complaint_id AND c.org_id = NEW.org_id AND c.anonymised_at IS NULL AND NOT c.privacy_processing) THEN
    INSERT INTO public.complaint_events(org_id, complaint_id, actor, kind, detail)
    VALUES (NEW.org_id, NEW.complaint_id, NEW.user_id, 'ai_letter_check', jsonb_build_object(
      'letter', NEW.result->>'letter', 'fix', coalesce((NEW.result->>'fix')::int, 0), 'consider', coalesce((NEW.result->>'consider')::int, 0)));
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS ai_activity_letter_event ON public.ai_activity;
CREATE TRIGGER ai_activity_letter_event AFTER INSERT ON public.ai_activity FOR EACH ROW EXECUTE FUNCTION public.ai_activity_letter_event();
