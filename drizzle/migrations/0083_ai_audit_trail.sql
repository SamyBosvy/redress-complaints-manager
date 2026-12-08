-- AI audit trail (upgrade 28). Safe to re-run.
--   One append-only row per AI call (triage assessment, reply draft, or one refused by the demo allowance) and
--   one per human decision on an AI-assisted triage. Rows hold who, when, which feature, model and prompt
--   fingerprint (SHA-256 of the exact instructions sent), the SHA-256 and size of the redacted text sent, the
--   outcome and how long it took, plus structured results only (verdict, confidence, codes, counts) — never
--   customer text, prompts or AI output, so the log keeps no personal data beyond the staff member's id.
--   Written by the server (service role) and by a trigger; no client can insert, change or delete a row.
--   Read by Org Admins, Team Leads and Compliance. Like audit_log, no foreign keys, so evidence outlives
--   triage retention (90 days) and organisation changes.
--   Basis: EU AI Act art. 12 / 26(6) record-keeping and human oversight for deployers, FCA/PRA SS1/23
--   model risk evidence, and the firm's own AI-use register.

CREATE TABLE IF NOT EXISTS public.ai_activity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid,
  feature text NOT NULL CHECK (feature IN ('triage_assessment', 'reply_draft', 'human_review')),
  triage_id uuid,
  model text CHECK (model IS NULL OR length(model) <= 100),
  prompt_sha256 text CHECK (prompt_sha256 IS NULL OR prompt_sha256 ~ '^[a-f0-9]{64}$'),
  input_sha256 text CHECK (input_sha256 IS NULL OR input_sha256 ~ '^[a-f0-9]{64}$'),
  input_chars integer CHECK (input_chars IS NULL OR input_chars >= 0),
  redactions integer CHECK (redactions IS NULL OR redactions >= 0),
  status text NOT NULL CHECK (status IN ('ok', 'error', 'disabled', 'demo_cap', 'recorded')),
  duration_ms integer CHECK (duration_ms IS NULL OR duration_ms >= 0),
  result jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(result) = 'object' AND length(result::text) <= 2000),
  CHECK ((feature = 'human_review') = (status = 'recorded')),
  CHECK (feature = 'human_review' OR status IN ('disabled', 'demo_cap') OR model IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS ai_activity_org_time ON public.ai_activity (org_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS ai_activity_triage ON public.ai_activity (triage_id) WHERE triage_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.ai_activity_immutable()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'The AI activity log cannot be changed or deleted';
END $$;
DROP TRIGGER IF EXISTS ai_activity_no_update ON public.ai_activity;
CREATE TRIGGER ai_activity_no_update BEFORE UPDATE OR DELETE ON public.ai_activity FOR EACH ROW EXECUTE FUNCTION public.ai_activity_immutable();
DROP TRIGGER IF EXISTS ai_activity_no_truncate ON public.ai_activity;
CREATE TRIGGER ai_activity_no_truncate BEFORE TRUNCATE ON public.ai_activity FOR EACH STATEMENT EXECUTE FUNCTION public.ai_activity_immutable();

ALTER TABLE public.ai_activity ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ai_activity FROM PUBLIC;
DO $do$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE 'REVOKE ALL ON public.ai_activity FROM anon'; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN EXECUTE 'GRANT SELECT, INSERT ON public.ai_activity TO service_role'; END IF;
END $do$;
REVOKE ALL ON public.ai_activity FROM authenticated;
GRANT SELECT ON public.ai_activity TO authenticated;
DROP POLICY IF EXISTS ai_activity_read ON public.ai_activity;
CREATE POLICY ai_activity_read ON public.ai_activity FOR SELECT TO authenticated USING (
  public.has_org_role(org_id, ARRAY['org_admin','complaints_manager','read_only']::public.app_role[]));

-- Human oversight: when someone decides an AI-assisted triage, record what the AI said and what the person did.
CREATE OR REPLACE FUNCTION public.ai_activity_triage_decision()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.complaints; agreed boolean;
BEGIN
  IF NEW.ai_status <> 'ok' OR OLD.decision <> 'pending' OR NEW.decision = 'pending' THEN RETURN NEW; END IF;
  IF NEW.complaint_id IS NOT NULL THEN SELECT * INTO c FROM public.complaints WHERE id = NEW.complaint_id; END IF;
  agreed := CASE
    WHEN NEW.decision = 'logged' THEN NEW.verdict = 'complaint'
    WHEN NEW.decision = 'not_complaint' THEN NEW.verdict = 'not_complaint'
    ELSE NULL END;
  INSERT INTO public.ai_activity(org_id, occurred_at, user_id, feature, triage_id, status, result)
  VALUES (NEW.org_id, coalesce(NEW.decided_at, now()), coalesce(NEW.decided_by, auth.uid()), 'human_review', NEW.id, 'recorded', jsonb_strip_nulls(jsonb_build_object(
    'decision', NEW.decision, 'ai_verdict', NEW.verdict, 'agreed', agreed,
    'category_kept', CASE WHEN c.id IS NOT NULL AND NEW.suggested_category IS NOT NULL THEN c.category = NEW.suggested_category END,
    'product_kept', CASE WHEN c.id IS NOT NULL AND NEW.suggested_product IS NOT NULL THEN c.product = NEW.suggested_product END,
    'reply_drafted', NEW.reply_draft IS NOT NULL)));
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS ai_activity_triage_decision ON public.complaint_triage;
CREATE TRIGGER ai_activity_triage_decision AFTER UPDATE OF decision ON public.complaint_triage FOR EACH ROW EXECUTE FUNCTION public.ai_activity_triage_decision();

-- Demo: the three ready-made AI assessments get their log rows.
DO $do$ DECLARE d text;
  anchor text := E'\n\n  PERFORM public.demo_seed_act_as(NULL);\n  UPDATE public.organisations SET qa_sample_pct = 10 WHERE id = o;';
  added text := $p$

  -- AI activity log: one row per ready-made AI triage assessment.
  INSERT INTO public.ai_activity(org_id, occurred_at, user_id, feature, triage_id, model, prompt_sha256, input_sha256, input_chars, redactions, status, duration_ms, result)
  SELECT tr.org_id, tr.created_at, tr.created_by, 'triage_assessment', tr.id, 'openai/gpt-6-astra', NULL, tr.message_sha256, length(tr.message_redacted),
    CASE WHEN jsonb_typeof(tr.redactions) = 'object' THEN (SELECT coalesce(sum(x.value::int), 0)::int FROM jsonb_each_text(tr.redactions) x) ELSE 0 END, 'ok', 2400 + (length(tr.message_redacted) % 900),
    jsonb_strip_nulls(jsonb_build_object('verdict', tr.verdict, 'confidence', tr.confidence, 'category', tr.suggested_category, 'product', tr.suggested_product,
      'root_cause_suggested', tr.suggested_root_cause_id IS NOT NULL, 'vulnerability_signals', CASE WHEN jsonb_typeof(tr.vulnerability_signals) = 'array' THEN jsonb_array_length(tr.vulnerability_signals) ELSE 0 END,
      'needs_person', tr.needs_person, 'demo_seed', true))
  FROM public.complaint_triage tr WHERE tr.org_id = o AND tr.ai_status = 'ok';$p$;
BEGIN
  d := pg_get_functiondef('public.demo_seed()'::regprocedure);
  IF position('AI activity log: one row per ready-made AI triage' in d) > 0 THEN RETURN; END IF;
  IF position(anchor in d) = 0 THEN RAISE EXCEPTION 'demo_seed: expected text not found'; END IF;
  EXECUTE replace(d, anchor, added || anchor);
END $do$;
