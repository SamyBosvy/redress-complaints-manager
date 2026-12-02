-- 02 · Uphold rate by product and category
-- Question: where are we getting it wrong? A high uphold rate points at a product or process failing customers.
-- Uphold rate = (upheld + partially upheld) / decided complaints. Withdrawn complaints are excluded from the denominator.
WITH params AS (
  SELECT '00000000-0000-0000-0000-000000000000'::uuid AS org_id,
         date '2026-01-01' AS from_date,
         date '2027-01-01' AS to_date
), decided AS (
  SELECT c.product, c.category, c.outcome
  FROM complaints c
  JOIN organisations o ON o.id = c.org_id
  JOIN params p ON p.org_id = c.org_id
  WHERE c.outcome IS NOT NULL
    AND c.outcome <> 'withdrawn'
    AND (c.closed_at AT TIME ZONE o.time_zone)::date >= p.from_date
    AND (c.closed_at AT TIME ZONE o.time_zone)::date <  p.to_date
)
SELECT product,
       category,
       count(*)                                              AS decided,
       count(*) FILTER (WHERE outcome = 'upheld')            AS upheld,
       count(*) FILTER (WHERE outcome = 'partially_upheld')  AS partially_upheld,
       count(*) FILTER (WHERE outcome = 'not_upheld')        AS not_upheld,
       round(100.0 * count(*) FILTER (WHERE outcome IN ('upheld','partially_upheld')) / nullif(count(*), 0), 1) AS uphold_rate_pct
FROM decided
GROUP BY ROLLUP (product, category)   -- adds a subtotal per product and a grand total (NULL rows)
ORDER BY product NULLS LAST, category NULLS FIRST;
