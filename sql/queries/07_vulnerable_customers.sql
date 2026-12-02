-- 07 · Vulnerable customers: are they treated at least as well?
-- Question: compared with everyone else, do vulnerable customers wait longer, get upheld less, or end up at the ombudsman more?
-- Consumer Duty / EBA expectations: outcomes for vulnerable customers should be no worse.
WITH params AS (
  SELECT '00000000-0000-0000-0000-000000000000'::uuid AS org_id,
         date '2026-01-01' AS from_date,
         date '2027-01-01' AS to_date
), closed AS (
  SELECT c.vulnerable,
         c.outcome,
         c.status,
         (c.closed_at AT TIME ZONE o.time_zone)::date - (c.received_at AT TIME ZONE o.time_zone)::date AS days_to_close,
         EXISTS (SELECT 1 FROM adr_cases a WHERE a.complaint_id = c.id AND a.org_id = c.org_id) AS went_to_adr
  FROM complaints c
  JOIN organisations o ON o.id = c.org_id
  JOIN params p ON p.org_id = c.org_id
  WHERE c.closed_at IS NOT NULL
    AND (c.closed_at AT TIME ZONE o.time_zone)::date >= p.from_date
    AND (c.closed_at AT TIME ZONE o.time_zone)::date <  p.to_date
)
SELECT CASE WHEN vulnerable THEN 'Vulnerable' ELSE 'Not flagged' END AS customer_group,
       count(*)                                                       AS closed_complaints,
       round(avg(days_to_close), 1)                                   AS avg_days_to_close,
       percentile_cont(0.9) WITHIN GROUP (ORDER BY days_to_close)     AS p90_days_to_close,
       round(100.0 * count(*) FILTER (WHERE outcome IN ('upheld','partially_upheld'))
             / nullif(count(*) FILTER (WHERE outcome IS NOT NULL AND outcome <> 'withdrawn'), 0), 1) AS uphold_rate_pct,
       round(100.0 * count(*) FILTER (WHERE went_to_adr) / count(*), 1) AS escalated_to_adr_pct
FROM closed
GROUP BY 1
ORDER BY 1 DESC;
