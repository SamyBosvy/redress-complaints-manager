-- Customer portal (upgrade 24). A customer opens a private link (/status/<token>) to see where their
-- complaint stands, read the letters sent to them and send a message to the handler. No customer accounts.
-- Safe to re-run.
--   portal_links: one row per link a handler creates (create_portal_link); only the SHA-256 of the token is
--   stored, the token is returned once. Links last 12 months, can be revoked, and stop working when the case
--   is anonymised or claimed for privacy processing.
--   portal_view(_token) / portal_send_message(_token, _body): the only public entry points (anon). They
--   return the customer-safe view: reference, a plain status, dates, letters actually sent, the customer's
--   own messages. Never internal notes, QA, handlers or drafts.
--   portal_messages: customer messages (10–3000 characters, at most 5 per link per 24 hours, open
--   complaints only). Each one adds a timeline event (no text) and notifies the handler.

CREATE TABLE IF NOT EXISTS public.portal_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organisations(id),
  complaint_id uuid NOT NULL REFERENCES public.complaints(id),
  token_hash text NOT NULL UNIQUE,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '12 months',
  revoked_at timestamptz,
  last_used_at timestamptz
);
CREATE INDEX IF NOT EXISTS portal_links_case ON public.portal_links (org_id, complaint_id);

CREATE TABLE IF NOT EXISTS public.portal_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organisations(id),
  complaint_id uuid NOT NULL REFERENCES public.complaints(id),
  link_id uuid NOT NULL REFERENCES public.portal_links(id),
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 3000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS portal_messages_case ON public.portal_messages (org_id, complaint_id, created_at);

DO $do$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['portal_links', 'portal_messages'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS audit_capture ON public.%I', t);
    EXECUTE format('CREATE TRIGGER audit_capture AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.audit_capture()', t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', t);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE format('REVOKE ALL ON public.%I FROM anon', t); END IF;
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_read', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.is_org_member(org_id))', t || '_read', t);
  END LOOP;
END $do$;

-- Notification preference for the new kind.
ALTER TABLE public.notification_preferences DROP CONSTRAINT IF EXISTS notification_preferences_kind_check;
ALTER TABLE public.notification_preferences ADD CONSTRAINT notification_preferences_kind_check CHECK (kind IN ('mention','assigned','qa_pending','qa_returned','qa_sample','reopened','deadline_at_risk','deadline_overdue','reopen_requested','reopen_approved','reopen_rejected','systemic_issue','customer_message'));

-- Handlers (the assigned Complaints Manager), Team Leads and Org Admins create links. Returns the token once.
CREATE OR REPLACE FUNCTION public.create_portal_link(_org uuid, _case uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.complaints; tok text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
BEGIN
  SELECT * INTO c FROM public.complaints WHERE org_id = _org AND id = _case;
  IF c.id IS NULL THEN RAISE EXCEPTION 'Complaint unavailable'; END IF;
  IF NOT (public.has_org_role(_org, ARRAY['org_admin','complaints_manager']::public.app_role[]) OR (coalesce(c.assigned_to = auth.uid(), false) AND public.has_org_role(_org, ARRAY['agent']::public.app_role[]))) THEN
    RAISE EXCEPTION 'Only the handler, Team Leads and Org Admins can create customer links';
  END IF;
  IF c.anonymised_at IS NOT NULL OR c.privacy_processing THEN RAISE EXCEPTION 'This complaint is read-only'; END IF;
  INSERT INTO public.portal_links(org_id, complaint_id, token_hash) VALUES (_org, _case, encode(sha256(convert_to(tok, 'UTF8')), 'hex'));
  INSERT INTO public.complaint_events(org_id, complaint_id, actor, kind, detail) VALUES (_org, _case, auth.uid(), 'portal_link_created', '{}'::jsonb);
  RETURN tok;
END $$;

CREATE OR REPLACE FUNCTION public.revoke_portal_links(_org uuid, _case uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.complaints; n integer;
BEGIN
  SELECT * INTO c FROM public.complaints WHERE org_id = _org AND id = _case;
  IF c.id IS NULL THEN RAISE EXCEPTION 'Complaint unavailable'; END IF;
  IF NOT (public.has_org_role(_org, ARRAY['org_admin','complaints_manager']::public.app_role[]) OR (coalesce(c.assigned_to = auth.uid(), false) AND public.has_org_role(_org, ARRAY['agent']::public.app_role[]))) THEN
    RAISE EXCEPTION 'Only the handler, Team Leads and Org Admins can revoke customer links';
  END IF;
  UPDATE public.portal_links SET revoked_at = now() WHERE org_id = _org AND complaint_id = _case AND revoked_at IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n > 0 THEN INSERT INTO public.complaint_events(org_id, complaint_id, actor, kind, detail) VALUES (_org, _case, auth.uid(), 'portal_links_revoked', jsonb_build_object('links', n)); END IF;
  RETURN n;
END $$;

-- The live link behind a token, or nothing.
CREATE OR REPLACE FUNCTION public.portal_link_for(_token text)
RETURNS public.portal_links LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT l.* FROM public.portal_links l JOIN public.complaints c ON c.id = l.complaint_id AND c.org_id = l.org_id
  WHERE _token ~ '^[0-9a-f]{64}$' AND l.token_hash = encode(sha256(convert_to(_token, 'UTF8')), 'hex')
    AND l.revoked_at IS NULL AND l.expires_at > now() AND c.anonymised_at IS NULL AND NOT c.privacy_processing
$$;

CREATE OR REPLACE FUNCTION public.portal_view(_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE l public.portal_links; c public.complaints; o public.organisations; st text; open boolean;
BEGIN
  l := public.portal_link_for(_token);
  IF l.id IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO c FROM public.complaints WHERE id = l.complaint_id;
  SELECT * INTO o FROM public.organisations WHERE id = l.org_id;
  UPDATE public.portal_links SET last_used_at = now() WHERE id = l.id AND (last_used_at IS NULL OR last_used_at < now() - interval '1 hour');
  open := c.status::text IN ('received','acknowledged','under_investigation','holding_response_sent','pending_qa','reopened');
  st := CASE c.status::text WHEN 'received' THEN 'received' WHEN 'final_response_sent' THEN 'answered' WHEN 'closed' THEN 'closed' WHEN 'escalated_to_adr' THEN 'ombudsman' ELSE 'investigating' END;
  RETURN jsonb_build_object(
    'reference', c.reference, 'firm', o.legal_name, 'firm_email', o.complaints_email, 'procedure_url', o.complaints_procedure_url,
    'status', st, 'open', open, 'received', public.firm_date(c.org_id, c.received_at),
    'due', CASE WHEN open THEN CASE WHEN c.holding_sent_at IS NOT NULL THEN c.extended_due ELSE c.final_due END END,
    'demo', EXISTS (SELECT 1 FROM public.org_members m WHERE m.org_id = c.org_id AND public.is_demo_user(m.user_id)),
    'letters', coalesce((SELECT jsonb_agg(jsonb_build_object('kind', x.kind, 'subject', x.subject, 'body', x.body, 'sent_at', x.sent_at) ORDER BY x.sent_at)
      FROM public.letters x WHERE x.complaint_id = c.id AND x.org_id = c.org_id AND x.status = 'sent' AND x.sent_at IS NOT NULL), '[]'::jsonb),
    'messages', coalesce((SELECT jsonb_agg(jsonb_build_object('body', mm.body, 'sent_at', mm.created_at) ORDER BY mm.created_at)
      FROM public.portal_messages mm WHERE mm.complaint_id = c.id AND mm.org_id = c.org_id), '[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION public.portal_send_message(_token text, _body text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE l public.portal_links; c public.complaints; b text := btrim(coalesce(_body, '')); mid uuid;
BEGIN
  l := public.portal_link_for(_token);
  IF l.id IS NULL THEN RAISE EXCEPTION 'This link is not valid'; END IF;
  SELECT * INTO c FROM public.complaints WHERE id = l.complaint_id FOR UPDATE;
  IF c.status::text NOT IN ('received','acknowledged','under_investigation','holding_response_sent','pending_qa','reopened') THEN RAISE EXCEPTION 'This complaint is no longer open. Please contact the firm directly.'; END IF;
  IF length(b) NOT BETWEEN 10 AND 3000 THEN RAISE EXCEPTION 'Write between 10 and 3,000 characters'; END IF;
  IF (SELECT count(*) FROM public.portal_messages WHERE link_id = l.id AND created_at > now() - interval '24 hours') >= 5 THEN RAISE EXCEPTION 'You have sent 5 messages today. Please wait until tomorrow or contact the firm directly.'; END IF;
  INSERT INTO public.portal_messages(org_id, complaint_id, link_id, body) VALUES (c.org_id, c.id, l.id, b) RETURNING id INTO mid;
  INSERT INTO public.complaint_events(org_id, complaint_id, actor, kind, detail) VALUES (c.org_id, c.id, NULL, 'customer_message', jsonb_build_object('message_id', mid));
  IF c.assigned_to IS NOT NULL THEN
    INSERT INTO public.notifications(org_id, user_id, kind, title, complaint_id, dedupe_key)
    VALUES (c.org_id, c.assigned_to, 'customer_message', 'Customer message: ' || c.reference, c.id, 'customer_message:' || mid::text)
    ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;
  END IF;
END $$;

-- Anonymising a complaint erases the messages and kills its links.
CREATE OR REPLACE FUNCTION public.portal_erase_on_anonymise()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.portal_messages SET body = '[erased]' WHERE complaint_id = NEW.id AND body <> '[erased]';
  UPDATE public.portal_links SET revoked_at = coalesce(revoked_at, now()) WHERE complaint_id = NEW.id;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS complaints_portal_erase ON public.complaints;
CREATE TRIGGER complaints_portal_erase AFTER UPDATE OF anonymised_at ON public.complaints
  FOR EACH ROW WHEN (NEW.anonymised_at IS NOT NULL AND OLD.anonymised_at IS NULL) EXECUTE FUNCTION public.portal_erase_on_anonymise();

REVOKE ALL ON FUNCTION public.create_portal_link(uuid, uuid), public.revoke_portal_links(uuid, uuid), public.portal_link_for(text), public.portal_view(text), public.portal_send_message(text, text), public.portal_erase_on_anonymise() FROM PUBLIC;
DO $do$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.create_portal_link(uuid, uuid), public.revoke_portal_links(uuid, uuid), public.portal_link_for(text) FROM anon';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.portal_view(text), public.portal_send_message(text, text) TO anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.portal_link_for(text) FROM authenticated';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.create_portal_link(uuid, uuid), public.revoke_portal_links(uuid, uuid), public.portal_view(text), public.portal_send_message(text, text) TO authenticated';
  END IF;
END $do$;

-- Demo: Ciarán Doyle has a customer link and has sent his handler a message through it.
DO $do$ DECLARE d text;
  anchor text := E'\n\n  PERFORM public.demo_seed_act_as(NULL);\n  UPDATE public.organisations SET qa_sample_pct = 10 WHERE id = o;';
  added text := $p$

  -- Customer portal: a link and a customer message.
  PERFORM public.demo_seed_act_as(mgr);
  adr_text := public.create_portal_link(o, (SELECT x.id FROM public.complaints x WHERE x.org_id = o AND x.complainant_name = 'Ciarán Doyle'));
  PERFORM public.demo_seed_act_as(NULL);
  PERFORM public.portal_send_message(adr_text, 'My bank statement shows both collections, on 3 and 17 November, 39.99 EUR each. I can send you a copy if you need it.');$p$;
BEGIN
  d := pg_get_functiondef('public.demo_seed()'::regprocedure);
  IF position('Customer portal: a link and a customer message' in d) > 0 THEN RETURN; END IF;
  IF position(anchor in d) = 0 THEN RAISE EXCEPTION 'demo_seed: expected text not found'; END IF;
  EXECUTE replace(d, anchor, added || anchor);
END $do$;
