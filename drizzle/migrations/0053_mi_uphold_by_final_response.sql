-- MI uphold rate counts a complaint as decided in the month its first final response
-- was sent (as Reports does), not when the case was later closed. Withdrawn complaints
-- stay out of the uphold rate. Same columns as 0050, so CREATE OR REPLACE is safe; re-runnable.
CREATE OR REPLACE VIEW public.mi_uphold_monthly WITH (security_invoker = true) AS
WITH final_letter AS (
  SELECT l.complaint_id, min(l.sent_at) AS sent_at
  FROM public.letters l
  WHERE l.kind IN ('final_upheld', 'final_partially_upheld', 'final_not_upheld')
    AND l.status = 'sent' AND l.sent_at IS NOT NULL
  GROUP BY l.complaint_id
)
SELECT c.org_id,
       date_trunc('month', (f.sent_at AT TIME ZONE o.time_zone))::date AS month,
       count(*)::int AS decided,
       (count(*) FILTER (WHERE c.outcome = 'upheld'))::int AS upheld,
       (count(*) FILTER (WHERE c.outcome = 'partially_upheld'))::int AS partially_upheld,
       (count(*) FILTER (WHERE c.outcome = 'not_upheld'))::int AS not_upheld,
       round(100.0 * count(*) FILTER (WHERE c.outcome IN ('upheld', 'partially_upheld')) / nullif(count(*), 0), 1) AS uphold_rate_pct
FROM public.complaints c
JOIN public.organisations o ON o.id = c.org_id
JOIN final_letter f ON f.complaint_id = c.id
WHERE c.outcome IS NOT NULL AND c.outcome <> 'withdrawn'
GROUP BY c.org_id, 2;

REVOKE ALL ON public.mi_uphold_monthly FROM PUBLIC, anon;
GRANT SELECT ON public.mi_uphold_monthly TO authenticated, service_role;
