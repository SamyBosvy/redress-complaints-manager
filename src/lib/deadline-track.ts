// The case journey on one line: what happened (received, acknowledged, holding letter, final response,
// closed, ombudsman) plotted against the regulatory deadlines, so timeliness can be audited at a glance.
export type TrackInput = {
  received_at: string | null; acknowledged_at?: string | null; ack_due?: string | null;
  holding_sent_at?: string | null; final_due?: string | null; extended_due?: string | null;
  final_sent_at?: string | null; closed_at?: string | null;
  adr_escalated_on?: string | null; adr_decision_on?: string | null; status?: string | null;
};
export type TrackTone = 'ok' | 'late' | 'neutral';
export type TrackItem = { key: string; label: string; date: string; kind: 'event' | 'deadline' | 'today'; tone: TrackTone; pos: number };
export type Track = { start: string; end: string; items: TrackItem[] };

const day = (v: string | null | undefined) => (v ? v.slice(0, 10) : null);
const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);
const onTime = (done: string | null, due: string | null): TrackTone => (!done || !due ? 'neutral' : done <= due ? 'ok' : 'late');

export function deadlineTrack(c: TrackInput, today: string): Track | null {
  const received = day(c.received_at);
  if (!received) return null;
  const holding = day(c.holding_sent_at), finalSent = day(c.final_sent_at), ack = day(c.acknowledged_at);
  const responseDue = holding ? day(c.extended_due) : day(c.final_due);
  const open = !['closed', 'final_response_sent', 'escalated_to_adr'].includes(c.status ?? '');
  const raw: Omit<TrackItem, 'pos'>[] = [
    { key: 'received', label: 'Received', date: received, kind: 'event', tone: 'neutral' },
    ...(day(c.ack_due) ? [{ key: 'ack_due', label: 'Acknowledgement due', date: day(c.ack_due)!, kind: 'deadline' as const, tone: 'neutral' as const }] : []),
    ...(ack ? [{ key: 'ack', label: 'Acknowledged', date: ack, kind: 'event' as const, tone: onTime(ack, day(c.ack_due)) }] : []),
    ...(day(c.final_due) ? [{ key: 'final_due', label: holding ? 'Original deadline' : 'Final response due', date: day(c.final_due)!, kind: 'deadline' as const, tone: 'neutral' as const }] : []),
    ...(holding ? [{ key: 'holding', label: 'Holding letter', date: holding, kind: 'event' as const, tone: onTime(holding, day(c.final_due)) }] : []),
    ...(holding && day(c.extended_due) ? [{ key: 'extended_due', label: 'Extended deadline', date: day(c.extended_due)!, kind: 'deadline' as const, tone: 'neutral' as const }] : []),
    ...(finalSent ? [{ key: 'final', label: 'Final response', date: finalSent, kind: 'event' as const, tone: onTime(finalSent, responseDue) }] : []),
    ...(day(c.closed_at) ? [{ key: 'closed', label: 'Closed', date: day(c.closed_at)!, kind: 'event' as const, tone: 'neutral' as const }] : []),
    ...(day(c.adr_escalated_on) ? [{ key: 'adr', label: 'Ombudsman', date: day(c.adr_escalated_on)!, kind: 'event' as const, tone: 'neutral' as const }] : []),
    ...(day(c.adr_decision_on) ? [{ key: 'adr_decision', label: 'Ombudsman decision', date: day(c.adr_decision_on)!, kind: 'event' as const, tone: 'neutral' as const }] : []),
    ...(open ? [{ key: 'today', label: 'Today', date: today, kind: 'today' as const, tone: (responseDue && today > responseDue ? 'late' : 'neutral') as TrackTone }] : []),
  ];
  const dates = raw.map(i => i.date);
  const start = dates.reduce((a, b) => (a < b ? a : b));
  const end = dates.reduce((a, b) => (a > b ? a : b));
  const span = Math.max(1, ms(end) - ms(start));
  const items = raw
    .map(i => ({ ...i, pos: Math.round(((ms(i.date) - ms(start)) / span) * 1000) / 10 }))
    .sort((a, b) => a.pos - b.pos || (a.kind === 'deadline' ? -1 : 1));
  return { start, end, items };
}
