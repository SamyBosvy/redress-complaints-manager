# Complaints MI queries

Eight PostgreSQL queries that answer the questions a complaints manager, a compliance officer or a regulator asks about a payment firm's complaints. They run against the Redress database schema, which is Postgres on Supabase.

| # | File | Question it answers |
|---|------|---------------------|
| 01 | `01_complaint_volumes.sql` | How many complaints, about which products, through which channels, month by month? |
| 02 | `02_uphold_rate.sql` | Where are we getting it wrong? Uphold rate by product and category, with subtotals. |
| 03 | `03_psd2_deadline_compliance.sql` | Did we send the final response within the PSD2 deadline (15 business days, or 35 after a holding response)? |
| 04 | `04_open_queue_ageing.sql` | Who is carrying what, what is overdue, and which case breaches next? |
| 05 | `05_root_cause_pareto.sql` | Which few root causes drive most complaints? |
| 06 | `06_redress_by_currency.sql` | What are complaints costing in redress and goodwill, per currency? |
| 07 | `07_vulnerable_customers.sql` | Do vulnerable customers get outcomes at least as good as everyone else's? |
| 08 | `08_adr_outcomes.sql` | When customers go to the ombudsman, how often does it overturn our decision? |

## How to run

Each query starts with a `params` block. Set your organisation id and the date range, then run the query in the Supabase SQL editor or `psql`. Every query is read-only.

## Design choices

- **Firm time zone.** Dates are bucketed with `AT TIME ZONE organisations.time_zone`. A complaint received at 00:30 in Paris on 1 February counts in February, even though it is still 31 January in UTC.
- **No mixed currencies.** Money is never summed across currencies. EUR and PLN are always reported on separate rows.
- **Honest denominators.** Withdrawn complaints are excluded from uphold rates. Deadline compliance counts open cases that are already past their deadline as breaches, not just late letters. Ombudsman overturn rates only count cases the ombudsman actually decided.
- **Tenant isolation.** Every query filters on `org_id`, including joins to letters and ombudsman cases.
- **Techniques used:** CTEs, `FILTER` aggregates, window functions (running totals, share of month), `ROLLUP` subtotals, `percentile_cont` medians and P90, and `LATERAL` joins.

## Tested

`src/test/sql-queries.test.ts` loads every query into an in-memory Postgres (PGlite) with seeded complaints and checks the exact figures. The seed covers the month boundary in the firm's time zone, the 35-day extension, a breach with no response, withdrawn cases, two currencies and another firm's data. The tests run in both UTC and Sydney time.
