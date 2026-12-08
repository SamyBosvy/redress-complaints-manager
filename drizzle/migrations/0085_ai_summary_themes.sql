-- AI case summary and complaint themes (upgrade 30). Safe to re-run.
--   case_summary: on request, the AI summarises one complaint's file (what it is about, what has been done,
--   what is outstanding) for handover, QA or a Team Lead review. Nothing is stored except the ai_activity row
--   (counts only) and a timeline event saying a summary was made.
--   themes: on request, the AI groups a period's complaints into recurring themes from their redacted
--   summaries; every theme must name the complaints it covers, which are checked against what was sent.
--   It complements, never replaces, the rule-based systemic-issue check (DISP 1.3.3R; FCA expects firms to
--   analyse complaints data for recurring or systemic problems, DISP 1.3.1/1.3.6).

ALTER TABLE public.ai_activity DROP CONSTRAINT IF EXISTS ai_activity_feature_check;
ALTER TABLE public.ai_activity ADD CONSTRAINT ai_activity_feature_check CHECK (feature IN ('triage_assessment', 'reply_draft', 'human_review', 'letter_check', 'case_summary', 'themes'));
DO $do$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_activity_summary_case') THEN
    ALTER TABLE public.ai_activity ADD CONSTRAINT ai_activity_summary_case CHECK (feature <> 'case_summary' OR complaint_id IS NOT NULL);
  END IF;
END $do$;

CREATE OR REPLACE FUNCTION public.ai_activity_letter_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.feature IN ('letter_check', 'case_summary') AND NEW.status = 'ok' AND NEW.complaint_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.complaints c WHERE c.id = NEW.complaint_id AND c.org_id = NEW.org_id AND c.anonymised_at IS NULL AND NOT c.privacy_processing) THEN
    IF NEW.feature = 'letter_check' THEN
      INSERT INTO public.complaint_events(org_id, complaint_id, actor, kind, detail)
      VALUES (NEW.org_id, NEW.complaint_id, NEW.user_id, 'ai_letter_check', jsonb_build_object(
        'letter', NEW.result->>'letter', 'fix', coalesce((NEW.result->>'fix')::int, 0), 'consider', coalesce((NEW.result->>'consider')::int, 0)));
    ELSE
      INSERT INTO public.complaint_events(org_id, complaint_id, actor, kind, detail)
      VALUES (NEW.org_id, NEW.complaint_id, NEW.user_id, 'ai_case_summary', jsonb_build_object('outstanding', coalesce((NEW.result->>'outstanding')::int, 0)));
    END IF;
  END IF;
  RETURN NEW;
END $$;
