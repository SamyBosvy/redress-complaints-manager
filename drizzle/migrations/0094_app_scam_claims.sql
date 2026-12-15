-- UK authorised push payment (APP) scam reimbursement claims (PSR Specific Requirement 1 / Specific Direction 19,
-- from 7 Oct 2024; the FCA takes over the PSR's functions). A claim is not the same as a complaint: the sending
-- firm must decide and reimburse within 5 business days of the claim, or within 35 business days if it stops the
-- clock to gather information; the maximum is £85,000 per claim; an excess of up to £100 may be deducted, never
-- for vulnerable customers; the receiving firm pays half of what was reimbursed. Claims more than 13 months after
-- the last scam payment are out of scope, and the consumer standard of caution (gross negligence) exception never
-- applies to vulnerable customers. One claim per complaint; UK complaints only; nothing is deleted.
CREATE TABLE IF NOT EXISTS public.app_scam_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organisations(id),
  complaint_id uuid NOT NULL UNIQUE REFERENCES public.complaints(id),
  claimed_on date NOT NULL,
  last_payment_on date NOT NULL,
  amount_lost numeric(12,2) NOT NULL CHECK (amount_lost > 0),
  payments integer NOT NULL DEFAULT 1 CHECK (payments BETWEEN 1 AND 500),
  receiving_psp text CHECK (receiving_psp IS NULL OR length(btrim(receiving_psp)) BETWEEN 2 AND 200),
  due_on date,
  final_due date,
  clock_stopped boolean NOT NULL DEFAULT false,
  stop_reason text CHECK (stop_reason IS NULL OR length(btrim(stop_reason)) BETWEEN 10 AND 1000),
  decision text NOT NULL DEFAULT 'pending' CHECK (decision IN ('pending', 'reimbursed', 'rejected')),
  decided_on date,
  excess numeric(6,2) NOT NULL DEFAULT 0 CHECK (excess BETWEEN 0 AND 100),
  reimbursed_amount numeric(12,2),
  reject_reason text CHECK (reject_reason IS NULL OR reject_reason IN ('gross_negligence', 'first_party_fraud', 'out_of_scope', 'late_claim', 'other')),
  reject_note text CHECK (reject_note IS NULL OR length(btrim(reject_note)) BETWEEN 20 AND 2000),
  contribution_due numeric(12,2),
  contribution_received_on date,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS app_scam_claims_org ON public.app_scam_claims (org_id, decision);

CREATE OR REPLACE FUNCTION public.app_scam_claim_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.complaints; today date;
BEGIN
  SELECT * INTO c FROM public.complaints WHERE id = NEW.complaint_id AND org_id = NEW.org_id;
  IF c.id IS NULL THEN RAISE EXCEPTION 'Complaint unavailable'; END IF;
  IF c.anonymised_at IS NOT NULL OR c.privacy_processing OR c.status = 'closed' THEN RAISE EXCEPTION 'This complaint is read-only'; END IF;
  IF c.country_code IS DISTINCT FROM 'GB' THEN RAISE EXCEPTION 'APP scam reimbursement claims apply to UK customers only'; END IF;
  today := public.firm_date(NEW.org_id, now());
  IF TG_OP = 'UPDATE' THEN
    IF NEW.org_id <> OLD.org_id OR NEW.complaint_id <> OLD.complaint_id OR NEW.created_by IS DISTINCT FROM OLD.created_by OR NEW.created_at <> OLD.created_at THEN RAISE EXCEPTION 'These claim details cannot change'; END IF;
    IF OLD.decision <> 'pending' AND (NEW.decision, NEW.decided_on, NEW.claimed_on, NEW.amount_lost, NEW.excess, NEW.reject_reason, NEW.reject_note) IS DISTINCT FROM (OLD.decision, OLD.decided_on, OLD.claimed_on, OLD.amount_lost, OLD.excess, OLD.reject_reason, OLD.reject_note) THEN
      RAISE EXCEPTION 'The decision has been recorded; only the receiving firm''s contribution can still be updated';
    END IF;
  ELSE
    NEW.created_by := auth.uid(); NEW.created_at := now();
  END IF;
  IF NEW.claimed_on > today THEN RAISE EXCEPTION 'The claim date cannot be in the future'; END IF;
  IF NEW.last_payment_on > NEW.claimed_on THEN RAISE EXCEPTION 'The last scam payment must be on or before the claim date'; END IF;
  NEW.due_on := public.add_business_days(NEW.org_id, 'GB', NEW.claimed_on, 5);
  NEW.final_due := public.add_business_days(NEW.org_id, 'GB', NEW.claimed_on, 35);
  IF NEW.clock_stopped AND NEW.stop_reason IS NULL THEN RAISE EXCEPTION 'Say why the clock was stopped (what information is being gathered)'; END IF;
  IF NOT NEW.clock_stopped THEN NEW.stop_reason := NULL; END IF;
  IF NEW.decision = 'pending' THEN
    NEW.decided_on := NULL; NEW.reimbursed_amount := NULL; NEW.reject_reason := NULL; NEW.reject_note := NULL; NEW.contribution_due := NULL; NEW.contribution_received_on := NULL;
  ELSE
    IF NEW.decided_on IS NULL OR NEW.decided_on < NEW.claimed_on OR NEW.decided_on > today THEN RAISE EXCEPTION 'The decision date must be between the claim date and today'; END IF;
    IF NEW.decided_on > NEW.due_on AND NOT NEW.clock_stopped THEN RAISE EXCEPTION 'A decision after 5 business days needs the clock to have been stopped, with the reason'; END IF;
  END IF;
  IF c.vulnerable AND NEW.excess > 0 THEN RAISE EXCEPTION 'No excess can be deducted for a vulnerable customer'; END IF;
  IF NEW.decision = 'reimbursed' THEN
    NEW.reject_reason := NULL; NEW.reject_note := NULL;
    NEW.reimbursed_amount := greatest(0, least(NEW.amount_lost, 85000) - NEW.excess);
    NEW.contribution_due := round(NEW.reimbursed_amount / 2, 2);
  ELSIF NEW.decision = 'rejected' THEN
    IF NEW.reject_reason IS NULL OR NEW.reject_note IS NULL THEN RAISE EXCEPTION 'Give the reason for refusing and explain it (at least 20 characters)'; END IF;
    IF NEW.reject_reason = 'gross_negligence' AND c.vulnerable THEN RAISE EXCEPTION 'The gross negligence exception does not apply to vulnerable customers'; END IF;
    IF NEW.reject_reason = 'late_claim' AND NEW.claimed_on <= (NEW.last_payment_on + interval '13 months')::date THEN RAISE EXCEPTION 'The claim was made within 13 months of the last scam payment'; END IF;
    NEW.reimbursed_amount := 0; NEW.contribution_due := NULL; NEW.contribution_received_on := NULL;
  END IF;
  IF NEW.contribution_received_on IS NOT NULL AND (NEW.decided_on IS NULL OR NEW.contribution_received_on < NEW.decided_on OR NEW.contribution_received_on > today) THEN
    RAISE EXCEPTION 'The contribution date must be between the decision and today';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS app_scam_claim_guard ON public.app_scam_claims;
CREATE TRIGGER app_scam_claim_guard BEFORE INSERT OR UPDATE ON public.app_scam_claims FOR EACH ROW EXECUTE FUNCTION public.app_scam_claim_guard();
REVOKE ALL ON FUNCTION public.app_scam_claim_guard() FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.app_scam_claim_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.decision IS DISTINCT FROM OLD.decision OR NEW.clock_stopped IS DISTINCT FROM OLD.clock_stopped THEN
    INSERT INTO public.complaint_events(org_id, complaint_id, actor, kind, detail)
    VALUES (NEW.org_id, NEW.complaint_id, auth.uid(), 'app_claim', jsonb_build_object('text',
      CASE WHEN TG_OP = 'INSERT' THEN 'APP scam reimbursement claim recorded (decision due ' || to_char(NEW.due_on, 'DD Mon YYYY') || ')'
           WHEN NEW.decision = 'reimbursed' THEN 'APP scam claim reimbursed: GBP ' || to_char(NEW.reimbursed_amount, 'FM999,990.00')
           WHEN NEW.decision = 'rejected' THEN 'APP scam claim refused (' || replace(NEW.reject_reason, '_', ' ') || ')'
           ELSE 'APP scam claim: clock stopped to gather information (outcome due by ' || to_char(NEW.final_due, 'DD Mon YYYY') || ')' END));
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS app_scam_claim_event ON public.app_scam_claims;
CREATE TRIGGER app_scam_claim_event AFTER INSERT OR UPDATE ON public.app_scam_claims FOR EACH ROW EXECUTE FUNCTION public.app_scam_claim_event();
REVOKE ALL ON FUNCTION public.app_scam_claim_event() FROM PUBLIC;

DROP TRIGGER IF EXISTS audit_capture ON public.app_scam_claims;
CREATE TRIGGER audit_capture AFTER INSERT OR UPDATE OR DELETE ON public.app_scam_claims FOR EACH ROW EXECUTE FUNCTION public.audit_capture();
ALTER TABLE public.app_scam_claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_scam_claims FROM PUBLIC;
DO $do$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN REVOKE ALL ON public.app_scam_claims FROM anon; END IF; END $do$;
GRANT SELECT, INSERT, UPDATE ON public.app_scam_claims TO authenticated;
DROP POLICY IF EXISTS app_scam_claims_read ON public.app_scam_claims;
CREATE POLICY app_scam_claims_read ON public.app_scam_claims FOR SELECT TO authenticated USING (public.is_org_member(org_id));
DROP POLICY IF EXISTS app_scam_claims_insert ON public.app_scam_claims;
CREATE POLICY app_scam_claims_insert ON public.app_scam_claims FOR INSERT TO authenticated WITH CHECK (
  public.has_org_role(org_id, ARRAY['org_admin','complaints_manager']::public.app_role[])
  OR (public.has_org_role(org_id, ARRAY['agent']::public.app_role[]) AND EXISTS (SELECT 1 FROM public.complaints x WHERE x.id = complaint_id AND x.org_id = app_scam_claims.org_id AND x.assigned_to = auth.uid())));
DROP POLICY IF EXISTS app_scam_claims_update ON public.app_scam_claims;
CREATE POLICY app_scam_claims_update ON public.app_scam_claims FOR UPDATE TO authenticated USING (
  public.has_org_role(org_id, ARRAY['org_admin','complaints_manager']::public.app_role[])
  OR (public.has_org_role(org_id, ARRAY['agent']::public.app_role[]) AND EXISTS (SELECT 1 FROM public.complaints x WHERE x.id = complaint_id AND x.org_id = app_scam_claims.org_id AND x.assigned_to = auth.uid())))
  WITH CHECK (
  public.has_org_role(org_id, ARRAY['org_admin','complaints_manager']::public.app_role[])
  OR (public.has_org_role(org_id, ARRAY['agent']::public.app_role[]) AND EXISTS (SELECT 1 FROM public.complaints x WHERE x.id = complaint_id AND x.org_id = app_scam_claims.org_id AND x.assigned_to = auth.uid())));
DROP POLICY IF EXISTS case_restriction ON public.app_scam_claims;
CREATE POLICY case_restriction ON public.app_scam_claims AS RESTRICTIVE FOR ALL TO authenticated USING (public.can_view_case(org_id, complaint_id));

-- Demo: Emily Carter (vulnerable, fooled into a "safe account" transfer) — clock stopped, reimbursed in full
-- with no excess, the receiving firm's half still outstanding.
DO $do$ DECLARE d text;
  anchor text := E'\n\n  PERFORM public.demo_seed_act_as(NULL);\n  UPDATE public.organisations SET qa_sample_pct = 10 WHERE id = o;';
  added text := $p$

  -- APP scam claim (0094).
  PERFORM public.demo_seed_act_as(mgr);
  INSERT INTO public.app_scam_claims(org_id, complaint_id, claimed_on, last_payment_on, amount_lost, payments, receiving_psp, clock_stopped, stop_reason)
  SELECT o, x.id, public.firm_date(o, x.received_at) - 20, public.firm_date(o, x.received_at) - 21, 4800.00, 2, 'Brightline Bank plc', true,
    'Waiting for the receiving bank''s account information and the customer''s call recording to assess her vulnerability.'
  FROM public.complaints x WHERE x.org_id = o AND x.complainant_name = 'Emily Carter';
  UPDATE public.app_scam_claims a SET decision = 'reimbursed', decided_on = public.add_business_days(o, 'GB', a.claimed_on, 18)
  FROM public.complaints x WHERE a.complaint_id = x.id AND x.org_id = o AND x.complainant_name = 'Emily Carter';
  UPDATE public.complaint_events e SET created_at = ((CASE WHEN e.detail->>'text' LIKE '%reimbursed%' THEN a.decided_on ELSE a.claimed_on END) + time '11:00') AT TIME ZONE 'Europe/London'
    FROM public.app_scam_claims a WHERE e.complaint_id = a.complaint_id AND e.kind = 'app_claim' AND e.org_id = o AND e.created_at = now();$p$;
BEGIN
  d := pg_get_functiondef('public.demo_seed()'::regprocedure);
  IF position('APP scam claim (0094)' in d) > 0 THEN RETURN; END IF;
  IF position(anchor in d) = 0 THEN RAISE EXCEPTION 'demo_seed: expected text not found'; END IF;
  EXECUTE replace(d, anchor, added || anchor);
END $do$;

-- The current demo firm gets the same claim (the next daily reset seeds it the same way).
DO $do$ DECLARE o uuid; BEGIN
  SELECT org_id INTO o FROM public.demo_state;
  IF o IS NULL OR EXISTS (SELECT 1 FROM public.app_scam_claims WHERE org_id = o) THEN RETURN; END IF;
  INSERT INTO public.app_scam_claims(org_id, complaint_id, claimed_on, last_payment_on, amount_lost, payments, receiving_psp, clock_stopped, stop_reason)
  SELECT o, x.id, public.firm_date(o, x.received_at) - 20, public.firm_date(o, x.received_at) - 21, 4800.00, 2, 'Brightline Bank plc', true,
    'Waiting for the receiving bank''s account information and the customer''s call recording to assess her vulnerability.'
  FROM public.complaints x WHERE x.org_id = o AND x.complainant_name = 'Emily Carter';
  UPDATE public.app_scam_claims a SET decision = 'reimbursed', decided_on = public.add_business_days(o, 'GB', a.claimed_on, 18)
  FROM public.complaints x WHERE a.complaint_id = x.id AND x.org_id = o AND x.complainant_name = 'Emily Carter';
  UPDATE public.complaint_events e SET created_at = ((CASE WHEN e.detail->>'text' LIKE '%reimbursed%' THEN a.decided_on ELSE a.claimed_on END) + time '11:00') AT TIME ZONE 'Europe/London'
    FROM public.app_scam_claims a WHERE e.complaint_id = a.complaint_id AND e.kind = 'app_claim' AND e.org_id = o AND e.created_at = now();
END $do$;
