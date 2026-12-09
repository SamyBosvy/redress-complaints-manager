// Real screenshots of the live demo firm (Northwind Payments EMI, fictional data), taken 9 Dec 2026.
// Retake them if the queue, case page or MI dashboard changes visibly.
const shots = {
  queue: { src: '/screenshots/queue.webp', width: 1370, height: 756, alt: 'Complaint queue in the demo: complaints from five countries with flags, status, handler and business days left, one overdue in red, a paused Spanish clock, high-priority and vulnerable customers flagged.' },
  case: { src: '/screenshots/case.webp', width: 1370, height: 850, alt: 'A demo complaint three business days overdue: deadline strip, case journey, handling, complaint details, AI summary and customer link panels.' },
  mi: { src: '/screenshots/mi.webp', width: 1370, height: 712, alt: 'Reports in the demo: 44 complaints received, 60% upheld or partly upheld, 100% resolved within deadline, 88.6% acknowledged on time, with possible systemic issues, AI complaint themes and unauthorised payments sections.' },
} as const;

function Shot({ shot, caption }: { shot: (typeof shots)[keyof typeof shots]; caption: string }) {
  return <figure className="min-w-0">
    <div className="overflow-hidden rounded-lg border bg-card shadow-sm">
      <img src={shot.src} width={shot.width} height={shot.height} alt={shot.alt} loading="lazy" decoding="async" className="block h-auto w-full" />
    </div>
    <figcaption className="mt-3 text-sm text-muted-foreground">{caption}</figcaption>
  </figure>;
}

export function MarketingPreview() {
  return <section aria-labelledby="preview-heading" className="border-y bg-muted/40 px-4 py-12 sm:px-6 md:py-16">
    <div className="mx-auto max-w-6xl">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-3">
        <h2 id="preview-heading" className="font-display text-3xl font-semibold">From the queue to the full story.</h2>
        <p className="text-sm text-muted-foreground">Screenshots of the live demo · fictional firm and customers</p>
      </div>
      <Shot shot={shots.queue} caption="The queue: every clock counts business days on the customer's country calendar." />
      <div className="mt-8 grid items-start gap-8 lg:grid-cols-[1.1fr_1fr]">
        <Shot shot={shots.case} caption="A case: deadline in force, who has it, and every step on the timeline." />
        <Shot shot={shots.mi} caption="Reports: volumes, outcomes and deadline performance, with systemic issues and AI themes." />
      </div>
    </div>
  </section>;
}
