import { describe, expect, it } from 'vitest';
import { PAUSE_MAX_DAYS, languageIssue, pauseState, phoneWarning } from './spain';
import { ackIssues } from './ack-rules';

describe('Spain pack (Ley 44/2002 as amended by Ley 10/2025)', () => {
  it('gives the customer 10 natural days while the clock is paused', () => {
    expect(PAUSE_MAX_DAYS).toBe(10);
    expect(pauseState('2026-12-01', '2026-12-04')).toMatchObject({ elapsed: 3, end: '2026-12-11', expired: false });
    expect(pauseState('2026-12-01', '2026-12-11')).toMatchObject({ elapsed: 10, expired: true });
    expect(pauseState('2026-12-01', '2026-12-11').note).toMatch(/withdrawn/);
  });
  it('warns about phone complaints and a letter in another language, only for Spain', () => {
    expect(phoneWarning('ES', 'phone')).toMatch(/29 ter\.1/);
    expect(phoneWarning('ES', 'email')).toBeNull();
    expect(phoneWarning('FR', 'phone')).toBeNull();
    expect(languageIssue('ES', 'es', 'en')).toMatch(/29 septies\.4/);
    expect(languageIssue('ES', 'ca', 'ca')).toBeNull();
    expect(languageIssue('IE', 'es', 'en')).toBeNull();
  });
  it('acknowledgement needs the identifying key, the filing date and the deadline', () => {
    const ctx = { country: 'ES', reference: 'RDR-2026-000007', dateReceived: '02 Dec 2026', finalDeadline: '02 Jan 2027', routeOpen: true };
    expect(ackIssues('Su reclamación RDR-2026-000007 del 02 Dec 2026; respuesta antes del 02 Jan 2027.', ctx)).toEqual([]);
    expect(ackIssues('Su reclamación RDR-2026-000007.', ctx).map(i => i.check)).toEqual(['filed', 'deadline']);
  });
});
