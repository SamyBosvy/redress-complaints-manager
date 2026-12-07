import { cn } from '@/lib/utils';
import { formatDay } from '@/lib/dates';
import { deadlineTrack, type TrackInput, type TrackItem } from '@/lib/deadline-track';

const dot: Record<TrackItem['tone'], string> = { ok: 'bg-success border-success', late: 'bg-destructive border-destructive', neutral: 'bg-primary border-primary' };
const word: Record<TrackItem['tone'], string> = { ok: 'on time', late: 'late', neutral: '' };
/** Keep labels inside the track at its edges. */
const anchor = (pos: number) => (pos < 8 ? 'translate-x-0 text-left' : pos > 92 ? '-translate-x-full text-right' : '-translate-x-1/2 text-center');

/** Case journey: events below the line, deadlines above, today as a dashed marker. */
export function DeadlineTrack({ c, today = new Date().toISOString().slice(0, 10) }: { c: TrackInput; today?: string }) {
  const t = deadlineTrack(c, today);
  if (!t) return null;
  const deadlines = t.items.filter(i => i.kind === 'deadline');
  const events = t.items.filter(i => i.kind !== 'deadline');
  return <section aria-labelledby="journey-title" className="mt-4 rounded-lg border bg-card px-5 pb-4 pt-4">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h2 id="journey-title" className="text-sm font-semibold">Case journey</h2>
      <p className="text-xs text-muted-foreground"><span className="mr-3 inline-flex items-center gap-1"><span className="inline-block size-2 rounded-full bg-success" />On time</span><span className="mr-3 inline-flex items-center gap-1"><span className="inline-block size-2 rounded-full bg-destructive" />Late</span><span className="inline-flex items-center gap-1"><span className="inline-block h-2.5 w-px bg-foreground/60" />Deadline</span></p>
    </div>
    <div aria-hidden="true" className="relative mx-2 mt-3 h-32 sm:mx-6">
      {/* deadline labels in two rows above the line, so close dates don't overlap */}
      {deadlines.map((d, i) => <div key={d.key} className="absolute top-0" style={{ left: `${d.pos}%` }}>
        <div className={cn('absolute whitespace-nowrap text-[11px] leading-tight text-muted-foreground', anchor(d.pos))} style={{ top: i % 2 ? 18 : 0 }}><span className="font-medium text-foreground">{d.label}</span> · {formatDay(d.date)}</div>
        <div className="absolute w-px bg-foreground/50" style={{ top: i % 2 ? 34 : 16, height: i % 2 ? 22 : 40 }} />
      </div>)}
      <div className="absolute inset-x-0 top-[58px] h-1 rounded-full bg-muted" />
      {events.map((e, i) => <div key={e.key} className="absolute top-[52px]" style={{ left: `${e.pos}%` }}>
        {e.kind === 'today'
          ? <div className={cn('absolute -translate-x-1/2 border-l-2 border-dashed', e.tone === 'late' ? 'border-destructive' : 'border-foreground/60')} style={{ top: -6, height: 28 }} />
          : <div className={cn('absolute size-4 -translate-x-1/2 rounded-full border-2 ring-4 ring-card', dot[e.tone])} />}
        <div className={cn('absolute whitespace-nowrap text-[11px] leading-tight', anchor(e.pos), e.tone === 'late' ? 'text-destructive' : 'text-muted-foreground')} style={{ top: i % 2 ? 42 : 24 }}>
          <span className={cn('font-medium', e.tone === 'late' ? 'text-destructive' : 'text-foreground')}>{e.label}</span> · {formatDay(e.date)}
        </div>
      </div>)}
    </div>
    {/* the same journey as text, for screen readers */}
    <ol className="sr-only">{t.items.map(i => <li key={i.key}>{i.label}: {formatDay(i.date)}{i.kind === 'deadline' ? ' (deadline)' : word[i.tone] ? ` (${word[i.tone]})` : ''}</li>)}</ol>
  </section>;
}
