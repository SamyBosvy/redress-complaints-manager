-- 06 · Redress and goodwill paid, per currency and month
-- Question: what are complaints costing us? Amounts are never summed across currencies.
-- Redress = putting the customer back where they should be; goodwill = a gesture on top. Reported separately.
WITH params AS (
  SELECT '00000000-0000-0000-0000-000000000000'::uuid AS org_id,
         date '2026-01-01' AS from_date,
         date '2027-01-01' AS to_date
), closed AS (
  SELECT date_trunc('month', c.closed_at AT TIME ZONE o.time_zone)::date AS month, c.*
  FROM complaints c
  JOIN organisations o ON o.id = c.org_id
  JOIN params p ON p.org_id = c.org_id
  WHERE c.closed_at IS NOT NULL
    AND (c.closed_at AT TIME ZONE o.time_zone)::date >= p.from_date
    AND (c.closed_at AT TIME ZONE o.time_zone)::date <  p.to_date
), payments AS (
  SELECT month, 'redress'  AS kind, redress_currency  AS currency, redress_amount  AS amount FROM closed WHERE redress_amount  > 0
  UNION ALL
  SELECT month, 'goodwill' AS kind, goodwill_currency AS currency, goodwill_amount AS amount FROM closed WHERE goodwill_amount > 0
)
SELECT month,
       currency,
       kind,
       count(*)                                         AS payments,
       sum(amount)                                      AS total_paid,
       round(avg(amount), 2)                            AS average,
       percentile_cont(0.5) WITHIN GROUP (ORDER BY amount) AS median,
       max(amount)                                      AS largest
FROM payments
GROUP BY month, currency, kind
ORDER BY month, currency, kind;
