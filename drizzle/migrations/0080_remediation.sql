-- Remediation programmes (upgrade 25). When a root cause has harmed customers, the firm puts things right
-- for everyone affected, not only those who complained (DISP 1.3.3R; FCA finalised guidance "Good and poor
-- practice on identifying and rectifying harm", 16 Mar 2026: identify other affected customers (2.10, 3.9),
-- governing-body oversight of scope, approach and communications (2.19–2.20), decide whether to tell the
-- FCA (2.21–2.22), reasonable steps to reach customers and try other channels (3.12, 4.7), records of who was
-- excluded and why and of the amount paid to each customer (5.2–5.3)). Safe to re-run.

CREATE TABLE IF NOT EXISTS public.remediation_programmes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organisations(id),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 3 AND 200),
  cause text NOT NULL CHECK (length(btrim(cause)) BETWEEN 10 AND 4000),
  scope text CHECK (scope IS NULL OR length(scope) <= 4000),
  approach text NOT NULL DEFAULT 'opt_out' CHECK (approach IN ('opt_in', 'opt_out')),
  approval_note text CHECK (approval_note IS NULL OR length(btrim(approval_note)) BETWEEN 10 AND 2000),
  approved_by uuid, approved_at timestamptz,
  regulator_notice text NOT NULL DEFAULT 'undecided' CHECK (regulator_notice IN ('undecided', 'not_needed', 'notified')),
  regulator_note text CHECK (regulator_note IS NULL OR length(regulator_note) <= 2000),
  status text NOT NULL DEFAULT 'planning' CHECK (status IN ('planning', 'in_progress', 'complete')),
  systemic_alert_id uuid REFERENCES public.systemic_alerts(id),
  created_by uuid DEFAULT auth.uid(), created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz,
  CHECK ((approved_at IS NULL) = (approval_note IS NULL))
);
CREATE INDEX IF NOT EXISTS remediation_programmes_org ON public.remediation_programmes (org_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.remediation_customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organisations(id),
  programme_id uuid NOT NULL REFERENCES public.remediation_programmes(id),
  complaint_id uuid REFERENCES public.complaints(id),
  customer_name text NOT NULL CHECK (length(btrim(customer_name)) BETWEEN 1 AND 200),
  customer_ref text CHECK (customer_ref IS NULL OR length(customer_ref) <= 100),
  complained boolean NOT NULL DEFAULT false,
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  amount_owed numeric(12,2) NOT NULL DEFAULT 0 CHECK (amount_owed >= 0),
  status text NOT NULL DEFAULT 'identified' CHECK (status IN ('identified', 'contacted', 'paid', 'excluded', 'unable_to_contact')),
  contact_attempts integer NOT NULL DEFAULT 0 CHECK (contact_attempts BETWEEN 0 AND 50),
  amount_paid numeric(12,2) CHECK (amount_paid IS NULL OR amount_paid >= 0),
  paid_at date,
  note text CHECK (note IS NULL OR length(note) <= 2000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'paid' OR (amount_paid IS NOT NULL AND paid_at IS NOT NULL)),
  CHECK (status <> 'excluded' OR length(btrim(coalesce(note, ''))) >= 10),
  CHECK (status <> 'unable_to_contact' OR (contact_attempts >= 2 AND length(btrim(coalesce(note, ''))) >= 10))
);
CREATE INDEX IF NOT EXISTS remediation_customers_programme ON public.remediation_customers (programme_id);
CREATE UNIQUE INDEX IF NOT EXISTS remediation_customers_one_complaint ON public.remediation_customers (programme_id, complaint_id) WHERE complaint_id IS NOT NULL;

-- Rules a client cannot get around.
CREATE OR REPLACE FUNCTION public.remediation_programme_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.org_id <> OLD.org_id OR NEW.created_by IS DISTINCT FROM OLD.created_by OR NEW.created_at <> OLD.created_at OR NEW.systemic_alert_id IS DISTINCT FROM OLD.systemic_alert_id THEN RAISE EXCEPTION 'These programme details cannot change'; END IF;
    IF OLD.status = 'complete' THEN RAISE EXCEPTION 'A completed programme cannot be changed'; END IF;
    IF OLD.approved_at IS NOT NULL AND (NEW.approved_at IS DISTINCT FROM OLD.approved_at OR NEW.approval_note IS DISTINCT FROM OLD.approval_note OR NEW.approved_by IS DISTINCT FROM OLD.approved_by) THEN RAISE EXCEPTION 'The approval cannot be changed'; END IF;
    IF NEW.approved_at IS NOT NULL AND OLD.approved_at IS NULL THEN NEW.approved_by := auth.uid(); NEW.approved_at := now(); END IF;
  ELSE
    NEW.created_by := coalesce(auth.uid(), NEW.created_by);
    IF NEW.status <> 'planning' OR NEW.approved_at IS NOT NULL THEN RAISE EXCEPTION 'A new programme starts in planning, before approval'; END IF;
    IF NEW.systemic_alert_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.systemic_alerts a WHERE a.id = NEW.systemic_alert_id AND a.org_id = NEW.org_id) THEN RAISE EXCEPTION 'Unknown alert'; END IF;
  END IF;
  IF NEW.status IN ('in_progress', 'complete') AND NEW.approved_at IS NULL THEN RAISE EXCEPTION 'Record the approval of the scope and approach before starting'; END IF;
  IF NEW.status = 'complete' THEN
    IF NEW.regulator_notice = 'undecided' THEN RAISE EXCEPTION 'Record whether the FCA (or your regulator) was told before completing'; END IF;
    IF EXISTS (SELECT 1 FROM public.remediation_customers c WHERE c.programme_id = NEW.id AND c.status IN ('identified', 'contacted')) THEN RAISE EXCEPTION 'Every customer must be paid, excluded with a reason, or recorded as unable to contact'; END IF;
    NEW.completed_at := now();
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS remediation_programme_guard ON public.remediation_programmes;
CREATE TRIGGER remediation_programme_guard BEFORE INSERT OR UPDATE ON public.remediation_programmes FOR EACH ROW EXECUTE FUNCTION public.remediation_programme_guard();

CREATE OR REPLACE FUNCTION public.remediation_customer_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE p public.remediation_programmes;
BEGIN
  SELECT * INTO p FROM public.remediation_programmes WHERE id = NEW.programme_id;
  IF p.id IS NULL OR p.org_id <> NEW.org_id THEN RAISE EXCEPTION 'Unknown programme'; END IF;
  IF p.status = 'complete' THEN RAISE EXCEPTION 'A completed programme cannot be changed'; END IF;
  IF TG_OP = 'UPDATE' AND (NEW.programme_id <> OLD.programme_id OR NEW.org_id <> OLD.org_id OR NEW.complaint_id IS DISTINCT FROM OLD.complaint_id OR NEW.complained <> OLD.complained) THEN RAISE EXCEPTION 'These customer details cannot change'; END IF;
  IF NEW.complaint_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.complaints x WHERE x.id = NEW.complaint_id AND x.org_id = NEW.org_id) THEN RAISE EXCEPTION 'Unknown complaint'; END IF;
    NEW.complained := true;
  END IF;
  IF NEW.status IN ('contacted', 'paid') AND p.status = 'planning' THEN RAISE EXCEPTION 'Start the programme (after approval) before contacting or paying customers'; END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS remediation_customer_guard ON public.remediation_customers;
CREATE TRIGGER remediation_customer_guard BEFORE INSERT OR UPDATE ON public.remediation_customers FOR EACH ROW EXECUTE FUNCTION public.remediation_customer_guard();

-- Access: members read; Team Leads and Org Admins write; nothing is deleted.
DO $do$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['remediation_programmes', 'remediation_customers'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS audit_capture ON public.%I', t);
    EXECUTE format('CREATE TRIGGER audit_capture AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.audit_capture()', t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', t);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE format('REVOKE ALL ON public.%I FROM anon', t); END IF;
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON public.%I TO authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_read', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.is_org_member(org_id))', t || '_read', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_insert', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (public.has_org_role(org_id, ARRAY[''org_admin'',''complaints_manager'']::public.app_role[]))', t || '_insert', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_update', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (public.has_org_role(org_id, ARRAY[''org_admin'',''complaints_manager'']::public.app_role[])) WITH CHECK (public.has_org_role(org_id, ARRAY[''org_admin'',''complaints_manager'']::public.app_role[]))', t || '_update', t);
  END LOOP;
END $do$;

-- Start a programme from a reviewed systemic-issue alert, with the complaints behind it as customers.
CREATE OR REPLACE FUNCTION public.remediation_from_alert(_org uuid, _alert uuid, _title text, _cause text, _currency text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.systemic_alerts; pid uuid;
BEGIN
  IF NOT public.has_org_role(_org, ARRAY['org_admin','complaints_manager']::public.app_role[]) THEN RAISE EXCEPTION 'Only Team Leads and Org Admins can start remediation'; END IF;
  SELECT * INTO a FROM public.systemic_alerts WHERE id = _alert AND org_id = _org;
  IF a.id IS NULL THEN RAISE EXCEPTION 'Unknown alert'; END IF;
  IF a.decision IS DISTINCT FROM 'remedy' THEN RAISE EXCEPTION 'Only alerts reviewed as systemic can start remediation'; END IF;
  IF EXISTS (SELECT 1 FROM public.remediation_programmes WHERE systemic_alert_id = _alert) THEN RAISE EXCEPTION 'A remediation programme already exists for this alert'; END IF;
  INSERT INTO public.remediation_programmes(org_id, title, cause, systemic_alert_id) VALUES (_org, _title, _cause, _alert) RETURNING id INTO pid;
  INSERT INTO public.remediation_customers(org_id, programme_id, complaint_id, customer_name, customer_ref, currency, note)
  SELECT _org, pid, c.id, coalesce(c.complainant_name, 'Customer ' || c.reference), c.customer_ref, upper(_currency), 'From complaint ' || c.reference
  FROM public.complaints c
  WHERE c.org_id = _org AND c.anonymised_at IS NULL
    AND ((a.signal = 'category' AND c.category::text = a.category AND c.product::text = a.product AND public.firm_date(_org, c.received_at) BETWEEN a.window_from AND a.window_to)
      OR (a.signal = 'root_cause' AND c.root_cause_category = a.root_cause AND public.firm_date(_org, c.closed_at) BETWEEN a.window_from AND a.window_to));
  RETURN pid;
END $$;
REVOKE ALL ON FUNCTION public.remediation_from_alert(uuid, uuid, text, text, text) FROM PUBLIC;
DO $do$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE 'REVOKE ALL ON FUNCTION public.remediation_from_alert(uuid, uuid, text, text, text) FROM anon'; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.remediation_from_alert(uuid, uuid, text, text, text) TO authenticated'; END IF;
END $do$;

-- Demo: a programme for duplicate direct debit collections, approved and under way.
DO $do$ DECLARE d text;
  anchor text := E'\n\n  PERFORM public.demo_seed_act_as(NULL);\n  UPDATE public.organisations SET qa_sample_pct = 10 WHERE id = o;';
  added text := $p$

  -- Remediation programme: duplicate direct debit collections.
  PERFORM public.demo_seed_act_as(mgr);
  INSERT INTO public.remediation_programmes(org_id, title, cause, scope, approach)
  VALUES (o, 'Duplicate direct debit collections (November)', 'A scheduler fault re-submitted some direct debit collections on 17 November, so customers were charged twice.',
    'Every customer with a direct debit collected twice by the same merchant between 1 and 30 November, whether or not they complained.', 'opt_out')
  RETURNING id INTO rc;
  UPDATE public.remediation_programmes SET approval_note = 'Scope, refund method and customer letter approved by the Risk Committee on 3 December.', approved_at = now() WHERE id = rc;
  UPDATE public.remediation_programmes SET status = 'in_progress' WHERE id = rc;
  INSERT INTO public.remediation_customers(org_id, programme_id, complaint_id, customer_name, customer_ref, currency, amount_owed, status, contact_attempts, note)
  SELECT o, rc, x.id, x.complainant_name, x.customer_ref, 'EUR', 39.99, 'contacted', 1, 'Complained; refund agreed by phone.' FROM public.complaints x WHERE x.org_id = o AND x.complainant_name = 'Ciarán Doyle';
  INSERT INTO public.remediation_customers(org_id, programme_id, customer_name, customer_ref, currency, amount_owed, status, contact_attempts, amount_paid, paid_at, note) VALUES
    (o, rc, 'Gráinne Murphy', 'CUS-51002', 'EUR', 24.50, 'paid', 1, 24.50, current_date - 2, 'Refunded to the wallet with 8% interest added separately.'),
    (o, rc, 'Declan Burke', 'CUS-51007', 'EUR', 64.00, 'identified', 0, NULL, NULL, NULL),
    (o, rc, 'Aisling Ryan', 'CUS-51011', 'EUR', 12.99, 'unable_to_contact', 3, NULL, NULL, 'Email bounced twice, letter returned; account closed in October. Refund held for her.');$p$;
BEGIN
  d := pg_get_functiondef('public.demo_seed()'::regprocedure);
  IF position('Remediation programme: duplicate direct debit' in d) > 0 THEN RETURN; END IF;
  IF position(anchor in d) = 0 THEN RAISE EXCEPTION 'demo_seed: expected text not found'; END IF;
  EXECUTE replace(d, anchor, added || anchor);
END $do$;
