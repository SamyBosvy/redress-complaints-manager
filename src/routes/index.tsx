import { COPYRIGHT_NOTICE } from '@/lib/legal';
import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/logo";
import { useState } from "react";
import { ArrowRight, CalendarDays, FileText, ClipboardCheck, History, ChartNoAxesCombined, ShieldCheck, Check, Menu, PlayCircle, Github, Linkedin, Bot } from "lucide-react";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Sheet, SheetContent, SheetTitle, SheetDescription, SheetTrigger } from "@/components/ui/sheet";
import { MarketingPreview } from "@/components/marketing-preview";
import { CONTACT_EMAIL } from "@/lib/contact";
import { DemoAccess } from "@/components/demo-access";
import { PORTFOLIO } from "@/lib/portfolio";
import { getRequestOrigin } from "@/lib/origin.functions";

export const Route = createFileRoute("/")({
  staticData: { sitemap: true },
  loader: () => getRequestOrigin(),
  head: ({ loaderData: origin }) => {
    const image = `${origin}/og-image.png`;
    return {
      meta: [
        { title: "Redress — complaints management for payment firms (live demo)" },
        { name: "description", content: "A complaints-management app for EU payment and e-money firms: PSD2 deadlines, four-eyes QA, audit trail and an AI triage copilot. Try the live demo." },
        { property: "og:title", content: "Redress — complaints management for payment firms (live demo)" },
        { property: "og:description", content: "A complaints-management app for EU payment and e-money firms: PSD2 deadlines, four-eyes QA, audit trail and an AI triage copilot. Try the live demo." },
        { property: "og:type", content: "website" },
        { property: "og:image", content: image },
        { property: "og:image:width", content: "1200" },
        { property: "og:image:height", content: "630" },
        { property: "og:image:alt", content: "Redress — every complaint answered fairly, and on time." },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:image", content: image },
      ],
    };
  },
  component: Index,
});

const sections = ["Demo", "Features", "About", "FAQ"] as const;
const features = [
  { icon: CalendarDays, title: "Deadlines without guesswork", description: "Track deadlines per country using business-day calendars and configurable rule sets." },
  { icon: FileText, title: "Letters that cover the essentials", description: "Write letters from templates in any of 14 languages, with ready-made English, French and Spanish starters and ombudsman referral checks." },
  { icon: ClipboardCheck, title: "A second pair of eyes", description: "Review responses through QA and assess sampled cases with scorecards." },
  { icon: History, title: "A record you can rely on", description: "Keep an immutable audit log of actions, enforced at database level." },
  { icon: ChartNoAxesCombined, title: "Reporting, ready to share", description: "Export regulatory reporting packs as CSV and PDF with payments separated by currency." },
  { icon: ShieldCheck, title: "Privacy throughout the lifecycle", description: "Manage retention, legal holds and subject-access exports from your workspace." },
  { icon: Bot, title: "An AI copilot that knows its limits", description: "AI spots complaints and vulnerability in incoming messages; anything that is a complaint, uncertain or vulnerable always goes to a person." },
];
const faqs = [
  ["Is this a real product?", "Redress is a portfolio project by Samy Bosvy. The live demo runs on a fictional e-money firm with fictional customers, and its data resets every day. Nothing you do in the demo reaches a real person."],
  ["Which regulations does it support?", "Redress includes the PSD2 and FCA DISP 15-business-day final-response deadline, the 35-business-day limit for exceptional delays explained in a holding response, and national clocks for other complaints, all counted on each country's business-day calendar. Rule sets are configurable per country and product."],
  ["How is the AI used?", "The triage copilot flags whether an incoming message is a complaint, quotes the words that show it, and spots possible vulnerability. Complaints, uncertain cases and vulnerable customers always go to a person; the AI only drafts replies to ordinary questions, and nothing is sent automatically."],
  ["What is it built with?", "React and TypeScript on TanStack Start, with PostgreSQL. Tenancy, the complaint workflow, four-eyes QA and the audit log are enforced in the database itself, and over 1,400 tests run against the real SQL."],
  ["Can customers submit complaints online?", "Yes. Each firm gets its own public complaint form in 14 languages that it can share or embed on its website."],
];

const PROOF = ["Over 1,400 tests", "UK · IE · FR · ES · NL · PL rules", "PSD2, DISP and CPC 2025 clocks", "Four-eyes QA and audit trail"];

/** Loom share link → embeddable player URL (null when there is no Loom yet). */
/** The video player comes from Loom, so nothing is requested from Loom until the visitor presses play. */
function Walkthrough({ src }: { src: string }) {
  const [playing, setPlaying] = useState(false);
  return <div className="overflow-hidden rounded-xl border bg-card shadow-sm"><div className="relative aspect-video">
    {playing
      ? <iframe src={`${src}&autoplay=1`} title={`Redress walkthrough by ${PORTFOLIO.author}`} allow="autoplay; fullscreen" allowFullScreen className="absolute inset-0 h-full w-full" />
      : <button type="button" onClick={() => setPlaying(true)} className="group absolute inset-0 flex h-full w-full flex-col items-center justify-center gap-3 p-4 text-center">
          <img src="/screenshots/queue.webp" alt="" width={1370} height={755} loading="lazy" className="absolute inset-0 h-full w-full object-cover object-left-top opacity-30" />
          <span className="relative flex size-16 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-transform group-hover:scale-105"><PlayCircle aria-hidden="true" className="size-8" /></span>
          <span className="relative rounded-md bg-background px-3 py-1 text-sm font-semibold text-foreground">Play the 2-minute walkthrough</span>
          <span className="relative rounded-md bg-background px-2 py-0.5 text-xs text-muted-foreground">The video loads from Loom when you press play</span>
        </button>}
  </div></div>;
}
function loomEmbed(url: string | null): string | null {
  const id = url?.match(/loom\.com\/(?:share|embed)\/([a-f0-9]{16,})/i)?.[1];
  return id ? `https://www.loom.com/embed/${id}?hide_owner=true&hide_share=true&hideEmbedTopBar=true` : null;
}

function DemoLink({ label = "Try the live demo" }: { label?: string }) {
  return <Button asChild size="lg" className="min-h-11 whitespace-normal text-center"><a href="#demo">{label}<ArrowRight aria-hidden="true" className="size-4 shrink-0" /></a></Button>;
}

function ProjectLinks() {
  return <div className="flex flex-wrap gap-3">
    {PORTFOLIO.loomUrl && <Button asChild variant="outline" size="lg" className="min-h-11"><a href={PORTFOLIO.loomUrl} target="_blank" rel="noreferrer"><PlayCircle aria-hidden="true" className="size-4" />Watch the walkthrough</a></Button>}
    {PORTFOLIO.githubUrl && <Button asChild variant="outline" size="lg" className="min-h-11"><a href={PORTFOLIO.githubUrl} target="_blank" rel="noreferrer"><Github aria-hidden="true" className="size-4" />View the code</a></Button>}
    {PORTFOLIO.linkedinUrl && <Button asChild variant="outline" size="lg" className="min-h-11"><a href={PORTFOLIO.linkedinUrl} target="_blank" rel="noreferrer"><Linkedin aria-hidden="true" className="size-4" />{PORTFOLIO.author} on LinkedIn</a></Button>}
  </div>;
}

function Index() {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <div className="min-h-screen bg-background">
      <header className="border-b">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <Link to="/" aria-label="Redress home"><Logo className="text-2xl" /></Link>
          <nav aria-label="Main navigation" className="hidden items-center gap-7 md:flex">
            {sections.map(section => <a key={section} href={`#${section.toLowerCase()}`} className="text-sm text-muted-foreground hover:text-primary">{section}</a>)}<Link to="/case-study" className="text-sm text-muted-foreground hover:text-primary">Case study</Link>
          </nav>
          <div className="hidden items-center gap-2 md:flex">
            <Button asChild variant="ghost"><Link to="/auth">Sign in</Link></Button><DemoLink label="Try the demo" />
          </div>
          <div className="flex items-center gap-1 md:hidden">
            <Button asChild variant="ghost"><Link to="/auth">Sign in</Link></Button>
            <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
              <SheetTrigger asChild><Button variant="outline" size="icon" aria-label="Open navigation menu" className="min-h-11 min-w-11"><Menu aria-hidden="true" className="size-5" /></Button></SheetTrigger>
              <SheetContent className="flex w-full max-w-xs flex-col gap-6">
                <SheetTitle>Redress</SheetTitle><SheetDescription className="sr-only">Page navigation and demo access</SheetDescription>
                <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
                  {sections.map(section => <a key={section} href={`#${section.toLowerCase()}`} onClick={() => setMenuOpen(false)} className="py-3 text-foreground hover:text-primary">{section}</a>)}<Link to="/case-study" className="py-3 text-foreground hover:text-primary">Case study</Link>
                </nav>
                <Button asChild className="min-h-12"><a href="#demo" onClick={() => setMenuOpen(false)}>Try the live demo</a></Button>
              </SheetContent>
            </Sheet>
          </div>
        </div>
      </header>
      <main id="main-content" tabIndex={-1}>
        <section className={`mx-auto grid max-w-6xl items-center gap-10 px-4 py-14 sm:px-6 md:py-20 ${loomEmbed(PORTFOLIO.loomUrl) ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]" : ""}`}><div>
          <p className="text-sm font-medium text-primary">Built by a former EU/UK Complaints Manager at Square/Block</p>
          <h1 className="mt-5 max-w-4xl font-display text-4xl font-semibold leading-tight tracking-normal text-foreground sm:text-5xl md:text-6xl">Every complaint answered fairly, and on time.</h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-muted-foreground">Redress helps complaints teams log, track and resolve customer complaints within regulatory deadlines, with a full audit trail. A portfolio project by {PORTFOLIO.author}, with a live demo you can use right now.</p>
          <ul aria-label="At a glance" className="mt-6 flex flex-wrap gap-2 text-xs">{PROOF.map(p => <li key={p} className="rounded-full border bg-card px-3 py-1 text-muted-foreground">{p}</li>)}</ul>
          <div className="mt-8 flex flex-wrap gap-3"><DemoLink /><Button asChild variant="outline" size="lg" className="min-h-11"><Link to="/case-study"><FileText aria-hidden="true" className="size-4" />Read the case study</Link></Button><ProjectLinks /></div>
        </div>{loomEmbed(PORTFOLIO.loomUrl) && <Walkthrough src={loomEmbed(PORTFOLIO.loomUrl)!} />}
        </section>
        <section id="demo" aria-labelledby="demo-heading" className="scroll-mt-6 border-y bg-accent px-4 py-14 sm:px-6">
          <div className="mx-auto grid max-w-6xl gap-8 md:grid-cols-2">
            <div><p className="text-sm font-medium text-accent-foreground">Live demo</p><h2 id="demo-heading" className="mt-3 font-display text-3xl font-semibold tracking-normal">Pick a role and look around.</h2>
              <p className="mt-4 leading-relaxed text-muted-foreground">You join Northwind Payments EMI, a fictional Irish e-money firm serving customers in the UK, Ireland, France, Spain, the Netherlands and Poland, with 44 complaints in every state: new, at risk, overdue, waiting for QA, closed and escalated to the ombudsman. Try sending a holding response as the Complaints Manager, then approve the final response as the QA Reviewer.</p>
              <p className="mt-3 text-sm text-muted-foreground">No sign-up. Fictional customers only. The data resets every day.</p></div>
            <DemoAccess className="rounded-lg border bg-card p-5" />
          </div>
        </section>
        <MarketingPreview />
        <section id="features" aria-labelledby="features-heading" className="mx-auto max-w-6xl scroll-mt-6 px-4 py-16 sm:px-6 md:py-20">
          <p className="text-sm font-medium text-primary">Built for the work</p>
          <h2 id="features-heading" className="mt-3 max-w-2xl font-display text-3xl font-semibold tracking-normal md:text-4xl">The details matter. Keep them together.</h2>
          <div className="mt-10 grid gap-x-10 gap-y-9 sm:grid-cols-2 lg:grid-cols-3">
            {features.map(({ icon: Icon, title, description }) => <article key={title} className="border-t pt-5">
              <Icon aria-hidden="true" className="size-6 text-primary" /><h3 className="mt-4 text-lg font-semibold tracking-normal">{title}</h3><p className="mt-2 text-sm leading-relaxed text-muted-foreground">{description}</p>
            </article>)}
          </div>
        </section>
        <section aria-labelledby="security-heading" className="border-y bg-accent px-4 py-14 sm:px-6">
          <div className="mx-auto grid max-w-6xl gap-8 md:grid-cols-2">
            <div><p className="text-sm font-medium text-accent-foreground">Security &amp; compliance</p><h2 id="security-heading" className="mt-3 font-display text-3xl font-semibold tracking-normal">Clear access. Lasting accountability.</h2></div>
            <ul className="space-y-4 text-sm">
              {["Role-based access for your team", "Each firm’s data isolated at database level with row-level security", "Append-only audit log", "Optional two-factor sign-in", "AI never answers complaints or vulnerable customers"].map(item => <li key={item} className="flex items-start gap-3"><Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-accent-foreground" /><span>{item}</span></li>)}
            </ul>
          </div>
        </section>
        <section id="about" aria-labelledby="about-heading" className="mx-auto max-w-6xl scroll-mt-6 px-4 py-16 sm:px-6 md:py-20">
          <div className="max-w-3xl"><p className="text-sm font-medium text-primary">Why I built this</p><h2 id="about-heading" className="mt-3 font-display text-3xl font-semibold tracking-normal">Built by someone who handled the complaints.</h2>
            <p className="mt-6 text-lg leading-relaxed text-muted-foreground">I'm {PORTFOLIO.author}. I ran EU/UK complaints at Square/Block, and I have a law degree. Redress is the tool I wished my team had: a deadline clock per country, letters that always carry the ombudsman referral, a second pair of eyes on every final response, and a record nobody can edit after the fact.</p>
            <p className="mt-4 text-lg leading-relaxed text-muted-foreground">I designed the workflow from real PSD2 and ombudsman rules, and enforced it in the database rather than the screen, so the app cannot cut corners even when someone tries.</p>
            <div className="mt-8"><ProjectLinks /></div>
          </div>
        </section>
        <section id="faq" aria-labelledby="faq-heading" className="mx-auto max-w-3xl scroll-mt-6 px-4 py-16 sm:px-6 md:py-20">
          <h2 id="faq-heading" className="font-display text-3xl font-semibold tracking-normal md:text-4xl">Frequently asked questions</h2>
          <Accordion type="single" collapsible className="mt-6">
            {faqs.map(([question, answer], index) => <AccordionItem key={question} value={`faq-${index}`}><AccordionTrigger className="min-h-12 gap-4 text-base">{question}</AccordionTrigger><AccordionContent forceMount className="leading-relaxed text-muted-foreground">{answer}</AccordionContent></AccordionItem>)}
          </Accordion>
        </section>
        <section aria-labelledby="cta-heading" className="border-y bg-accent px-4 py-14 sm:px-6">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-8"><div className="max-w-xl"><h2 id="cta-heading" className="font-display text-3xl font-semibold tracking-normal">See it working.</h2><p className="mt-3 text-muted-foreground">Open the live demo in one click, or read the code behind it.</p></div><div className="flex flex-wrap gap-3"><DemoLink /><ProjectLinks /></div></div>
        </section>
      </main>
      <footer className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-6 px-4 py-8 sm:px-6">
        <Logo /><nav aria-label="Footer navigation" className="flex flex-wrap gap-x-6 gap-y-3 text-sm text-muted-foreground"><Link to="/case-study" className="hover:text-primary">Case study</Link><Link to="/changelog" className="hover:text-primary">What&apos;s new</Link><Link to="/security" className="hover:text-primary">Security</Link><Link to="/privacy" className="hover:text-primary">Privacy notice</Link><a href={`mailto:${CONTACT_EMAIL}`} className="break-all hover:text-primary">{CONTACT_EMAIL}</a></nav>
        <p className="w-full text-xs text-muted-foreground">{COPYRIGHT_NOTICE}</p>
      </footer>
    </div>
  );
}
