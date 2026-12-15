-- Upgrade 29: AI translation of a complaint for staff is logged in the AI activity trail like the other AI features.
ALTER TABLE public.ai_activity DROP CONSTRAINT IF EXISTS ai_activity_feature_check;
ALTER TABLE public.ai_activity ADD CONSTRAINT ai_activity_feature_check CHECK (feature IN ('triage_assessment', 'reply_draft', 'human_review', 'letter_check', 'case_summary', 'themes', 'translation'));
