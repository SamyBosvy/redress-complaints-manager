-- 04 · Open complaints: ageing and deadline risk per handler
-- Question: who is carrying what, and which cases breach first?
-- Business-day counting is approximated with calendar days here; the app's queue uses the exact country calendars.
WITH params AS (
  SELECT '00000000-0000-0000-0000-000000000000'::uuid AS org_id
), open_cases AS (
  SELECT c.assigned_to,
         c.reference,
         c.priority,
         c.vulnerable,
         current_date - (c.received_at AT TIME ZONE o.time_zone)::date AS age_days,
         (CASE WHEN c.holding_sent_at IS NOT NULL THEN c.extended_due ELSE c.final_due END) - current_date AS days_to_deadline
  FROM complaints c
  JOIN organisations o ON o.id = c.org_id
  JOIN params p ON p.org_id = c.org_id
  WHERE c.status NOT IN ('closed','final_response_sent','escalated_to_adr')
)
SELECT coalesce(m.display_name, 'Unassigned')                           AS handler,
       count(*)                                                        AS open_cases,
       count(*) FILTER (WHERE days_to_deadline < 0)                    AS overdue,
       count(*) FILTER (WHERE days_to_deadline BETWEEN 0 AND 3)        AS due_in_3_days,
       count(*) FILTER (WHERE vulnerable)                              AS vulnerable,
       count(*) FILTER (WHERE priority = 'high')                       AS high_priority,
       count(*) FILTER (WHERE age_days <= 7)                           AS age_0_7,
       count(*) FILTER (WHERE age_days BETWEEN 8 AND 21)               AS age_8_21,
       count(*) FILTER (WHERE age_days > 21)                           AS age_22_plus,
       (array_agg(reference ORDER BY days_to_deadline))[1]             AS next_to_breach
FROM open_cases oc
LEFT JOIN LATERAL (
  SELECT coalesce(pr.full_name, pr.email) AS display_name
  FROM profiles pr WHERE pr.id = oc.assigned_to
) m ON true
GROUP BY 1
ORDER BY overdue DESC, due_in_3_days DESC, open_cases DESC;
