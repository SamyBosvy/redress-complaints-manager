import { describe, expect, it } from 'vitest';
import { deadlineSummary, type DeadlineSummaryInput } from './deadline-summary';

const base: DeadlineSummaryInput = { status: 'under_investigation', days_left: 8, final_due: '2026-12-18', extended_due: '2027-01-22', holding_sent_at: null, ack_due: '2026-11-25', closed_at: null, resolved_within_deadline: null };
const today = '2026-12-05';

describe('deadlineSummary', () => {
  it('counts down running clocks with the queue tones', () => {
    expect(deadlineSummary(base, today)).toMatchObject({ tone: 'ok', headline: '8 business days left', detail: 'Final response due 18 Dec 2026', due: '2026-12-18' });
    expect(deadlineSummary({ ...base, days_left: 1 }, today)).toMatchObject({ tone: 'risk', headline: '1 business day left' });
    expect(deadlineSummary({ ...base, days_left: 0 }, today)).toMatchObject({ tone: 'risk', headline: 'Due today' });
    expect(deadlineSummary({ ...base, days_left: -3 }, today)).toMatchObject({ tone: 'overdue', headline: '3 business days overdue' });
  });
  it('switches to the extended deadline once a holding response is sent', () => {
    expect(deadlineSummary({ ...base, status: 'holding_response_sent', holding_sent_at: '2026-12-01T10:00:00Z', days_left: 30 }, today))
      .toMatchObject({ detail: 'Extended deadline 22 Jan 2027 (holding response sent)', due: '2027-01-22' });
  });
  it('flags a pending acknowledgement only while Received', () => {
    expect(deadlineSummary({ ...base, status: 'received', ack_due: '2026-12-08' }, today)).toMatchObject({ ack: 'due', ackDue: '2026-12-08' });
    expect(deadlineSummary({ ...base, status: 'received', ack_due: '2026-12-01' }, today)).toMatchObject({ ack: 'overdue' });
    expect(deadlineSummary(base, today)).toMatchObject({ ack: null, ackDue: null });
  });
  it('reports closed cases against the deadline', () => {
    const closed = { ...base, status: 'closed' as const, days_left: 4, closed_at: '2026-12-03T09:00:00Z' };
    expect(deadlineSummary({ ...closed, resolved_within_deadline: true }, today)).toMatchObject({ tone: 'ok', headline: 'Closed on time', detail: 'Closed 03 Dec 2026 · deadline 18 Dec 2026' });
    expect(deadlineSummary({ ...closed, resolved_within_deadline: false }, today)).toMatchObject({ tone: 'overdue', headline: 'Closed after the deadline' });
    expect(deadlineSummary({ ...closed, resolved_within_deadline: null }, today)).toMatchObject({ tone: 'stopped', headline: 'Closed' });
  });
  it('shows a stopped clock for final response sent and ADR', () => {
    expect(deadlineSummary({ ...base, status: 'final_response_sent' }, today)).toMatchObject({ tone: 'stopped', headline: 'Clock stopped · Final response sent', detail: 'Deadline was 18 Dec 2026' });
    expect(deadlineSummary({ ...base, status: 'escalated_to_adr', final_due: null }, today)).toMatchObject({ detail: 'No deadline set' });
  });
});
