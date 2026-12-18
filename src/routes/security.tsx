import { createFileRoute, Link } from '@tanstack/react-router';
import { Logo } from '@/components/logo';
import { privacyHead } from '@/lib/privacy';
import { getRequestOrigin } from '@/lib/origin.functions';
import { COPYRIGHT_NOTICE } from '@/lib/legal';

export const Route = createFileRoute('/security')({
  staticData: { sitemap: true },
  loader: () => getRequestOrigin(),
  head: ({ loaderData }) => privacyHead('Security and trust', 'How Redress protects complaint data, and what a firm would need for its due diligence.', loaderData),
  component: Security,
});

const SECTIONS: { title: string; items: string[] }[] = [
  { title: 'Access and isolation', items: [
    'Each firm\'s data is separated in the database itself with row-level security; a bug in the interface cannot show one firm another\'s complaints.',
    'Five roles (Org Admin, Team Lead, Complaints Manager, QA Reviewer, Compliance read-only), checked by the database on every read and write.',
    'Restricted cases are visible only to the people named on them, their handler and supervisors.',
    'Optional two-factor sign-in (authenticator app) with recovery codes, session list with sign-out of other devices, and automatic sign-out after inactivity.',
  ] },
  { title: 'Evidence and integrity', items: [
    'Every change to every table is written to an append-only audit log by a database trigger; edits and deletions of the log are blocked for everyone.',
    'Audit exports carry a SHA-256 checksum; ombudsman case files are fingerprinted so the file sent can be proven later.',
    'Regulatory deadlines, letters, QA approval and closure rules are enforced in the database, so no client can skip a step.',
  ] },
  { title: 'Personal data', items: [
    'Configurable retention (six years after closure by default) with automatic anonymisation, legal holds, subject-access exports and working-record erasure.',
    'Files are kept in private storage and opened through short-lived signed links.',
    'No analytics or advertising trackers; fonts are served from the app itself.',
    'AI features are off by default per firm. Customer names and identifiers are replaced before any text reaches the model, every AI call is logged without the text, and a person decides and sends everything.',
  ] },
  { title: 'For a firm\'s due diligence (DORA / outsourcing)', items: [
    'Hosting, database and file storage: a managed cloud platform. A production deployment would name the provider, the data location and every sub-processor in the contract.',
    'Exit: Org Admins can export all of their firm\'s data at any time, including files.',
    'Not yet available in this portfolio demo: single sign-on (SAML), a signed data processing agreement, penetration-test reports and an uptime commitment.',
  ] },
];

function Security() {
  return <div className="min-h-screen bg-background">
    <header className="mx-auto max-w-3xl px-5 py-6"><Link to="/" aria-label="Redress home"><Logo /></Link></header>
    <main id="main-content" tabIndex={-1} className="mx-auto max-w-3xl px-5 pb-16">
      <h1 className="font-display text-4xl font-semibold">Security and trust</h1>
      <p className="mt-3 text-muted-foreground">What Redress does to keep complaint data safe and provable. Redress is a portfolio project; the demo holds only fictional data.</p>
      {SECTIONS.map(s => <section key={s.title} className="mt-10"><h2 className="font-display text-2xl font-semibold">{s.title}</h2><ul className="mt-4 list-disc space-y-2 pl-5 leading-relaxed">{s.items.map(i => <li key={i}>{i}</li>)}</ul></section>)}
      <p className="mt-12 flex flex-wrap gap-5 text-sm"><Link to="/privacy" className="text-primary underline">Privacy notice</Link><Link to="/dpa" className="text-primary underline">Data processing</Link><Link to="/case-study" className="text-primary underline">Case study</Link></p>
    </main>
    <footer className="mx-auto max-w-3xl border-t px-5 py-6 text-xs text-muted-foreground">{COPYRIGHT_NOTICE}</footer>
  </div>;
}
