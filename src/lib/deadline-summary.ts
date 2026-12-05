import { CLOCK_RUNNING, STATUSES, clockTone, type ClockTone, type Status } from './complaints';
import { ackState, type AckState } from './queue';
import { formatDay } from './dates';

export type DeadlineSummaryInput = {
  status: Status; days_left: number | null; final_due: string | null; extended_due: string | null;
  holding_sent_at: string | null; ack_due: string | null; closed_at: string | null; resolved_within_deadline: boolean | null;
};
export type DeadlineSummary = { tone: ClockTone; headline: string; detail: string; ack: AckState; ackDue: string | null; due: string | null };

const days = (n: number) => `${n} business day${n === 1 ? '' : 's'}`;

/** Headline for the case-page deadline strip. Running clocks reuse clockTone; closed cases use the report's resolved_within_deadline rule. */
export function deadlineSummary(c: DeadlineSummaryInput, today: string): DeadlineSummary {
  const extended = Boolean(c.holding_sent_at && c.extended_due);
  const due = extended ? c.extended_due : c.final_due;
  const dueText = due ? `${extended ? 'Extended deadline' : 'Final response due'} ${formatDay(due)}${extended ? ' (holding response sent)' : ''}` : 'No deadline set';
  const ack = ackState(c.status, c.ack_due, today);
  const base = { ack, ackDue: ack ? c.ack_due : null, due };
  if (CLOCK_RUNNING.includes(c.status) && c.days_left !== null) {
    const n = c.days_left;
    const headline = n < 0 ? `${days(Math.abs(n))} overdue` : n === 0 ? 'Due today' : `${days(n)} left`;
    return { ...base, tone: clockTone(n, c.status), headline, detail: dueText };
  }
  if (c.status === 'closed' && c.closed_at) {
    const closed = `Closed ${formatDay(c.closed_at)}`;
    const detail = due ? `${closed} · deadline ${formatDay(due)}` : closed;
    if (c.resolved_within_deadline === true) return { ...base, tone: 'ok', headline: 'Closed on time', detail };
    if (c.resolved_within_deadline === false) return { ...base, tone: 'overdue', headline: 'Closed after the deadline', detail };
    return { ...base, tone: 'stopped', headline: 'Closed', detail };
  }
  return { ...base, tone: 'stopped', headline: `Clock stopped · ${STATUSES[c.status]}`, detail: due ? `Deadline was ${formatDay(due)}` : 'No deadline set' };
}
