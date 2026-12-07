import { describe, expect, it } from 'vitest';
import { deadlineTrack } from './deadline-track';

describe('deadline track', () => {
  it('plots events against deadlines and marks late ones', () => {
    const t = deadlineTrack({ received_at: '2026-11-02T10:00:00Z', ack_due: '2026-11-03', acknowledged_at: '2026-11-04T09:00:00Z', final_due: '2026-11-23', extended_due: '2026-12-21', holding_sent_at: '2026-11-20T12:00:00Z', final_sent_at: '2026-12-18T09:00:00Z', closed_at: '2026-12-19T09:00:00Z', status: 'closed' }, '2026-12-30')!;
    expect(t.start).toBe('2026-11-02'); expect(t.end).toBe('2026-12-21');
    const by = Object.fromEntries(t.items.map(i => [i.key, i]));
    expect(by['ack']!.tone).toBe('late');
    expect(by['holding']!.tone).toBe('ok');
    expect(by['final']!.tone).toBe('ok');
    expect(by['final_due']!.label).toBe('Original deadline');
    expect(by['received']!.pos).toBe(0); expect(by['extended_due']!.pos).toBe(100);
    expect(t.items.some(i => i.kind === 'today')).toBe(false);
  });
  it('shows today on an open case and flags it once the deadline has passed', () => {
    const t = deadlineTrack({ received_at: '2026-11-13T13:00:00Z', ack_due: '2026-11-16', final_due: '2026-12-04', status: 'under_investigation' }, '2026-12-08')!;
    const today = t.items.find(i => i.kind === 'today')!;
    expect(today.tone).toBe('late'); expect(today.pos).toBe(100);
    expect(t.items.find(i => i.key === 'extended_due')).toBeUndefined();
  });
  it('needs a received date', () => { expect(deadlineTrack({ received_at: null }, '2026-12-08')).toBeNull(); });
});
