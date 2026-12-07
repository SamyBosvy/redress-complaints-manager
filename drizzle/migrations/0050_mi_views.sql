-- MI views: uphold rate, root causes and deadline breach rate by month, per firm.
-- security_invoker: each view runs with the caller's rights, so complaints/letters/root_causes RLS keeps firms isolated.
-- Months follow the firm's own time zone (organisations.time_zone); deadline months use the due date itself.

CREATE OR REPLACE VIEW public.mi_uphold_monthly WITH (security_invoker = true) AS
SELECT c.org_id,
       date_trunc('month', (c.closed_at AT TIME ZONE o.time_zone))::date AS month,
       count(*)::int AS decided,
       (count(*) FILTER (WHERE c.outcome = 'upheld'))::int AS upheld,
       (count(*) FILTER (WHERE c.outcome = 'partially_upheld'))::int AS partially_upheld,
       (count(*) FILTER (WHERE c.outcome = 'not_upheld'))::int AS not_upheld,
       round(100.0 * count(*) FILTER (WHERE c.outcome IN ('upheld', 'partially_upheld')) / nullif(count(*), 0), 1) AS uphold_rate_pct
FROM public.complaints c
JOIN public.organisations o ON o.id = c.org_id
WHERE c.closed_at IS NOT NULL AND c.outcome IS NOT NULL AND c.outcome <> 'withdrawn'
GROUP BY c.org_id, 2;

CREATE OR REPLACE VIEW public.mi_root_causes_monthly WITH (security_invoker = true) AS
SELECT c.org_id,
       date_trunc('month', (c.closed_at AT TIME ZONE o.time_zone))::date AS month,
       c.root_cause_id,
       coalesce(rc.name, 'Not recorded') AS root_cause,
       count(*)::int AS complaints,
       (count(*) FILTER (WHERE c.outcome IN ('upheld', 'partially_upheld')))::int AS upheld_or_partly
FROM public.complaints c
JOIN public.organisations o ON o.id = c.org_id
LEFT JOIN public.root_causes rc ON rc.id = c.root_cause_id AND rc.org_id = c.org_id
WHERE c.closed_at IS NOT NULL AND c.outcome IS DISTINCT FROM 'withdrawn'
GROUP BY c.org_id, 2, c.root_cause_id, 4;

-- Breach = final response sent after the deadline, or no final response and the deadline has passed.
-- Deadline in force = extended_due only once a holding response was sent (holding_sent_at), otherwise final_due.
-- extended_due is pre-computed for every complaint, so it must never be used on its own. Response = first final-response letter sent.
CREATE OR REPLACE VIEW public.mi_deadline_monthly WITH (security_invoker = true) AS
WITH final_letter AS (
  SELECT l.complaint_id, min(l.sent_at) AS sent_at
  FROM public.letters l
  WHERE l.kind IN ('final_upheld', 'final_partially_upheld', 'final_not_upheld')
    AND l.status = 'sent' AND l.sent_at IS NOT NULL
  GROUP BY l.complaint_id
), cases AS (
  SELECT c.org_id,
         CASE WHEN c.holding_sent_at IS NOT NULL THEN c.extended_due ELSE c.final_due END AS due,
         c.holding_sent_at IS NOT NULL AS extended,
         (f.sent_at AT TIME ZONE o.time_zone)::date AS responded_on,
         (now() AT TIME ZONE o.time_zone)::date AS today
  FROM public.complaints c
  JOIN public.organisations o ON o.id = c.org_id
  LEFT JOIN final_letter f ON f.complaint_id = c.id
  WHERE CASE WHEN c.holding_sent_at IS NOT NULL THEN c.extended_due ELSE c.final_due END IS NOT NULL
    AND c.outcome IS DISTINCT FROM 'withdrawn'
)
SELECT org_id,
       date_trunc('month', due)::date AS month,
       count(*)::int AS falling_due,
       (count(*) FILTER (WHERE responded_on <= due))::int AS on_time,
       (count(*) FILTER (WHERE responded_on > due))::int AS late,
       (count(*) FILTER (WHERE responded_on IS NULL AND due < today))::int AS breached_open,
       (count(*) FILTER (WHERE responded_on IS NULL AND due >= today))::int AS not_yet_due,
       (count(*) FILTER (WHERE extended))::int AS extended,
       round(100.0 * count(*) FILTER (WHERE responded_on > due OR (responded_on IS NULL AND due < today))
             / nullif(count(*) FILTER (WHERE responded_on IS NOT NULL OR due < today), 0), 1) AS breach_rate_pct
FROM cases
GROUP BY org_id, 2;

REVOKE ALL ON public.mi_uphold_monthly, public.mi_root_causes_monthly, public.mi_deadline_monthly FROM PUBLIC, anon;
GRANT SELECT ON public.mi_uphold_monthly, public.mi_root_causes_monthly, public.mi_deadline_monthly TO authenticated, service_role;
