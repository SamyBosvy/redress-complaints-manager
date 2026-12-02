# Redress

**Every complaint answered fairly, and on time.**

Redress is a complaints-management platform for EU payment institutions, e-money institutions and other payment service providers. It helps complaints teams log, track and resolve customer complaints within regulatory deadlines, keep a full audit trail, send compliant responses, and report to management, the board and regulators.

I designed it from four years at Square/Block, where I ended as EU/UK Complaints Manager. Every rule in it comes from how complaints are actually handled and audited in a regulated payments firm.

## What it does

**Intake and triage**
- A two-minute New complaint form, plus a branded public complaint form for each firm in 14 languages, with per-language privacy notices and a receipt
- CSV/Excel import with column and value mapping, validation and a preview
- Customer history and duplicate warnings when logging a complaint
- **AI triage copilot.** Paste a customer email, chat or call note. Redress says whether it's a complaint, quotes the exact words behind that, and suggests the product, category and any signs of vulnerability. Identifiers are removed before anything is stored or sent to the AI. Keyword rules in 14 languages override the AI: a customer who writes "complaint", or mentions an ombudsman, regulator or lawyer, is always treated as a complainant. Possible vulnerability always means a person must handle it. Nothing is logged automatically.
- **AI reply drafts** for ordinary queries only. Complaints, uncertain messages and vulnerable customers never get an AI draft. The database enforces this, allows one draft per message, and keeps draft text out of the audit log. A person checks and sends every reply.

**Deadlines**
- PSD2 default of 15 business days, extended to 35 when a holding response is sent. Rule sets apply per country and product.
- Business days are counted on the customer's country calendar, with public holidays pre-filled for 32 countries
- Acknowledgement clock, at-risk and overdue views, and audited deadline recalculation by an Org Admin

**Case handling**
- Queue tabs (My complaints, Team, At risk, Overdue, Ack due and more), server-side sorting, paging and URL filters, bulk reassignment, and a My day page per handler
- Case timeline with notes, @mentions, attachments, a support-needs record for vulnerable customers, ombudsman (ADR) escalations and reopening requests
- Letters from versioned templates with merge fields, the ADR referral block, custom letter types, and PDFs in 14 languages
- A Next step button that only offers the moves the workflow allows, and a close checklist covering outcome, root cause, redress and ADR rights
- Workload view with auto-assignment and rebalancing

**Quality and oversight**
- Four-eyes QA: final responses need someone else's approval, plus random sampling of closed cases with a scorecard
- Every action is written to an append-only audit log enforced by the database, with paged history, readable changes and CSV/JSON export

**Reporting**
- Dashboard covering uphold rate, root causes, deadline compliance, acknowledgement timeliness and redress per currency, with drill-down to the cases behind each figure
- Regulatory reporting pack and a quarterly board report with frozen issued snapshots, both in PDF and CSV
- QA analytics

**Privacy and security**
- Multi-tenant. Every firm's data is isolated by row-level security in the database.
- Retention with anonymisation, legal holds, subject-access packs, working-record erasure and organisation export
- Email verification, TOTP two-factor authentication with recovery codes, device and session management, and idle sign-out
- No analytics or third-party trackers, and fonts are bundled locally

## SQL

[`sql/queries/`](sql/queries/) holds eight read-only PostgreSQL queries for complaints MI: volumes, uphold rate, PSD2 deadline compliance, open-queue ageing, root-cause Pareto, redress per currency, vulnerable-customer outcomes and ombudsman overturn rate. Each one is checked against seeded data in `src/test/sql-queries.test.ts`.

## Roles

Org Admin, Complaints Manager, Agent, QA Reviewer and Read-only (Compliance/Auditor). The person who creates an organisation becomes its Org Admin. Permissions are enforced in the database, not only in the interface.

## Stack

- TanStack Start, React 19, TypeScript, Tailwind CSS 4, shadcn/ui
- Lovable Cloud (Supabase Postgres and auth). Workflow rules, deadlines, reference numbers and audit capture are enforced by database triggers and row-level security.
- Lovable AI gateway for the triage copilot. It is off by default and each firm's Org Admin switches it on.
- Drizzle migrations (`drizzle/migrations`)
- Vitest and PGlite: 1,078 tests, run in both UTC and Australia/Sydney time. They include in-memory Postgres tests of the security rules (who can read, write, decide and delete).

## Status

All the features above are built. Still to do before launch: end-to-end testing with signed-in firms, publishing on a custom domain, a sending domain for email (invitations, daily digest, sign-in emails), Stripe billing, final privacy policy and DPA wording, and native-speaker review of the translations.

## Development

```bash
bun install
bun run dev
bun run test
```

## Rules

Engineering rules and the reasons behind them are in `AGENTS.md`. The build log is in `roadmap.md`.

© 2026 Samy Bosvy. All rights reserved.
