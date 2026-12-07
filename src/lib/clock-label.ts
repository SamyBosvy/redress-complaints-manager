import { clockTone, type ClockTone, type Status } from './complaints';

// Queue clock: a real countdown ("2d 4h left": business days still to come, then the hours left today
// in the firm's time zone) and, when the firm sets one, an internal target N business days before
// the regulatory deadline. The regulatory deadline always decides "overdue"; the target only warns earlier.
export type ClockView = { tone: ClockTone; label: string; target: string | null; targetMissed: boolean };

/** Hours left until the end of today in the firm's time zone. */
export function hoursLeftToday(now: Date, zone: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now).map(p => [p.type, p.value]));
  const minutesGone = Number(parts['hour']) * 60 + Number(parts['minute']);
  return Math.max(0, Math.floor((24 * 60 - minutesGone) / 60));
}

export function clockView(daysLeft: number | null, status: Status, opts: { now?: Date; zone?: string; targetDays?: number | null } = {}): ClockView {
  const base = clockTone(daysLeft, status);
  if (base === 'stopped' || daysLeft === null) return { tone: 'stopped', label: '—', target: null, targetMissed: false };
  if (daysLeft < 0) return { tone: 'overdue', label: `${Math.abs(daysLeft)} ${Math.abs(daysLeft) === 1 ? 'day' : 'days'} overdue`, target: null, targetMissed: true };
  const h = hoursLeftToday(opts.now ?? new Date(), opts.zone ?? 'Europe/Dublin');
  // Under an hour left today: say so for "due today", and drop the "0h" from longer countdowns.
  const label = daysLeft === 0 ? `Due today · ${h ? `${h}h left` : 'under 1h left'}` : h ? `${daysLeft}d ${h}h left` : `${daysLeft}d left`;
  const buffer = opts.targetDays && opts.targetDays > 0 ? opts.targetDays : 0;
  if (!buffer) return { tone: base, label, target: null, targetMissed: false };
  const toTarget = daysLeft - buffer;
  const targetMissed = toTarget < 0;
  return {
    tone: targetMissed ? 'risk' : toTarget <= 2 ? 'risk' : 'ok',
    label,
    target: targetMissed ? 'Target missed' : toTarget === 0 ? 'Target today' : `Target in ${toTarget}d`,
    targetMissed,
  };
}
