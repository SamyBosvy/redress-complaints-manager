import { describe, expect, it } from 'vitest';
import { fortyDayIssues, updateState } from './ireland';
import { presetsFor } from './deadline-rules';
import { composerGroups, statusAfterLetter } from './letters';

describe('Ireland pack (CPC 2025 Reg 105(4))', () => {
  it('words the next progress update', () => {
    expect(updateState(null, '2026-12-08')).toBeNull();
    expect(updateState('2026-12-07', '2026-12-08')).toMatchObject({ tone: 'destructive', label: 'Progress update overdue' });
    expect(updateState('2026-12-08', '2026-12-08')).toMatchObject({ tone: 'warning', label: 'Progress update due today' });
    expect(updateState('2026-12-10', '2026-12-08')).toMatchObject({ tone: 'warning', label: 'Progress update due in 2 days' });
    expect(updateState('2026-12-30', '2026-12-08')).toMatchObject({ tone: 'muted' });
  });
  it('checks the 40-working-day letter: anticipated date and ombudsman details', () => {
    const ctx = { adrName: 'Financial Services and Pensions Ombudsman', adrContact: 'Lincoln House, Dublin 2', routeOpen: true };
    const ok = 'We now expect to reply by 15 Feb 2027. You can refer it to the Financial Services and Pensions Ombudsman at Lincoln House, Dublin 2.';
    expect(fortyDayIssues(ok, ctx)).toEqual([]);
    expect(fortyDayIssues('We need more time.', ctx).map(i => i.label)).toEqual(['When you expect to resolve the complaint', 'The right to go to the ombudsman, with its contact details']);
    expect(fortyDayIssues('We now expect to reply by 15 Feb 2027.', { ...ctx, routeOpen: false })).toEqual([]);
  });
  it('only the Irish CPC rule requires updates; the letter is offered only there and changes no status', () => {
    expect(presetsFor('IE').find(p => p.scope === 'other')?.update_days).toBe(20);
    for (const cc of ['GB', 'FR', 'ES', 'PL', 'NL']) for (const p of presetsFor(cc)) expect(p.update_days).toBeUndefined();
    const kinds = (on?: boolean) => composerGroups([], 'IE', on)[0]!.options.map(o => o.value);
    expect(kinds(true)).toContain('progress_update');
    expect(kinds(false)).not.toContain('progress_update');
    expect(composerGroups([])[0]!.options.map(o => o.value)).toContain('progress_update');
    expect(statusAfterLetter('progress_update', 'under_investigation')).toBeNull();
  });
});
