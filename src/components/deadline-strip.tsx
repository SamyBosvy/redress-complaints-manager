import { CircleCheck, Clock, CircleAlert, CirclePause } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatDay } from '@/lib/dates';
import { clockProgress } from '@/lib/queue';
import { deadlineSummary, type DeadlineSummaryInput } from '@/lib/deadline-summary';
import type { ClockTone } from '@/lib/complaints';

const panel: Record<ClockTone, string> = {
  ok: 'border-success/30 bg-success/5', risk: 'border-warning/40 bg-warning/10',
  overdue: 'border-destructive/30 bg-destructive/5', stopped: 'bg-muted/40',
};
const text: Record<ClockTone, string> = { ok: 'text-success', risk: 'text-warning', overdue: 'text-destructive', stopped: 'text-muted-foreground' };
const bar: Record<ClockTone, string> = { ok: 'bg-success', risk: 'bg-warning', overdue: 'bg-destructive', stopped: 'bg-muted-foreground' };

/** Case-page summary of the regulatory clock: the first thing a handler sees under the customer's name. */
export function DeadlineStrip({ c, receivedAt, paused = false, today = new Date().toISOString().slice(0, 10) }: { c: DeadlineSummaryInput; receivedAt: string | null; paused?: boolean; today?: string }) {
  const base = deadlineSummary(c, today);
  // An open pause (Spain) freezes the countdown: say so instead of showing it running.
  const s = paused && base.tone !== 'stopped' ? { ...base, tone: 'stopped' as const, headline: 'Clock paused', detail: `${base.headline} when it resumes · ${base.detail} (moves by the days paused)` } : base;
  const progress = clockProgress(receivedAt, s.due, c.days_left, c.status);
  const Icon = s.tone === 'stopped' ? CirclePause : s.tone === 'overdue' ? CircleAlert : c.status === 'closed' ? CircleCheck : Clock;
  return <section aria-label="Deadline" className={cn('mt-4 flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg border px-4 py-3', panel[s.tone])}>
    <div className="flex min-w-0 items-center gap-3">
      <Icon aria-hidden="true" className={cn('size-6 shrink-0', text[s.tone])} />
      <div className="min-w-0">
        <p className={cn('text-lg font-semibold leading-tight tabular', text[s.tone])}>{s.headline}</p>
        <p className="text-sm text-muted-foreground tabular">{s.detail}</p>
      </div>
    </div>
    {s.ack && s.ackDue && <span className={cn('rounded px-2 py-1 text-xs font-medium tabular', s.ack === 'overdue' ? 'bg-destructive/8 text-destructive' : 'bg-warning/10 text-warning')}>Acknowledgement {s.ack === 'overdue' ? 'overdue' : 'due'} {formatDay(s.ackDue)}</span>}
    {progress !== null && <div className="ml-auto w-full min-w-40 sm:w-56">
      <div className="mb-1 flex justify-between text-xs text-muted-foreground tabular"><span>Time used</span><span>{Math.round(progress * 100)}%</span></div>
      <div role="progressbar" aria-label="Share of the deadline used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)} className="h-1.5 overflow-hidden rounded-full bg-background">
        <div className={cn('h-full rounded-full', bar[s.tone])} style={{ width: `${Math.round(progress * 100)}%` }} />
      </div>
    </div>}
  </section>;
}
