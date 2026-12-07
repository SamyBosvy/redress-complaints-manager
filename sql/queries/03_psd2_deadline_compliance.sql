-- 03 · PSD2 deadline compliance by month
-- Question: did we send the final response within the regulatory deadline?
-- Deadline = extended_due (35 business days) once a holding response was sent, otherwise final_due (15 business days).
-- Redress pre-computes extended_due for every complaint, so holding_sent_at decides which date is in force.
-- Business days are already applied by Redress per country calendar when the due dates are set.
-- Response date = first final-response letter actually sent, in the firm's time zone.
WITH params AS (
  SELECT '00000000-0000-0000-0000-000000000000'::uuid AS org_id,
         date '2026-01-01' AS from_date,
         date '2027-01-01' AS to_date
), final_letter AS (
  SELECT l.complaint_id, min(l.sent_at) AS sent_at
  FROM letters l
  JOIN params p ON p.org_id = l.org_id
  WHERE l.kind IN ('final_upheld','final_partially_upheld','final_not_upheld')
    AND l.status = 'sent' AND l.sent_at IS NOT NULL
  GROUP BY l.complaint_id
), cases AS (
  SELECT c.id,
         CASE WHEN c.holding_sent_at IS NOT NULL THEN c.extended_due ELSE c.final_due END AS due,
         c.holding_sent_at IS NOT NULL                        AS extended,
         (f.sent_at AT TIME ZONE o.time_zone)::date           AS responded_on
  FROM complaints c
  JOIN organisations o ON o.id = c.org_id
  JOIN params p ON p.org_id = c.org_id
  LEFT JOIN final_letter f ON f.complaint_id = c.id
  WHERE CASE WHEN c.holding_sent_at IS NOT NULL THEN c.extended_due ELSE c.final_due END >= p.from_date
    AND CASE WHEN c.holding_sent_at IS NOT NULL THEN c.extended_due ELSE c.final_due END <  p.to_date
    AND c.outcome IS DISTINCT FROM 'withdrawn'
)
SELECT date_trunc('month', due)::date                                    AS deadline_month,
       count(*)                                                          AS deadlines_falling_due,
       count(*) FILTER (WHERE responded_on <= due)                       AS on_time,
       count(*) FILTER (WHERE responded_on > due)                        AS late,
       count(*) FILTER (WHERE responded_on IS NULL AND due < current_date) AS breached_no_response_yet,
       count(*) FILTER (WHERE extended)                                  AS used_35_day_extension,
       round(100.0 * count(*) FILTER (WHERE responded_on <= due)
             / nullif(count(*) FILTER (WHERE responded_on IS NOT NULL OR due < current_date), 0), 1) AS on_time_pct
FROM cases
GROUP BY 1
ORDER BY 1;
