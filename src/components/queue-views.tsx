import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bookmark, ChevronDown, Link2, Trash2, Users } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import type { AppRole } from '@/lib/org';
import type { QueueSearch } from '@/lib/queue';
import { activeView, canDeleteView, canShareViews, queueViewsQuery, validateViewName, viewSearch, viewToSearch, type QueueView } from '@/lib/queue-views';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Checkbox } from './ui/checkbox';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from './ui/dropdown-menu';
import { AccessibleField } from './accessible-field';
import { confirmAction } from './confirm-dialog';

/** Saved and shared queue views: open one, save the current filters, share with the team (Team Lead / Org Admin), delete. */
export function QueueViews({ orgId, user, role, search, onOpen }: { orgId: string; user: string; role: AppRole | null; search: QueueSearch; onOpen: (s: QueueSearch) => void }) {
  const qc = useQueryClient();
  const q = useQuery(queueViewsQuery(orgId));
  const views = q.data ?? [];
  const [saving, setSaving] = useState(false);
  const active = activeView(views, search);
  const mine = views.filter(v => v.owner === user && !v.shared);
  const team = views.filter(v => v.shared);
  async function remove(v: QueueView) {
    if (!await confirmAction({ title: `Delete the view “${v.name}”?`, description: v.shared ? 'It disappears for the whole team.' : 'Only the saved filters are deleted, never complaints.', confirmLabel: 'Delete view' })) return;
    const { error } = await supabase.from('queue_views').delete().eq('org_id', orgId).eq('id', v.id);
    if (error) { toast.error(error.message); return; }
    await qc.invalidateQueries({ queryKey: ['queue-views', orgId] });
    toast.success('View deleted.');
  }
  async function copyLink() {
    try { await navigator.clipboard.writeText(window.location.href); toast.success('Link to this view copied.'); } catch { toast.error('Could not copy the link.'); }
  }
  // Menu items hold no nested buttons (WCAG 4.1.2): opening and deleting are separate items.
  const item = (v: QueueView) => <DropdownMenuItem key={v.id} className="min-h-10" onSelect={() => onOpen(viewToSearch(v.search))}><span className="truncate">{v.name}</span></DropdownMenuItem>;
  const deletable = views.filter(v => canDeleteView(v, user, role));
  return <>
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button variant="outline" className="gap-2" aria-label={active ? `Saved views: ${active.name}` : "Saved views"}><Bookmark aria-hidden="true" className="h-4 w-4" /><span className="max-w-40 truncate">{active ? active.name : 'Views'}</span><ChevronDown aria-hidden="true" className="h-4 w-4" /></Button></DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        {q.isError && <p role="alert" className="px-2 py-1.5 text-sm text-destructive">Could not load saved views.</p>}
        {team.length > 0 && <><DropdownMenuLabel className="flex items-center gap-1.5 text-xs text-muted-foreground"><Users aria-hidden="true" className="h-3.5 w-3.5" />Team views</DropdownMenuLabel>{team.map(item)}<DropdownMenuSeparator /></>}
        <DropdownMenuLabel className="text-xs text-muted-foreground">My views</DropdownMenuLabel>
        {mine.length ? mine.map(item) : <p className="px-2 pb-1.5 text-sm text-muted-foreground">None yet. Set filters, then save them here.</p>}
        <DropdownMenuSeparator />
        <DropdownMenuItem className="min-h-10" onSelect={() => setSaving(true)}><Bookmark aria-hidden="true" className="h-4 w-4" />Save current view…</DropdownMenuItem>
        <DropdownMenuItem className="min-h-10" onSelect={() => void copyLink()}><Link2 aria-hidden="true" className="h-4 w-4" />Copy link to this view</DropdownMenuItem>
        {deletable.length > 0 && <DropdownMenuSub>
          <DropdownMenuSubTrigger className="min-h-10"><Trash2 aria-hidden="true" className="h-4 w-4" />Delete a view</DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-64">{deletable.map(v => <DropdownMenuItem key={v.id} className="min-h-10" onSelect={() => void remove(v)}><span className="truncate">{v.name}</span>{v.shared && <span className="ml-auto text-xs text-muted-foreground">Team</span>}</DropdownMenuItem>)}</DropdownMenuSubContent>
        </DropdownMenuSub>}
      </DropdownMenuContent>
    </DropdownMenu>
    {saving && <SaveView orgId={orgId} user={user} role={role} search={search} views={views} onClose={() => setSaving(false)} />}
  </>;
}

function SaveView({ orgId, user, role, search, views, onClose }: { orgId: string; user: string; role: AppRole | null; search: QueueSearch; views: QueueView[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [shared, setShared] = useState(false);
  const [busy, setBusy] = useState(false);
  const problem = name ? validateViewName(name, views, user) : null;
  const saved = viewSearch(search);
  async function save() {
    if (validateViewName(name, views, user)) return;
    setBusy(true);
    try {
      const { error } = await supabase.from('queue_views').insert({ org_id: orgId, name: name.trim(), search: saved, shared: shared && canShareViews(role) });
      if (error) { toast.error(error.code === '23505' ? 'You already have a view with this name.' : error.message); return; }
      await qc.invalidateQueries({ queryKey: ['queue-views', orgId] });
      toast.success(shared ? 'View saved and shared with the team.' : 'View saved.');
      onClose();
    } finally { setBusy(false); }
  }
  return <Dialog open onOpenChange={o => { if (!o && !busy) onClose(); }}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader><DialogTitle>Save current view</DialogTitle></DialogHeader>
      <form className="space-y-4" onSubmit={e => { e.preventDefault(); void save(); }}>
        <AccessibleField label="Name"><Input autoFocus maxLength={60} value={name} onChange={e => setName(e.target.value)} placeholder="e.g. My overdue French cases" /></AccessibleField>
        {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
        <p className="text-xs text-muted-foreground">Saves the tab, search, filters and sort{Object.keys(saved).length ? '' : ' (no filters set: the view opens the All tab)'}.</p>
        {canShareViews(role) && <label className="flex items-center gap-2 text-sm"><Checkbox checked={shared} onCheckedChange={v => setShared(v === true)} />Share with the whole team</label>}
        <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || !name.trim() || !!problem}>{busy ? 'Saving…' : 'Save view'}</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
