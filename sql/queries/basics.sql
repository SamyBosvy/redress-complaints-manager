-- SQL basics on the Redress complaints table
-- Author: Samy Bosvy, December 2026
-- Result counts come from one demo firm with 46 simulated complaints.

-- 1. Which complaints come from France? (11 results)
SELECT *
FROM complaints
WHERE country_code = 'FR';

-- 2. Which complaints are about fees? (13 results)
SELECT *
FROM complaints
WHERE category = 'fees_and_charges';

-- 3. What are the 5 newest complaints?
SELECT *
FROM complaints
ORDER BY received_at DESC
LIMIT 5;

-- 4. Which complaints are from Ireland and about fees? (3 results)
SELECT category, reference, country_code
FROM complaints
WHERE country_code = 'IE'
AND category = 'fees_and_charges';

-- 5. What are the 3 newest complaints from France?
SELECT *
FROM complaints
WHERE country_code = 'FR'
ORDER BY received_at DESC
LIMIT 3;
