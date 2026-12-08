import { describe, expect, it } from 'vitest';
import { activeView, canDeleteView, canShareViews, validateViewName, viewSearch, viewToSearch, VIEW_KEYS, type QueueView } from './queue-views';

const view = (p: Partial<QueueView>): QueueView => ({ id: 'v', org_id: 'o', owner: 'me', name: 'Overdue', search: { tab: 'overdue' }, shared: false, ...p });
describe('saved queue views', () => {
  it('saves only simple filters, never the page or report drill-down ids', () => {
    expect(viewSearch({ tab: 'all', status: 'received', page: 3, report_ids: 'a,b', received_from: '2026-01-01', q: '  ' })).toEqual({ tab: 'all', status: 'received' });
  });
  it('opens a view on page one with validated values only', () => {
    expect(viewToSearch({ tab: 'overdue', sort: 'time_left', dir: 'asc' })).toEqual({ tab: 'overdue', sort: 'time_left', dir: 'asc', page: 1 });
    expect(viewToSearch({ tab: 'nonsense' } as never).tab).toBe('all');
    expect(viewToSearch({ ['report_ids' as never]: 'x' } as never)).not.toHaveProperty('report_ids');
  });
  it('recognises the view the queue is showing, whatever the page', () => {
    const vs = [view({ id: 'a', search: { tab: 'overdue' } }), view({ id: 'b', search: { tab: 'all', vulnerable: 'true' } })];
    expect(activeView(vs, { tab: 'all', vulnerable: 'true', page: 2 })?.id).toBe('b');
    expect(activeView(vs, { tab: 'all' })).toBeNull();
  });
  it('lets Team Leads and admins share, and owners or sharers delete', () => {
    expect(canShareViews('complaints_manager')).toBe(true);
    expect(canShareViews('agent')).toBe(false);
    expect(canDeleteView({ owner: 'me', shared: false }, 'me', 'agent')).toBe(true);
    expect(canDeleteView({ owner: 'lead', shared: true }, 'me', 'agent')).toBe(false);
    expect(canDeleteView({ owner: 'lead', shared: true }, 'me', 'org_admin')).toBe(true);
  });
  it('refuses empty, too long and duplicate names (per person)', () => {
    const vs = [view({ name: 'Overdue' }), view({ owner: 'other', name: 'Mine' })];
    expect(validateViewName(' ', vs, 'me')).toMatch(/1–60/);
    expect(validateViewName('x'.repeat(61), vs, 'me')).toMatch(/1–60/);
    expect(validateViewName(' overdue ', vs, 'me')).toMatch(/already/);
    expect(validateViewName('Mine', vs, 'me')).toBeNull();
  });
  it('keeps the same keys as the database check', () => {
    expect([...VIEW_KEYS]).toEqual(['tab', 'q', 'status', 'category', 'product', 'country', 'agent', 'vulnerable', 'sort', 'dir']);
  });
});
