-- 05 · Root-cause Pareto
-- Question: which few root causes drive most of our complaints? Fixing the top ones removes the most volume.
-- Uses the firm's own root-cause catalogue; cumulative % shows where the 80% line falls.
WITH params AS (
  SELECT '00000000-0000-0000-0000-000000000000'::uuid AS org_id,
         date '2026-01-01' AS from_date,
         date '2027-01-01' AS to_date
), counted AS (
  SELECT coalesce(rc.name, 'Not recorded') AS root_cause,
         count(*) AS complaints,
         count(*) FILTER (WHERE c.outcome IN ('upheld','partially_upheld')) AS upheld_or_partly
  FROM complaints c
  JOIN organisations o ON o.id = c.org_id
  JOIN params p ON p.org_id = c.org_id
  LEFT JOIN root_causes rc ON rc.id = c.root_cause_id AND rc.org_id = c.org_id
  WHERE c.closed_at IS NOT NULL
    AND (c.closed_at AT TIME ZONE o.time_zone)::date >= p.from_date
    AND (c.closed_at AT TIME ZONE o.time_zone)::date <  p.to_date
  GROUP BY 1
)
SELECT root_cause,
       complaints,
       upheld_or_partly,
       round(100.0 * complaints / sum(complaints) OVER (), 1) AS pct_of_total,
       round(100.0 * sum(complaints) OVER (ORDER BY complaints DESC, root_cause
                                           ROWS UNBOUNDED PRECEDING)
             / sum(complaints) OVER (), 1)                    AS cumulative_pct
FROM counted
ORDER BY complaints DESC, root_cause;
