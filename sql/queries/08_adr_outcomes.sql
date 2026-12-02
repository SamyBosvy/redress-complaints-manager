-- 08 · Ombudsman (ADR) referrals and outcomes
-- Question: when customers escalate, does the ombudsman agree with us?
-- A high overturn rate means our final responses are getting it wrong before the customer ever reaches the ombudsman.
-- Overturn rate = (overturned + partially overturned) / cases the ombudsman actually decided (excludes pending, settled, withdrawn).
WITH params AS (
  SELECT '00000000-0000-0000-0000-000000000000'::uuid AS org_id,
         date '2026-01-01' AS from_date,
         date '2027-01-01' AS to_date
), adr AS (
  SELECT a.*
  FROM adr_cases a
  JOIN params p ON p.org_id = a.org_id
  WHERE a.escalated_on >= p.from_date AND a.escalated_on < p.to_date
)
SELECT coalesce(adr_body_name, 'All ombudsmen')                                    AS ombudsman,
       count(*)                                                                    AS referrals,
       count(*) FILTER (WHERE coalesce(decision, 'pending') = 'pending')           AS pending,
       count(*) FILTER (WHERE decision = 'upheld_firm')                            AS firm_position_upheld,
       count(*) FILTER (WHERE decision IN ('overturned','partially_overturned'))   AS overturned_fully_or_partly,
       count(*) FILTER (WHERE decision = 'settled')                                AS settled,
       round(100.0 * count(*) FILTER (WHERE decision IN ('overturned','partially_overturned'))
             / nullif(count(*) FILTER (WHERE decision IN ('upheld_firm','overturned','partially_overturned')), 0), 1) AS overturn_rate_pct,
       round(avg(decision_on - escalated_on) FILTER (WHERE decision_on IS NOT NULL), 0) AS avg_days_to_decision,
       count(*) FILTER (WHERE firm_response_sent_on > firm_response_due
                         OR (firm_response_sent_on IS NULL AND firm_response_due < current_date)) AS firm_replied_late
FROM adr
GROUP BY ROLLUP (adr_body_name)   -- last row is the total across all ombudsmen
ORDER BY adr_body_name NULLS LAST;
-- Awards are reported per currency in a separate breakdown (never summed across currencies):
-- SELECT award_currency, count(*), sum(award_amount) FROM adr_cases WHERE award_amount > 0 GROUP BY award_currency;
