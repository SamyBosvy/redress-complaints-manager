import { createFileRoute, Link } from '@tanstack/react-router';
import { Logo } from '@/components/logo';
import { privacyHead } from '@/lib/privacy';
import { getRequestOrigin } from '@/lib/origin.functions';
import { COPYRIGHT_NOTICE } from '@/lib/legal';

export const Route = createFileRoute('/changelog')({
  staticData: { sitemap: true },
  loader: () => getRequestOrigin(),
  head: ({ loaderData }) => privacyHead("What's new", 'Recent changes to Redress, newest first.', loaderData),
  component: Changelog,
});

/** Newest first. Keep each line to what a user would notice. */
export const CHANGES: { month: string; items: string[] }[] = [
  { month: 'December 2026', items: [
    'Letters can no longer be sent while a gap such as "[Findings and remedy]" is still open, and QA reviewers read the letter in the approval window',
    'New complaint: each problem is shown next to its field, dates and times read day first on a 24-hour clock in the firm\'s time zone, and logging opens the new case',
    'Reports lead with the charts and management information; outcomes have their own colours and a key; My day shows what needs attention first, including overdue ombudsman responses',
    'Printed cases show the handler, outcome, redress, ombudsman details and the full text of every letter',
    'Exporting all organisation data works again; settings show which section is open; phones no longer scroll sideways on New complaint and Rule sets',
    'Safer records: the outcome of a closed complaint changes only after reopening it; editing a Spanish complaint keeps its paused days; overdue notices follow the deadline in force; an erasure request also clears names and reasons from the timeline and linked records',
    'Typing the reason for a delay changes only that sentence of the holding letter; imports ask for the closing date of closed complaints and keep Excel dates on the right day',
    'The walkthrough video now loads only when you press play; the demo banner and tour take less room on phones and laptops; the demo links to the customer complaint form',
    '"Time used" on a case no longer counts holidays still to come; report periods read as 01 Jan 2026; a UK complaint offers GBP first for redress',
    'AI case summaries no longer fail on long cases; translation says when a complaint is already in English; rules with no extension say so on the holding letter',
    'A 2-minute video walkthrough on the home page',
    'Holding responses: the longer deadline is described as allowed only in exceptional circumstances beyond the firm\'s control, as PSD2 and DISP require',
    'Regulatory calendar: the last period on the old UK complaints returns (to 31 December 2026)',
    'Security and trust page',
    'Customers can rate how their complaint was handled on their status page; results on Reports',
    'Regulatory calendar and a draft complaints-handling policy written from the firm\'s settings, on Reports',
    'Remediation: payment file for finance and customer letters ready to send',
    'AI translation of complaints written in other languages, shown beside the original',
    'Estimated FOS case fees on the Ombudsman page',
    'UK APP scam reimbursement claims: 5 and 35 business-day clocks, £85,000 cap, excess and vulnerability rules, receiving firm\'s half',
    'Root causes: actions with owners and evidence, and a check 90 days later that complaints went down',
    'Phone-friendly complaint queue',
    'Guided tour for each demo role, and a role switcher in the demo banner',
    'Case-study page: the rules Redress enforces and how it is tested',
    'Open complaints by age and country on Reports',
    'Dates always shown and typed as dd/mm/yyyy, whatever the browser',
    'QA approval asks for confirmation and takes an optional comment',
    'Customer status page in 14 languages',
    'Ombudsman cases: referrals, file deadlines and a fingerprinted case file',
    'Netherlands AFM complaints report (KUR) as a ready-to-upload XML file',
    'AI letter checker, case summaries and complaint themes, with every AI call logged',
    'Restricted cases visible only to the people who need them',
    'Payment disputes: next-business-day refund clock for unauthorised payments, and chargebacks',
    'Remediation programmes for putting things right for everyone affected',
    'UK FCA complaints return (COM001) draft, Consumer Duty outcomes and systemic-issue alerts',
    'Country packs for the UK, Ireland, France and Spain: deadlines, required letter content and checks before sending',
    'Saved queue views, and a one-click live demo with four roles',
  ] },
  { month: 'October and November 2026', items: [
    'Queue with per-country regulatory clocks and bulk actions',
    'Four-eyes QA approval and sampling scorecards',
    'Ombudsman (ADR) escalation tracking and in-app notifications',
    'Public complaint form, append-only audit log, board and regulatory packs',
    'AI triage copilot: flags complaints and vulnerability; a person always decides',
  ] },
];

function Changelog() {
  return <div className="min-h-screen bg-background">
    <header className="mx-auto max-w-3xl px-5 py-6"><Link to="/" aria-label="Redress home"><Logo /></Link></header>
    <main id="main-content" tabIndex={-1} className="mx-auto max-w-3xl px-5 pb-16">
      <h1 className="font-display text-4xl font-semibold">What's new</h1>
      <p className="mt-3 text-muted-foreground">Recent changes to Redress, newest first.</p>
      {CHANGES.map(c => <section key={c.month} className="mt-10"><h2 className="font-display text-2xl font-semibold">{c.month}</h2><ul className="mt-4 list-disc space-y-2 pl-5 leading-relaxed">{c.items.map(i => <li key={i}>{i}</li>)}</ul></section>)}
      <p className="mt-12"><Link to="/" hash="demo" className="text-primary underline">Try the live demo</Link></p>
    </main>
    <footer className="mx-auto max-w-3xl border-t px-5 py-6 text-xs text-muted-foreground">{COPYRIGHT_NOTICE}</footer>
  </div>;
}
