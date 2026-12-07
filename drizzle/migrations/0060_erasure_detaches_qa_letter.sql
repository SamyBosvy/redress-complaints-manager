-- Erasure and retention anonymisation failed on any case whose final letter had a QA review:
-- deleting the letter sets qa_reviews.letter_id to NULL (FK ON DELETE SET NULL), and
-- qa_reviews_guard refused every letter_id change ("Review identity cannot change").
-- The guard now allows exactly that change while the case is claimed for privacy processing.
-- Body is the live definition (0015) with that one exception.
-- Second blocker: the anonymising UPDATE clears root_cause_category, so complaints_log_changes
-- tried to log an 'outcome' event on a case that is mid-erasure and the event guard refused it.
-- The anonymisation itself is now not logged as a case event (privacy_operations records it).
-- Safe to re-run.
CREATE OR REPLACE FUNCTION public.qa_reviews_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ DECLARE author uuid; handler uuid; BEGIN IF TG_OP='INSERT' THEN IF NEW.status<>'pending' OR NEW.reviewer IS NOT NULL OR NEW.decided_at IS NOT NULL THEN RAISE EXCEPTION 'New reviews must be pending'; END IF; IF NEW.kind='approval' AND NOT EXISTS(SELECT 1 FROM public.letters l WHERE l.id=NEW.letter_id AND l.org_id=NEW.org_id AND l.complaint_id=NEW.complaint_id AND l.status='pending_approval') THEN RAISE EXCEPTION 'Review requires the pending final letter'; END IF; RETURN NEW; END IF; IF NEW.org_id<>OLD.org_id OR NEW.complaint_id<>OLD.complaint_id OR NEW.kind<>OLD.kind OR (NEW.letter_id IS DISTINCT FROM OLD.letter_id AND NOT (NEW.letter_id IS NULL AND EXISTS(SELECT 1 FROM public.complaints c WHERE c.id=OLD.complaint_id AND c.org_id=OLD.org_id AND c.privacy_processing))) THEN RAISE EXCEPTION 'Review identity cannot change'; END IF; IF NEW.status IS DISTINCT FROM OLD.status AND NOT((NEW.kind='approval' AND NEW.status IN ('approved','returned')) OR (NEW.kind='sample' AND NEW.status IN ('passed','failed'))) THEN RAISE EXCEPTION 'Invalid review decision'; END IF; IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('approved','returned','passed','failed') THEN IF OLD.status<>'pending' THEN RAISE EXCEPTION 'This review has already been decided'; END IF; NEW.reviewer:=auth.uid(); NEW.decided_at:=now(); IF NEW.kind='approval' THEN SELECT l.sent_by INTO author FROM public.letters l WHERE l.id=NEW.letter_id AND l.org_id=NEW.org_id AND l.complaint_id=NEW.complaint_id AND l.status='pending_approval' FOR UPDATE; IF author IS NULL OR NOT EXISTS(SELECT 1 FROM public.complaints WHERE id=NEW.complaint_id AND org_id=NEW.org_id AND status='pending_qa' AND NOT privacy_processing AND anonymised_at IS NULL) THEN RAISE EXCEPTION 'Review requires the pending final letter'; END IF; SELECT c.assigned_to INTO handler FROM public.complaints c WHERE c.id=NEW.complaint_id; IF author IS NOT NULL AND author=auth.uid() THEN RAISE EXCEPTION 'You cannot approve a letter you wrote'; END IF; IF handler IS NOT NULL AND handler=auth.uid() THEN RAISE EXCEPTION 'You cannot review a complaint assigned to you'; END IF; END IF; END IF; RETURN NEW; END $function$;

DO $do$ DECLARE d text;
  old_head text := $o$BEGIN IF TG_OP='UPDATE' AND current_setting('redress.detail_case',true)=NEW.id::text THEN RETURN NEW; END IF;$o$;
  skip text := $o$ IF TG_OP='UPDATE' AND NEW.anonymised_at IS NOT NULL AND OLD.anonymised_at IS NULL THEN RETURN NEW; END IF;$o$;
BEGIN
  d := pg_get_functiondef('public.complaints_log_changes()'::regprocedure);
  IF position(skip in d) > 0 THEN RETURN; END IF;
  IF position(old_head in d) = 0 THEN RAISE EXCEPTION 'complaints_log_changes: expected text not found'; END IF;
  EXECUTE replace(d, old_head, old_head || skip);
END $do$;
