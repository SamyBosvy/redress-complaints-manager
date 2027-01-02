# Redress

**Every complaint answered fairly, and on time.**

Redress is a complaints-management app for payment institutions and e-money institutions in the EU and the UK. Complaints teams use it to log, track and resolve customer complaints within regulatory deadlines, keep a full audit trail, send compliant responses, and report to management, the board and regulators.

It is a portfolio project. The live demo runs on a fictional firm, and anyone can open it in one click: **[redress.samybosvy.com](https://redress.samybosvy.com)**.
Built by Samy Bosvy ([LinkedIn](https://www.linkedin.com/in/samy-bosvy)). Watch the [2-minute walkthrough](https://www.loom.com/share/10f394b91f4a49b78354ff370107bfb6). The [case study](https://redress.samybosvy.com/case-study) maps each rule to the feature that enforces it.

## The problem

I spent four years at Square/Block, ending as EU/UK Complaints Manager. Complaints work in a regulated payments firm comes down to a few things that are easy to get wrong under pressure:

- **The clock.** PSD2 and the FCA's DISP rules give a firm 15 business days for a final response. Only in exceptional circumstances beyond the firm's control can it take up to 35, and then it must send a holding response by day 15 giving the reason and the new deadline. Other complaints run on national clocks, such as 8 weeks in the UK. Business days depend on the customer's country, and a missed deadline is a regulatory breach.
- **The letter.** A final response has to tell the customer about their right to go to the ombudsman, with the right body and contact details for their country.
- **A second pair of eyes.** Final responses should be checked by someone other than the person who wrote them.
- **The record.** When a regulator, auditor or ombudsman asks what happened, the firm has to prove it, so the history must be impossible to edit after the fact.
- **Vulnerable customers.** They need to be spotted early and handled by a person.

Most teams handle this with a CRM, spreadsheets and memory. Redress makes the rules part of the system.

![Complaint queue sorted by time left, with overdue, at-risk and paused clocks for customers in several countries](public/screenshots/queue.webp)

*The queue: fictional firm and customers.*

<details>
<summary><b>More screenshots</b>: a case and the reports page</summary>

![A complaint three business days overdue, with its deadline rule, next step and AI summary panel](public/screenshots/case.webp)

![Reports page with uphold rate, breach rate by month and root causes](public/screenshots/mi.webp)

</details>

## How it works

```mermaid
flowchart TD
    A[Customer message or form] --> B[Keyword rules in 14 languages<br/>and AI triage suggestion]
    B --> C{A person decides}
    C -->|Ordinary query| D[AI may draft a reply<br/>a person checks and sends it]
    C -->|Complaint| E[Complaint logged<br/>deadline set by the database]
    E --> F[Investigation and final response letter]
    F --> G{A different person approves}
    G -->|Returned| F
    G -->|Approved| H[Letter sent, complaint closed]
    E & F & G & H --> L[(Append-only audit log)]
```

In words: a person decides whether a message is a complaint, the database sets the deadline, a second person approves the final response, and every step lands in a log nobody can edit.

## Key decisions

- **Rules live in the database, not the screen.** Status changes, letters, QA approval, ombudsman escalation and closure are checked by PostgreSQL triggers. The app cannot skip a step even if someone calls the API directly. For example, a complaint cannot be acknowledged without a recorded acknowledgement letter, or closed without a root cause, an outcome and a final letter that names the ombudsman.
- **Four eyes, enforced.** Nobody can approve a final response they wrote or a complaint assigned to them.
- **An audit log nobody can edit.** Every change on every table is captured by a trigger into an append-only log. Updates and deletes are blocked, even for the firm's own admin.
- **Deadlines from one source.** Reference numbers and due dates are set by the database when a complaint is logged, using the customer's country calendar and the firm's rule sets.
- **AI with hard limits.** The triage copilot can say "this looks like a complaint" and quote why, but complaints, uncertain messages and vulnerable customers always go to a person. Keyword rules in 14 languages override the AI. Identifiers are removed before anything is stored or sent to the model, and nothing is sent to a customer automatically.
- **Tenancy by row-level security.** Each firm's data is isolated in the database, not by filters in the code.

## The demo

The demo had to be public without becoming a risk:

- **No sign-ups.** New accounts are refused in the database unless the email is on a short approved list.
- **One-click roles.** Visitors pick Team Lead, Complaints Manager, QA Reviewer or Compliance. The browser only sends the role; credentials stay on the server.
- **Locked shared accounts.** Demo accounts cannot change email, password or name, set up 2FA, sign other visitors out, or trigger any email.
- **A daily fresh firm.** Once a day, the first visitor gets a brand-new "Northwind Payments EMI" with 44 complaints in every state, across the UK, Ireland, France, Spain, the Netherlands and Poland. Nothing is deleted, so the audit and timeline protections never have to be switched off. The seed goes through the same database rules as a real user, acting as each demo user, so the demo data can never break them.
- **Capped AI.** Demo visitors share a small daily AI allowance; past it, triage falls back to keyword rules.
- **A guided tour** for each role and a role switcher in the demo banner.

## What it does

- **Intake and triage:** a two-minute complaint form, a public form in 14 languages, and an AI copilot that flags likely complaints and quotes why
- **Deadlines:** the right clock per country and product, with public holidays for 32 countries
- **Case handling:** queues, letters from templates, ombudsman escalations and a Next step button that only offers allowed moves
- **Quality:** a second person approves every final response, and closed cases are sampled
- **Reporting:** uphold rate, breaches and root causes, a board report and regulatory packs

<details>
<summary><b>Full feature list</b></summary>

**Intake and triage**
- A two-minute New complaint form, plus a branded public complaint form for each firm in 14 languages, with per-language privacy notices and a receipt
- CSV/Excel import with column and value mapping, validation and a preview
- Customer history and duplicate warnings when logging a complaint
- **AI triage copilot.** Paste a customer email, chat or call note. Redress says whether it's a complaint, quotes the exact words behind that, and suggests the product, category and any signs of vulnerability. Identifiers are removed before anything is stored or sent to the AI. Keyword rules in 14 languages override the AI: a customer who writes "complaint", or mentions an ombudsman, regulator or lawyer, is always treated as a complainant. Possible vulnerability always means a person must handle it. Nothing is logged automatically.
- **AI letter check, case summary, complaint themes and translation**, each advisory, logged in an AI activity register (model, prompt fingerprint, whether the person agreed) and never sent to a customer.
- **AI reply drafts** for ordinary queries only. Complaints, uncertain messages and vulnerable customers never get an AI draft. The database enforces this, allows one draft per message, and keeps draft text out of the audit log. A person checks and sends every reply.

**Deadlines**
- Payment-services default of 15 business days (PSD2 art. 101, FCA DISP 1.6.2AR). Up to 35 only in exceptional circumstances beyond the firm's control: the holding response is blocked until a reason is recorded, and the letter carries the new deadline. Spain allows one month instead of 35 business days.
- Other complaints follow the national clock: UK 8 weeks, Ireland 40 working days, France 2 months, Spain 1 month, Poland 30 days. Rule sets apply per country and product.
- Business days are counted on the customer's country calendar, with public holidays pre-filled for 32 countries
- Acknowledgement clock, at-risk and overdue views, and audited deadline recalculation by an Org Admin

**Case handling**
- Queue tabs (My complaints, Team, At risk, Overdue, Ack due and more), server-side sorting, paging and URL filters, bulk reassignment, and a My day page per handler
- Case timeline with notes, @mentions, attachments, a support-needs record for vulnerable customers, ombudsman (ADR) escalations and reopening requests
- Letters from versioned templates with merge fields, the ADR referral block, custom letter types, and PDFs in 14 languages
- A Next step button that only offers the moves the workflow allows, and a close checklist covering outcome, root cause, redress and ADR rights
- Workload view with auto-assignment and rebalancing

**Country rules**
- UK: FCA DISP deadlines, summary resolution within 3 business days, FOS wording, Consumer Duty outcome monitoring, the new consolidated complaints return (COM001) and APP scam reimbursement claims (5/35 business days, £85,000 cap, vulnerability rules)
- Ireland: Consumer Protection Code 2025 (5/20/40 working days, progress updates, the 40-day notice)
- France: ACPR 2022-R-01 (deadline from the sending date, médiateur wording checked before sending)
- Spain: Ley 10/2025 (clock pause while the customer completes the file, answers in the customer's language)
- Netherlands: the AFM yearly complaints report as an XML file that passes the AFM's schema
- PSD2 art. 73: next-business-day refunds for unauthorised payments, and chargebacks

**Quality and oversight**
- Four-eyes QA: final responses need someone else's approval, plus random sampling of closed cases with a scorecard
- Every action is written to an append-only audit log enforced by the database, with paged history, readable changes and CSV/JSON export

**Reporting**
- Dashboard covering uphold rate, root causes, deadline compliance, acknowledgement timeliness and redress per currency, with drill-down to the cases behind each figure
- **MI from SQL views.** Uphold rate, breach rate and root causes by month are calculated in the database by three views (`mi_uphold_monthly`, `mi_deadline_monthly`, `mi_root_causes_monthly`). They run with the caller's permissions, so row-level security keeps each firm's figures separate.
- Regulatory reporting pack and a quarterly board report with frozen issued snapshots, both in PDF and CSV
- QA analytics
- Root causes: actions with an owner, evidence and a check 90 days later that complaints actually fell
- Systemic-issue alerts and remediation programmes that include customers who never complained, with a payment file and letters
- Ombudsman cases with file deadlines, a fingerprinted case file and estimated FOS fees
- Regulatory calendar and a draft complaints-handling policy written from the firm's settings

**Privacy and security**
- Multi-tenant. Every firm's data is isolated by row-level security in the database.
- Retention with anonymisation, legal holds, subject-access packs, working-record erasure and organisation export
- Email verification, TOTP two-factor authentication with recovery codes, device and session management, and idle sign-out
- No analytics or third-party trackers, and fonts are bundled locally

</details>

## SQL

[`sql/queries/`](sql/queries/) holds eight read-only PostgreSQL queries for complaints MI: volumes, uphold rate, PSD2 deadline compliance, open-queue ageing, root-cause Pareto, redress per currency, vulnerable-customer outcomes and ombudsman overturn rate. Each one is checked against seeded data in `src/test/sql-queries.test.ts`. The MI views behind the Reports page live in migration `0050_mi_views.sql` and are tested against the full demo seed in `src/test/mi-views-database.test.ts`.

## Roles

Org Admin, Team Lead, Complaints Manager, QA Reviewer and Read-only (Compliance/Auditor). Internally the database roles stay `complaints_manager` (Team Lead) and `agent` (Complaints Manager). Permissions are enforced in the database, not only in the interface.

## Stack

- TanStack Start, React 19, TypeScript, Tailwind CSS 4, shadcn/ui
- Supabase (Postgres, auth and file storage). Workflow rules, deadlines, reference numbers and audit capture are enforced by database triggers and row-level security.
- An AI gateway for the triage copilot, off by default per firm. The model must answer in a strict JSON schema; the server validates every answer and falls back to keyword rules if it doesn't fit.
- Drizzle migrations (`drizzle/migrations`)

## Testing

- Over 1,500 automated tests with Vitest, run on GitHub on every change to `main`. Date handling is tested in both UTC and Australia/Sydney time so it can't hide a time-zone bug
- The security and workflow rules are tested against real PostgreSQL running in memory (PGlite). `src/test/full-schema.ts` loads every migration over stand-ins for Supabase's auth and storage, so features like the demo seed are tested end to end against the real triggers.

## How I built this

I designed Redress from the complaints work I ran: the workflow, the controls and what the AI is never allowed to do. I built it with [Lovable](https://lovable.dev), an AI app builder, so many commits show Lovable's bot as the author. The engineering rules every change has to follow are in [`AGENTS.md`](AGENTS.md).

## Status and limits

Redress is a portfolio project, not a commercial product, and it does not take customers. Not built yet: a sending domain for email (invitations, daily digest, sign-in emails), an API and webhooks, and native-speaker review of the translations. The EU is replacing PSD2 with a new Payment Services Regulation (PSR) and PSD3: the Council adopted its position in October 2026 and Parliament approved both texts at second reading on 15 December 2026, which completes adoption. They enter into force 20 days after publication in the Official Journal, and most PSR rules apply 21 months later (around late 2028). Deadline rules are data (rule sets with a legal basis), not code, so they can follow the new text when it applies.

## Development

```bash
bun install
bun run dev
bun run test
```

## Rules

Engineering rules and the reasons behind them are in `AGENTS.md`. The build log is in `roadmap.md`.

© 2026 Samy Bosvy. All rights reserved.
