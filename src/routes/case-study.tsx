import { createFileRoute, Link } from '@tanstack/react-router';
import { ArrowRight, Github } from 'lucide-react';
import { Logo } from '@/components/logo';
import { Button } from '@/components/ui/button';
import { privacyHead } from '@/lib/privacy';
import { getRequestOrigin } from '@/lib/origin.functions';
import { PORTFOLIO } from '@/lib/portfolio';
import { COPYRIGHT_NOTICE } from '@/lib/legal';

export const Route = createFileRoute('/case-study')({
  staticData: { sitemap: true },
  loader: () => getRequestOrigin(),
  head: ({ loaderData }) => privacyHead('Case study', 'How and why Redress was built: the complaints problem, the design decisions, the rules it enforces and how it is tested.', loaderData),
  component: CaseStudy,
});

const RULES: [string, string, string][] = [
  ['PSD2 art. 101 / EBA guidelines', '15 business days to answer a payment-services complaint; up to 35 only in exceptional circumstances beyond the firm\'s control, explained in a holding letter', 'Per-country clocks set by the database on every complaint, with each country\'s public holidays'],
  ['UK FCA DISP 1.6', '8 weeks for other complaints; FOS referral wording', 'Rule sets per country and product; final letters get the official FOS wording automatically'],
  ['UK FCA DISP 1.5', 'Summary resolution within 3 business days', 'Fast-resolution lane with evidence of acceptance and the right letter'],
  ['UK FCA PS25/19', 'New consolidated complaints return from 2027', 'Draft COM001 return built from the cases, with timeliness buckets and vulnerability data'],
  ['UK Consumer Duty (PRIN 2A)', 'Monitor outcomes, especially for vulnerable customers', 'Outcome tags and a vulnerable-vs-other comparison for the board'],
  ['UK DISP 1.3.3R', 'Spot recurring problems and put them right for everyone', 'Systemic-issue alerts and remediation programmes that include customers who never complained'],
  ['Ireland CPC 2025', '5/20/40 working days, progress updates, the 40-day notice', 'Irish rule set, update reminders and checks before the letter can be sent'],
  ['France ACPR 2022-R-01', 'Deadline from the sending date; name the médiateur', 'Sending-date field and a letter check that refuses a reply without the mediator route'],
  ['Spain Ley 10/2025', 'Clock pause while the customer completes the file', 'Audited pause and resume that moves the deadline correctly'],
  ['PSD2 art. 73', 'Refund unauthorised payments by the next business day', 'Separate refund clock, with the only lawful exception recorded'],
  ['EU AI Act / FCA AI guidance', 'Human oversight and logs of AI use', 'Every AI call logged (without customer text); a person decides and sends everything'],
];

function CaseStudy() {
  return <div className="min-h-screen bg-background">
    <header className="mx-auto flex max-w-4xl items-center justify-between gap-4 px-5 py-6"><Link to="/" aria-label="Redress home"><Logo /></Link><Button asChild size="sm"><Link to="/" hash="demo">Try the live demo<ArrowRight aria-hidden="true" className="size-4" /></Link></Button></header>
    <main id="main-content" tabIndex={-1} className="mx-auto max-w-4xl px-5 pb-16">
      <p className="text-sm font-medium text-primary">Case study</p>
      <h1 className="mt-3 font-display text-4xl font-semibold leading-tight">Building a complaints tool that the rules can't be argued with</h1>
      <p className="mt-5 text-lg leading-relaxed text-muted-foreground">By {PORTFOLIO.author}, former EU/UK Complaints Manager at Square/Block, law graduate.</p>

      <Section title="The problem">
        <p>A payment firm operating across Europe answers complaints under different deadlines in every country, sometimes two in the same country depending on the product. Each regulator expects specific wording in the letters, proof of when each step happened, and evidence that the firm learns from what goes wrong.</p>
        <p>When that knowledge lives in people's heads, spreadsheets and template folders, the risks are a missed deadline, a letter without the right ombudsman wording, or a repeated problem nobody connects. Redress puts those rules in the system itself.</p>
      </Section>

      <Section title="Design decisions">
        <ul className="list-disc space-y-2 pl-5">
          <li><strong>The database enforces the rules, not the screen.</strong> Deadlines, status changes, four-eyes approval and the audit trail are enforced in PostgreSQL, so no button, script or bug in the interface can skip a step.</li>
          <li><strong>One source of truth for every clock.</strong> The queue, the case page, My day and the reports all read the same deadline, so they never disagree.</li>
          <li><strong>A person decides.</strong> The AI flags whether a message is a complaint, spots vulnerability, checks letters and summarises cases. It never answers a complaint or a vulnerable customer, and nothing is sent automatically.</li>
          <li><strong>Evidence first.</strong> Every change is in an append-only audit log; exports carry a checksum; ombudsman case files are fingerprinted.</li>
          <li><strong>Hard isolation between firms.</strong> Every row belongs to one firm and row-level security keeps firms apart in the database.</li>
        </ul>
      </Section>

      <Section title="From regulation to feature">
        <div className="table-scroll overflow-x-auto rounded-lg border"><table className="w-full text-left text-sm"><thead className="bg-muted/50"><tr><th scope="col" className="px-3 py-2 font-medium">Rule</th><th scope="col" className="px-3 py-2 font-medium">What it asks</th><th scope="col" className="px-3 py-2 font-medium">What Redress does</th></tr></thead>
          <tbody>{RULES.map(([rule, ask, does]) => <tr key={rule} className="border-t align-top"><td className="px-3 py-3 font-medium">{rule}</td><td className="px-3 py-3 text-muted-foreground">{ask}</td><td className="px-3 py-3">{does}</td></tr>)}</tbody></table></div>
      </Section>

      <Section title="How it's built">
        <ul className="list-disc space-y-2 pl-5">
          <li>React 19 and TypeScript on TanStack Start, with server functions for anything that needs a secret.</li>
          <li>PostgreSQL with row-level security, triggers and over 90 versioned migrations.</li>
          <li>Letters and reports as PDFs with an embedded Unicode font, CSV exports safe against formula injection.</li>
          <li>Public complaint form and customer status page in 14 languages.</li>
        </ul>
      </Section>

      <Section title="How it's tested">
        <p>Over 1,400 automated tests. Many run the real SQL migrations in a local PostgreSQL to prove the rules hold: a Complaints Manager can't approve their own letter, a restricted case stays hidden, a deadline lands on the right day across Christmas in Ireland. The suite runs in two time zones to catch date bugs.</p>
      </Section>

      <Section title="See it">
        <div className="flex flex-wrap gap-3"><Button asChild><Link to="/" hash="demo">Try the live demo<ArrowRight aria-hidden="true" className="size-4" /></Link></Button>{PORTFOLIO.githubUrl && <Button asChild variant="outline"><a href={PORTFOLIO.githubUrl} target="_blank" rel="noreferrer"><Github aria-hidden="true" className="size-4" />View the code</a></Button>}</div>
      </Section>
    </main>
    <footer className="mx-auto max-w-4xl border-t px-5 py-6 text-xs text-muted-foreground">{COPYRIGHT_NOTICE}</footer>
  </div>;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="mt-12"><h2 className="font-display text-2xl font-semibold">{title}</h2><div className="mt-4 space-y-4 leading-relaxed">{children}</div></section>;
}
