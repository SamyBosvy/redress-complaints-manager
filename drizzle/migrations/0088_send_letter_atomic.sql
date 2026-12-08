-- Sending a letter in one step (hardening after the 9 Dec 2026 scan). Safe to re-run.
--   Before: the app saved the letter, then updated the complaint (status, holding date and reason) in a second
--   request. If the second request failed, the customer's letter was recorded as sent but the case did not move
--   (e.g. a holding letter without the extended deadline). send_letter does both in one transaction, with the
--   caller's own rights (SECURITY INVOKER: the same RLS and guards as before, nothing widened).
--   letters_placeholder_guard also refuses, for every insert, a letter still containing {portal_link} or a holding
--   letter still containing "[reason for the delay]" (the composer already blocked both; now the database does).

CREATE OR REPLACE FUNCTION public.letters_placeholder_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF position('{portal_link}' in coalesce(NEW.body, '') || coalesce(NEW.subject, '')) > 0 THEN
    RAISE EXCEPTION 'Create the customer link first, or remove {portal_link} from the letter';
  END IF;
  IF NEW.kind::text = 'holding' AND position('[reason for the delay]' in coalesce(NEW.body, '')) > 0 THEN
    RAISE EXCEPTION 'Replace [reason for the delay] in the letter before sending';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS letters_placeholder_guard ON public.letters;
CREATE TRIGGER letters_placeholder_guard BEFORE INSERT ON public.letters FOR EACH ROW EXECUTE FUNCTION public.letters_placeholder_guard();

CREATE OR REPLACE FUNCTION public.send_letter(_org uuid, _case uuid, _kind text, _custom_type_id uuid, _language text,
  _subject text, _body text, _holding_reason text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE c public.complaints; qa boolean; nxt text; lid uuid;
BEGIN
  SELECT * INTO c FROM public.complaints WHERE id = _case AND org_id = _org FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'Complaint unavailable'; END IF;
  IF _kind = 'holding' AND c.holding_sent_at IS NULL AND coalesce(length(btrim(_holding_reason)), 0) = 0 THEN
    RAISE EXCEPTION 'Record the reason for the delay';
  END IF;
  SELECT qa_required INTO qa FROM public.organisations WHERE id = _org;
  INSERT INTO public.letters(org_id, complaint_id, kind, custom_type_id, language, subject, body, sent_by)
  VALUES (_org, _case, _kind::public.template_kind, _custom_type_id, _language, _subject, _body, auth.uid())
  RETURNING id INTO lid;
  -- Same rule as statusAfterLetter (src/lib/letters.ts).
  nxt := CASE
    WHEN _kind = 'acknowledgement' THEN CASE WHEN c.status = 'received' THEN 'acknowledged' END
    WHEN _kind = 'holding' THEN 'holding_response_sent'
    WHEN _kind IN ('final_upheld', 'final_partially_upheld', 'final_not_upheld') THEN CASE WHEN coalesce(qa, false) THEN 'pending_qa' ELSE 'final_response_sent' END
    WHEN _kind = 'closure' THEN 'closed'
  END;
  IF nxt IS NOT NULL OR (_kind = 'holding' AND c.holding_sent_at IS NULL) THEN
    UPDATE public.complaints SET
      status = coalesce(nxt::public.complaint_status, status),
      holding_sent_at = CASE WHEN _kind = 'holding' AND holding_sent_at IS NULL THEN now() ELSE holding_sent_at END,
      holding_reason = CASE WHEN _kind = 'holding' AND holding_sent_at IS NULL THEN left(btrim(_holding_reason), 1000) ELSE holding_reason END
    WHERE id = _case AND org_id = _org;
  END IF;
  RETURN lid;
END $$;
REVOKE ALL ON FUNCTION public.send_letter(uuid, uuid, text, uuid, text, text, text, text) FROM PUBLIC;
DO $do$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE 'REVOKE ALL ON FUNCTION public.send_letter(uuid, uuid, text, uuid, text, text, text, text) FROM anon'; END IF;
END $do$;
GRANT EXECUTE ON FUNCTION public.send_letter(uuid, uuid, text, uuid, text, text, text, text) TO authenticated;
