<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

## Architecture rules
- Board snapshots reuse shared report reads/projection and calculation helpers; server-prepared issues freeze figures, branding and commentary with database hash/version guards. Why: prevent divergent metrics and changed issued exports.
- Reopen requests use complaint-first locking and RPC-only transitions; approval calls the unchanged reopening RPC atomically. Closing assignment is evidenced by the latest closure audit snapshot. Why: prevent self-approval, stale attribution and expiry races.
- Tenancy: every app table carries org_id; RLS uses security-definer helpers is_org_member / has_org_role. Why: hard isolation between firms.
- Roles live in org_members (one role per user per org), never on profiles. Why: prevents privilege escalation.
- Organisation creation goes through the create_organisation RPC, which also seeds the default rule set. Why: atomic setup, creator becomes Org Admin.
- Signed-in pages live under src/routes/_authenticated/; /app requires a completed setup, otherwise redirects to /setup.
- Complaint reference and deadline dates are set by DB triggers on insert; remaining business days come from the complaint_queue view. Why: one source of truth for regulatory clocks.
- Clock colour/at-risk thresholds live in src/lib/complaints.ts (clockTone, isAtRisk) with tests next to it.
- Timeline uses keyset RPCs and atomic notes; approved letters belong to Letters and QA. Why: consistent history.
- Auto-assignment locks firm/capacity rows; rebalance preserves RLS. Why: atomic caps.
- Attachment metadata controls private signed links; only retention/erasure deletes files. Why: case access and legal holds.
- Letter merge/ADR check/status-after-send rules live in src/lib/letters.ts with tests.
- PWA: service worker registers only outside iframes/preview hosts; it never caches /~oauth or /api.
- Audit: public.audit_log is filled only by the audit_capture() trigger on every app table; UPDATE/DELETE/TRUNCATE are blocked by triggers and no client grants exist beyond SELECT. Add the trigger to every new app table. audit_log has no FK to organisations so entries survive org deletion.
- CSV exports go through src/lib/csv.ts (formula-injection safe).
- Workflow UI mirrors migration 0015; QA cascades in DB only, never clients. Why: atomic safeguards.

- Public intake uses narrow SECURITY DEFINER RPCs: details expose only public firm fields, submission validates and writes Received/web_form atomically with a privacy receipt; no anonymous table reads or generic complaint inserts. Why: isolate tenants and avoid exposing complaint data.
- Public form retries reuse a submission UUID and return the original reference. Why: prevent duplicate complaints after connection failures.
- Public notice translations are Admin-managed; public RPCs resolve the form language separately from correspondence and verify the displayed hash before snapshotting, while staff receipt RPCs reveal language only under current case access. Why: preserve exact acknowledgement evidence without trusting client text or widening submission access.
- Firm logos use private storage with SELECT restricted to the currently published logo path and Org Admin upload policies. Why: workspace disallows public buckets while public forms still need a safe logo.
- Privacy mutations and exports use authenticated Org Admin server functions, while service-only routines perform anonymisation/purge. Why: client permissions must not allow unrestricted personal-data deletion.
- Privacy working-record erasure preserves immutable historical audit snapshots; future audit capture minimises customer free text. Why: preserve existing audit integrity without falsely claiming full GDPR erasure.
- Retention runs through a managed authenticated scheduled route; organisation purge automation stays disabled until server-verified billing cancellation is implemented. Why: preserve the payment setup hold and avoid premature deletion.
- Privacy processing claims closed complaints before removing files; claimed cases cannot be reopened or receive attachments. Why: avoid irreversible erasure races with legal holds and handling.
- Privacy exports paginate all records and include private file contents; multilingual PDFs embed a local Unicode font. Why: avoid silent row truncation and unreadable subject-access packs.

- Workspace security redirects, Settings visibility and deadline-recalculation permission UI rules live in src/lib/workspace-access.ts with tests; database RPCs remain authoritative. Why: one consistent client gate without duplicating server enforcement.
- Case loading reads privacy_processing directly from complaints under RLS and fails closed on read errors. Why: the queue view omits this field and claimed cases must not offer recalculation.
- Membership regression tests execute repository SQL routines in isolated local PostgreSQL via PGlite, never against hosted tenant data. Why: verify invite and role safeguards without creating real users or changing production records.
- All PDF generators use the shared local Unicode font loader/embedding helper for normal and bold styles. Why: avoid standard-font fallback and preserve multilingual text.
- Reporting aggregates redress and goodwill independently by their recorded currency, retaining missing-currency amounts as unspecified rather than inferring a currency. Why: never combine unlike currencies or silently omit payments.
- Queue list state (tab, search, filters, sort, page) lives in validated URL search params parsed by src/lib/queue.ts (parseQueueSearch); all QueueSearch fields stay optional so links to /app need no search object. Why: bookmarkable views without breaking navigation typing.
- Queue pagination is server-side (50/page) via pageSlices, which segments running vs stopped clocks so stopped clocks always sort last across pages; count queries must be org-scoped. Why: the "All" tab must never hide rows and stopped clocks must not interleave.
- App shell desktop/sidebar and mobile Sheet share grouped navigation from appNavigation and the same user menu; preserve existing per-link role visibility. Why: prevent navigation permission drift between screen sizes.

- EmptyState/TableSkeleton share reduced-motion-safe empty/loading views; queue uses an unfiltered org count and tested role actions. Why: distinguish empty firms from filters.
- TrialBanner uses UTC-day/expiry logic and org-scoped session dismissal, never entitlement locks. Why: billing remains independent.
- Workspace palette and shortcuts reuse appNavigation for role visibility; complaint search reuses queue filters with explicit org scope and eight-result cap. Why: preserve navigation permissions and tenant isolation without separate rules.

- Density is a local, pre-paint html preference; shared table CSS applies it everywhere. AccessibleField context associates nested controls with labels. Why: consistent density and accessible names without page-specific styling.

- Custom letter types (kind='custom' + org-scoped custom_type_id, archived not deleted) are informational only; workflow, QA, deadline and report SQL must keep matching built-in kinds explicitly so custom letters stay no-ops. Why: regulatory clocks depend only on the seven built-in kinds.

- Fonts are bundled locally with Latin and Latin-extended coverage; never load third-party font hosts. Why: keep visitors’ IP addresses private.
- Privacy server actions require a validated active organisation ID and an active Org Admin membership in that organisation. Why: multi-firm users must never inherit another firm’s permissions.
- Platform hints share device.ts; public validation summaries share field IDs and localized issue mapping. Why: consistent cross-device behavior and accessible error navigation.
- Triage persists redacted rules under atomic rate-limit locks before optional Gateway inference; clients only make final decisions. Why: prevent identifier disclosure, concurrent quota bypass and automated complaint handling.
- Triage reply drafts (copilot part 2) are server-written once per pending assessment that needs no person (not a complaint, no vulnerability, AI ok); the DB check and triage_reply_guard enforce this and audit omits draft text. Nothing is sent automatically. Why: AI never answers complaints or vulnerable customers, and every reply is sent by a person.
- Final-response referral wording comes from {adr_referral}, chosen from the configured ADR body name (FOS → DISP 1 Annex 3 wording (1) with official contacts; FSPO → Irish wording with official contacts; otherwise generic) and allowed only in English templates. Why: regulator-specific wording without per-firm edits; changing it means re-checking the source rules.

## Confirmations
- Confirmations use confirmAction() from src/components/confirm-dialog.tsx (one ConfirmHost in the _authenticated layout), never window.confirm; it resolves false when no host is mounted. Only the browser's own beforeunload prompt stays native. Why: consistent styled dialogs, and nothing destructive runs unanswered.
- Copyright notice text lives only in src/lib/legal.ts (fixed first-publication year, not computed); LICENSE is proprietary. Why: one place to change the owner once a business is registered, and identical SSR/client output.
- On-screen dates use src/lib/dates.ts (formatDay '03 Dec 2026', formatDateTime '03 Dec 2026, 19:59'; date-only values never shift by time zone); letters.formatDate delegates to it. Audit evidence exports and CSVs keep their own exact formats. Why: one consistent format, no browser-locale (US-style) dates.
- Tables and Recharts axis ticks get tabular-nums from styles.css; other figures (stat tiles, counters) use the `tabular` utility. Why: aligned numbers without per-cell classes.
- Printing: shell chrome uses print:hidden; styles.css @media print hides controls except aria-expanded disclosure buttons and forces black-on-white in dark mode. Why: case files print cleanly for audits/ADR without losing letter titles.
- Demo mode sign-ups: public.signup_allowlist (service-only, no client grants, no audit trigger and deliberately left out of types.ts because it is platform config, not firm data; adding it breaks the org-scoped privacy table union) plus a BEFORE INSERT trigger on auth.users refuse every new account whose email is not listed, covering direct API and Google sign-ups. src/lib/demo.ts SIGNUPS_OPEN only hides UI entry points; /auth?mode=signup stays reachable for allowlisted demo accounts. Why: Redress is a portfolio demo; the UI is never the gate.
- Demo access: startDemoSession (src/lib/demo.functions.ts) accepts only a role, signs into the fixed account from server-only demo.server.ts with the DEMO_PASSWORD secret and returns tokens for supabase.auth.setSession. Never accept an email or password from the client and never import demo.server.ts from client code. Why: a public one-click demo without exposing credentials or becoming a sign-in proxy for real accounts.
- Demo account locks (0045): public.demo_accounts (service-only) marks the shared demo logins; is_demo_user guards auth.users updates arriving as supabase_auth_admin (email, email_change, password, user metadata), 2FA enrolment, profile edits by the signed-in user, and session listing/revocation (my_sessions/revoke_my_session copied from 0033 plus demo checks). Direct postgres updates (seeding, resets, changing the demo password) still work. useIsDemoSession only hides Account controls. Why: shared accounts must not be hijacked or used to kick out or watch other visitors.
- Demo reset (0046): startDemoSession calls service-only demo_reset_if_stale before signing in; if the demo firm is over 24 hours old it runs demo_seed() for a brand-new firm and deactivates demo accounts' other memberships. Nothing is deleted (immutable audit/timeline guards stay intact); old demo firms simply stay inactive. A failed reset never blocks sign-in. demo_seed() must create the firm and the demo memberships and return the new org id. Why: daily clean demo without bypassing delete guards.
- Demo AI allowance: assessMessage and draftTriageReply call demoAiBlocked (demo-ai.server.ts) server-side; shared demo accounts get DEMO_AI_DAILY AI calls per demo firm per 24h, then assessments fall back to keyword rules (reason swapped via withDemoCapReason) and drafts are refused. Real accounts are untouched; a failed demo check skips AI. Why: public demo visitors must not run up AI costs.
- Demo seed (0047): demo_seed builds the fictional firm by acting as the demo users (demo_seed_act_as sets the request.jwt claim settings auth.uid()/auth.role() read) so every status change, letter, QA decision and ADR record passes the real guards; demo_seed_stamp then back-dates that complaint's events. It restores the caller's claims at the end. demo_accounts.role maps accounts to roles; all four must exist with verified emails. src/test/full-schema.ts loads every migration into PGlite over Supabase stand-ins for end-to-end SQL tests. Why: realistic demo data that can never drift from the app's own rules.
- Demo accounts send no email (0048): the app has no sender domain, so only auth emails exist; demo_auth_user_guard also refuses, for demo accounts via the auth API, issuing password-reset, re-authentication or email-change messages and re-sending a confirmation after verification (first verification still works). Why: public visitors must not be able to trigger mail to the owner's inbox.
- Demo notices: DemoBanner (app shell) shows for demo sessions via useIsDemoSession; the public form shows DEMO_FORM_NOTICE when getPublicForm's service-only is_demo_form check (0049: form's firm has a demo member) is true, and treats an unknown answer as not demo. Why: visitors always know the data is fictional and never enter real details into a demo firm.
- Landing page is a portfolio page: #demo embeds DemoAccess, links come from src/lib/portfolio.ts (null hides a link), no plans, trial or booking CTAs. Why: Redress is shown as a demo to employers, not sold.
- Demo sessions never see trial or plan prompts: the app shell renders TrialBanner only after demoSessionQuery confirms a real account (no flash while loading). There is no Stripe or billing page yet; if one is added, hide it for demo sessions the same way. Why: the demo must not look like a sales trial.
- Timeline markers: event colour comes from eventTone() in src/lib/timeline.ts (tested; closing status moves are success, unknown kinds muted); icons map by kind in case-timeline.tsx and stay aria-hidden because the event text already says what happened. Why: one tested colour rule and no duplicate screen-reader text.
- Case deadline strip: wording/tone come from deadlineSummary() in src/lib/deadline-summary.ts (tested); running clocks reuse clockTone/clockProgress/ackState and closed cases use the view's resolved_within_deadline (same rule as reports), never a client-side day count. Why: the strip can never disagree with the queue clock or the regulatory report.
- Avatars: UserAvatar (src/components/user-avatar.tsx) is decorative (aria-hidden, name always shown beside it); initials and the colour come from src/lib/avatar.ts (tested), colour keyed on user id so a person keeps one colour everywhere; unassigned shows a dashed empty circle. No photos or uploads. Why: quick visual ownership without storing images of staff.
- Sticky table headers: add .table-scroll to a long table's overflow wrapper (styles.css). From 48rem the wrapper scrolls inside the viewport so thead stays visible; phones keep page scrolling; print removes the height cap. Applied to queue, audit history, Users, QA lists, privacy. Why: sticky can't work inside an overflow-x wrapper that the page scrolls past.
