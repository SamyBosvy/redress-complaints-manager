-- 01 · Complaint volumes by month, product and channel
-- Question: how many complaints did we receive, about what, and through which channel?
-- Months are counted in the firm's own time zone, so a complaint received at 23:30 Paris time lands in the right month.
WITH params AS (
  SELECT '00000000-0000-0000-0000-000000000000'::uuid AS org_id,   -- replace with your organisation id
         date '2026-01-01' AS from_date,
         date '2027-01-01' AS to_date
), base AS (
  SELECT date_trunc('month', c.received_at AT TIME ZONE o.time_zone)::date AS month,
         c.product, c.channel
  FROM complaints c
  JOIN organisations o ON o.id = c.org_id
  JOIN params p ON p.org_id = c.org_id
  WHERE (c.received_at AT TIME ZONE o.time_zone)::date >= p.from_date
    AND (c.received_at AT TIME ZONE o.time_zone)::date <  p.to_date
)
SELECT month,
       product,
       count(*)                                                   AS complaints,
       count(*) FILTER (WHERE channel = 'web_form')               AS via_web_form,
       count(*) FILTER (WHERE channel = 'email')                  AS via_email,
       count(*) FILTER (WHERE channel NOT IN ('web_form','email')) AS via_other,
       round(100.0 * count(*) / sum(count(*)) OVER (PARTITION BY month), 1) AS pct_of_month
FROM base
GROUP BY month, product
ORDER BY month, complaints DESC;
