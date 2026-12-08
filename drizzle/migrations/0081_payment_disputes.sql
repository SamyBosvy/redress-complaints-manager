-- Payment disputes linked to complaints (upgrade 26). Safe to re-run.
--   kind 'unauthorised': PSD2 art. 73(1) / UK PSRs 2017 reg. 76(2): refund an unauthorised payment
--   immediately and at the latest by the end of the following business day after noting or being notified
--   of it. The only exception: reasonable grounds to suspect fraud by the payer, communicated in writing to
--   the national authority (UK: notified under POCA s.333A(2)). CJEU C-70/25 (Oct 2026) confirmed gross
--   negligence is not a reason to refuse the immediate refund. refund_due = add_business_days(notified, 1)
--   on the complaint country's calendar; withholding needs the grounds, who was told and when.
--   kind 'chargeback': a card-scheme dispute (scheme, reference, reason code, scheme deadline as given by the
--   scheme, status open → won / lost / withdrawn). Scheme time limits are entered, never computed.
--   One unauthorised record per complaint; any number of chargebacks. Changes add a timeline event.

CREATE TABLE IF NOT EXISTS public.payment_disputes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organisations(id),
  complaint_id uuid NOT NULL REFERENCES public.complaints(id),
  kind text NOT NULL CHECK (kind IN ('unauthorised', 'chargeback')),
  currency text CHECK (currency IS NULL OR currency ~ '^[A-Z]{3}$'),
  amount numeric(12,2) CHECK (amount IS NULL OR amount >= 0),
  transaction_date date,
  -- unauthorised refunds
  notified_on date, refund_due date, refunded_on date, refund_amount numeric(12,2) CHECK (refund_amount IS NULL OR refund_amount >= 0),
  withheld boolean NOT NULL DEFAULT false, withheld_grounds text, reported_to text, reported_on date,
  -- chargebacks
  scheme text CHECK (scheme IS NULL OR scheme IN ('visa', 'mastercard', 'amex', 'other')),
  dispute_ref text CHECK (dispute_ref IS NULL OR length(dispute_ref) <= 100),
  reason_code text CHECK (reason_code IS NULL OR length(reason_code) <= 50),
  raised_on date, scheme_deadline date,
  status text CHECK (status IS NULL OR status IN ('open', 'won', 'lost', 'withdrawn')),
  outcome_on date,
  note text CHECK (note IS NULL OR length(note) <= 2000),
  created_by uuid DEFAULT auth.uid(), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (kind <> 'unauthorised' OR (notified_on IS NOT NULL AND scheme IS NULL AND status IS NULL)),
  CHECK (kind <> 'unauthorised' OR refunded_on IS NULL OR refunded_on >= notified_on),
  CHECK (NOT withheld OR (kind = 'unauthorised' AND refunded_on IS NULL AND length(btrim(coalesce(withheld_grounds, ''))) >= 20 AND length(btrim(coalesce(reported_to, ''))) >= 2 AND reported_on IS NOT NULL)),
  CHECK (kind <> 'chargeback' OR (scheme IS NOT NULL AND status IS NOT NULL AND raised_on IS NOT NULL AND notified_on IS NULL AND NOT withheld)),
  CHECK (kind <> 'chargeback' OR (status = 'open') = (outcome_on IS NULL))
);
CREATE INDEX IF NOT EXISTS payment_disputes_case ON public.payment_disputes (org_id, complaint_id);
CREATE UNIQUE INDEX IF NOT EXISTS payment_disputes_one_unauthorised ON public.payment_disputes (complaint_id) WHERE kind = 'unauthorised';

CREATE OR REPLACE FUNCTION public.payment_dispute_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.complaints;
BEGIN
  SELECT * INTO c FROM public.complaints WHERE id = NEW.complaint_id AND org_id = NEW.org_id;
  IF c.id IS NULL THEN RAISE EXCEPTION 'Complaint unavailable'; END IF;
  IF c.anonymised_at IS NOT NULL OR c.privacy_processing OR c.status = 'closed' THEN RAISE EXCEPTION 'This complaint is read-only'; END IF;
  IF TG_OP = 'UPDATE' AND (NEW.org_id <> OLD.org_id OR NEW.complaint_id <> OLD.complaint_id OR NEW.kind <> OLD.kind OR NEW.created_by IS DISTINCT FROM OLD.created_by OR NEW.created_at <> OLD.created_at) THEN RAISE EXCEPTION 'These dispute details cannot change'; END IF;
  IF TG_OP = 'UPDATE' AND OLD.kind = 'unauthorised' AND OLD.notified_on IS DISTINCT FROM NEW.notified_on AND (OLD.refunded_on IS NOT NULL OR OLD.withheld) THEN RAISE EXCEPTION 'The notification date cannot change after a refund or a fraud report is recorded'; END IF;
  IF NEW.kind = 'unauthorised' THEN NEW.refund_due := public.add_business_days(NEW.org_id, c.country_code, NEW.notified_on, 1); ELSE NEW.refund_due := NULL; END IF;
  IF TG_OP = 'INSERT' THEN NEW.created_by := coalesce(auth.uid(), NEW.created_by); END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS payment_dispute_guard ON public.payment_disputes;
CREATE TRIGGER payment_dispute_guard BEFORE INSERT OR UPDATE ON public.payment_disputes FOR EACH ROW EXECUTE FUNCTION public.payment_dispute_guard();

CREATE OR REPLACE FUNCTION public.payment_dispute_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.complaint_events(org_id, complaint_id, actor, kind, detail)
  VALUES (NEW.org_id, NEW.complaint_id, auth.uid(), 'payment_dispute', jsonb_build_object('dispute', NEW.kind, 'change', lower(TG_OP),
    'state', CASE WHEN NEW.kind = 'chargeback' THEN NEW.status WHEN NEW.withheld THEN 'withheld' WHEN NEW.refunded_on IS NOT NULL THEN 'refunded' ELSE 'refund_due' END,
    'scheme', NEW.scheme, 'refund_due', NEW.refund_due, 'refunded_on', NEW.refunded_on));
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS payment_dispute_event ON public.payment_disputes;
CREATE TRIGGER payment_dispute_event AFTER INSERT OR UPDATE ON public.payment_disputes FOR EACH ROW EXECUTE FUNCTION public.payment_dispute_event();

-- Access: members read; the assigned handler, Team Leads and Org Admins record; nothing is deleted.
DROP TRIGGER IF EXISTS audit_capture ON public.payment_disputes;
CREATE TRIGGER audit_capture AFTER INSERT OR UPDATE OR DELETE ON public.payment_disputes FOR EACH ROW EXECUTE FUNCTION public.audit_capture();
ALTER TABLE public.payment_disputes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.payment_disputes FROM PUBLIC;
DO $do$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE 'REVOKE ALL ON public.payment_disputes FROM anon'; END IF;
END $do$;
GRANT SELECT, INSERT, UPDATE ON public.payment_disputes TO authenticated;
DROP POLICY IF EXISTS payment_disputes_read ON public.payment_disputes;
CREATE POLICY payment_disputes_read ON public.payment_disputes FOR SELECT TO authenticated USING (public.is_org_member(org_id));
DROP POLICY IF EXISTS payment_disputes_write ON public.payment_disputes;
DROP POLICY IF EXISTS payment_disputes_insert ON public.payment_disputes;
DROP POLICY IF EXISTS payment_disputes_update ON public.payment_disputes;
CREATE POLICY payment_disputes_insert ON public.payment_disputes FOR INSERT TO authenticated WITH CHECK (
  public.has_org_role(org_id, ARRAY['org_admin','complaints_manager']::public.app_role[])
  OR (public.has_org_role(org_id, ARRAY['agent']::public.app_role[]) AND EXISTS (SELECT 1 FROM public.complaints x WHERE x.id = complaint_id AND x.org_id = payment_disputes.org_id AND x.assigned_to = auth.uid())));
CREATE POLICY payment_disputes_update ON public.payment_disputes FOR UPDATE TO authenticated USING (
  public.has_org_role(org_id, ARRAY['org_admin','complaints_manager']::public.app_role[])
  OR (public.has_org_role(org_id, ARRAY['agent']::public.app_role[]) AND EXISTS (SELECT 1 FROM public.complaints x WHERE x.id = complaint_id AND x.org_id = payment_disputes.org_id AND x.assigned_to = auth.uid())))
  WITH CHECK (
  public.has_org_role(org_id, ARRAY['org_admin','complaints_manager']::public.app_role[])
  OR (public.has_org_role(org_id, ARRAY['agent']::public.app_role[]) AND EXISTS (SELECT 1 FROM public.complaints x WHERE x.id = complaint_id AND x.org_id = payment_disputes.org_id AND x.assigned_to = auth.uid())));

-- Demo: one refund on time, one overdue, one withheld for suspected fraud, two chargebacks.
DO $do$ DECLARE d text;
  anchor text := E'\n\n  PERFORM public.demo_seed_act_as(NULL);\n  UPDATE public.organisations SET qa_sample_pct = 10 WHERE id = o;';
  added text := $p$

  -- Payment disputes: unauthorised refunds (PSD2 art. 73) and chargebacks.
  PERFORM public.demo_seed_act_as(mgr);
  INSERT INTO public.payment_disputes(org_id, complaint_id, kind, currency, amount, transaction_date, notified_on, refunded_on, refund_amount, note)
  SELECT o, x.id, 'unauthorised', 'EUR', 245.00, public.firm_date(o, x.received_at) - 1, public.firm_date(o, x.received_at),
    public.add_business_days(o, x.country_code, public.firm_date(o, x.received_at), 1), 245.00, 'Card blocked and new card issued.'
  FROM public.complaints x WHERE x.org_id = o AND x.complainant_name = 'Orla Fitzgerald';
  INSERT INTO public.payment_disputes(org_id, complaint_id, kind, currency, amount, transaction_date, notified_on, note)
  SELECT o, x.id, 'unauthorised', 'PLN', 890.00, public.firm_date(o, x.received_at) - 3, public.firm_date(o, x.received_at), 'Three card payments he does not recognise.'
  FROM public.complaints x WHERE x.org_id = o AND x.complainant_name = 'Piotr Zieliński';
  INSERT INTO public.payment_disputes(org_id, complaint_id, kind, currency, amount, transaction_date, notified_on, withheld, withheld_grounds, reported_to, reported_on)
  SELECT o, x.id, 'unauthorised', 'EUR', 1500.00, public.firm_date(o, x.received_at) - 2, public.firm_date(o, x.received_at), true,
    'The transfer was made from the customer''s usual device and location after a password reset he confirmed by phone.', 'ACPR (written notice)', public.firm_date(o, x.received_at) + 1
  FROM public.complaints x WHERE x.org_id = o AND x.complainant_name = 'Antoine Dubois';
  INSERT INTO public.payment_disputes(org_id, complaint_id, kind, currency, amount, transaction_date, scheme, dispute_ref, reason_code, raised_on, scheme_deadline, status, outcome_on, note)
  SELECT o, x.id, 'chargeback', 'EUR', 129.90, public.firm_date(o, x.received_at) - 40, 'visa', 'VD-2026-118842', '13.1', public.firm_date(o, x.received_at) - 30, NULL, 'lost', public.firm_date(o, x.received_at) - 2,
    'Merchant sent tracking showing delivery; scheme found for the merchant.'
  FROM public.complaints x WHERE x.org_id = o AND x.complainant_name = 'Élodie Bernard';
  INSERT INTO public.payment_disputes(org_id, complaint_id, kind, currency, amount, transaction_date, scheme, dispute_ref, reason_code, raised_on, scheme_deadline, status, note)
  SELECT o, x.id, 'chargeback', 'EUR', 310.00, public.firm_date(o, x.received_at) - 20, 'mastercard', 'MC-55120931', '4853', public.firm_date(o, x.received_at) + 2, public.firm_date(o, now()) + 9, 'open',
    'Waiting for the merchant''s response.'
  FROM public.complaints x WHERE x.org_id = o AND x.complainant_name = 'Bram van Dijk';$p$;
BEGIN
  d := pg_get_functiondef('public.demo_seed()'::regprocedure);
  IF position('Payment disputes: unauthorised refunds' in d) > 0 THEN RETURN; END IF;
  IF position(anchor in d) = 0 THEN RAISE EXCEPTION 'demo_seed: expected text not found'; END IF;
  EXECUTE replace(d, anchor, added || anchor);
END $do$;
