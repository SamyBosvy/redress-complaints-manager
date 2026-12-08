import { queryOptions } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { parseQueueSearch, type QueueSearch } from './queue';
import type { AppRole } from './org';

/** Queue search keys a saved view keeps (mirrors public.queue_view_search_ok, migration 0066). Page and report drill-down ids are never saved. */
export const VIEW_KEYS = ['tab', 'q', 'status', 'category', 'product', 'country', 'agent', 'vulnerable', 'sort', 'dir'] as const;
export type ViewSearch = Partial<Record<(typeof VIEW_KEYS)[number], string>>;
export interface QueueView { id: string; org_id: string; owner: string; name: string; search: ViewSearch; shared: boolean }

/** The savable part of the current queue search, as strings. */
export function viewSearch(s: QueueSearch): ViewSearch {
  const out: ViewSearch = {};
  for (const k of VIEW_KEYS) { const v = s[k]; if (v !== undefined && v !== null && String(v).trim() !== '') out[k] = String(v).trim(); }
  return out;
}
/** Queue search to navigate to for a saved view: validated again, first page, nothing else carried over. */
export function viewToSearch(v: ViewSearch): QueueSearch {
  const clean: Record<string, unknown> = {};
  for (const k of VIEW_KEYS) if (typeof v[k] === 'string') clean[k] = v[k];
  const parsed = parseQueueSearch(clean);
  const out: QueueSearch = { tab: parsed.tab ?? 'all', page: 1 };
  for (const k of VIEW_KEYS) if (k !== 'tab' && parsed[k] !== undefined && parsed[k] !== '') (out as Record<string, unknown>)[k] = parsed[k];
  return out;
}
/** The saved view the queue is currently showing, if any (same filters; tab defaults compared as the queue shows them). */
export function activeView(views: readonly QueueView[], current: QueueSearch) {
  const now = JSON.stringify(sorted(viewSearch(viewToSearch(viewSearch(current)))));
  return views.find(v => JSON.stringify(sorted(viewSearch(viewToSearch(v.search)))) === now) ?? null;
}
const sorted = (o: ViewSearch) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));

export const canShareViews = (role: AppRole | null | undefined) => role === 'org_admin' || role === 'complaints_manager';
export const canDeleteView = (v: Pick<QueueView, 'owner' | 'shared'>, user: string, role: AppRole | null | undefined) => v.owner === user || (v.shared && canShareViews(role));
export function validateViewName(name: string, views: readonly QueueView[], user: string) {
  const n = name.trim();
  if (n.length < 1 || n.length > 60) return 'Use 1–60 characters.';
  if (views.some(v => v.owner === user && v.name.trim().toLowerCase() === n.toLowerCase())) return 'You already have a view with this name.';
  return null;
}

export const queueViewsQuery = (orgId: string) => queryOptions({
  queryKey: ['queue-views', orgId],
  enabled: !!orgId,
  queryFn: async () => {
    const { data, error } = await supabase.from('queue_views').select('id,org_id,owner,name,search,shared').eq('org_id', orgId).order('shared', { ascending: false }).order('name');
    if (error) throw error;
    return (data ?? []).map(v => ({ ...v, search: (v.search && typeof v.search === 'object' && !Array.isArray(v.search) ? v.search : {}) as ViewSearch }));
  },
});
