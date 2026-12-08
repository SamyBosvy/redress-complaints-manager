import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, ExternalLink, Link2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { portalUrl } from '@/lib/portal';
import { formatDateTime } from '@/lib/dates';
import { confirmAction } from './confirm-dialog';
import { Button } from './ui/button';
import { Input } from './ui/input';

export const portalCaseQuery = (orgId: string, caseId: string) => ({
  queryKey: ['portal', orgId, caseId],
  queryFn: async () => {
    const [links, messages] = await Promise.all([
      supabase.from('portal_links').select('id,created_at,expires_at,revoked_at,last_used_at').eq('org_id', orgId).eq('complaint_id', caseId).order('created_at', { ascending: false }),
      supabase.from('portal_messages').select('id,body,created_at').eq('org_id', orgId).eq('complaint_id', caseId).order('created_at', { ascending: false }),
    ]);
    if (links.error) throw links.error;
    if (messages.error) throw messages.error;
    return { links: links.data, messages: messages.data };
  },
});

/** Creates a customer link; the token is only ever returned here, once. */
export async function createPortalLink(orgId: string, caseId: string) {
  const { data, error } = await supabase.rpc('create_portal_link', { _org: orgId, _case: caseId });
  if (error) throw error;
  return portalUrl(window.location.origin, data);
}

/** Case page card: customer messages from the portal, and the handler's link controls. */
export function CustomerPortal({ orgId, caseId, canManage }: { orgId: string; caseId: string; canManage: boolean }) {
  const qc = useQueryClient();
  const q = useQuery(portalCaseQuery(orgId, caseId));
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const live = (q.data?.links ?? []).filter(l => !l.revoked_at && new Date(l.expires_at) > new Date());
  const refresh = () => qc.invalidateQueries({ queryKey: ['portal', orgId, caseId] });
  async function create() {
    setBusy(true);
    try { setUrl(await createPortalLink(orgId, caseId)); await refresh(); await qc.invalidateQueries({ queryKey: ['timeline'] }); }
    catch (e) { toast.error(e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String(e.message) : 'Could not create the link.'); }
    finally { setBusy(false); }
  }
  async function revoke() {
    if (!await confirmAction({ title: 'Turn off all customer links?', description: 'The customer will no longer be able to open this complaint with the links you sent. You can create a new link afterwards.', confirmLabel: 'Turn off links', destructive: true })) return;
    const { error } = await supabase.rpc('revoke_portal_links', { _org: orgId, _case: caseId });
    if (error) { toast.error(error.message); return; }
    setUrl(''); await refresh(); toast.success('Customer links turned off.');
  }
  return <div className="space-y-3 text-sm">
    {q.data && q.data.messages.length > 0 && <ul className="space-y-2">{q.data.messages.map(m => <li key={m.id} className="rounded-md border border-primary/30 bg-primary/5 p-3"><p className="text-xs text-muted-foreground">Customer message · {formatDateTime(m.created_at)}</p><p className="mt-1 whitespace-pre-wrap break-words">{m.body}</p></li>)}</ul>}
    <p className="text-muted-foreground">{live.length ? `${live.length} live customer ${live.length === 1 ? 'link' : 'links'}${live.some(l => l.last_used_at) ? ', opened by the customer' : ''}.` : 'No customer link yet.'} The customer sees the status, dates and letters sent, and can send a message. Links last 12 months.</p>
    {url && <div className="flex gap-2"><Input readOnly value={url} aria-label="Customer link" onFocus={e => e.currentTarget.select()} />
      <Button type="button" variant="outline" size="icon" aria-label="Copy link" onClick={() => { void navigator.clipboard.writeText(url); toast.success('Link copied. Send it to the customer in a letter or email.'); }}><Copy aria-hidden="true" className="h-4 w-4" /></Button>
      <Button type="button" variant="outline" size="icon" aria-label="Open the customer view" asChild><a href={url} target="_blank" rel="noopener noreferrer"><ExternalLink aria-hidden="true" className="h-4 w-4" /></a></Button></div>}
    {canManage && <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void create()}><Link2 aria-hidden="true" className="h-4 w-4" />Create customer link</Button>
      {live.length > 0 && <Button type="button" variant="ghost" size="sm" onClick={() => void revoke()}>Turn off links</Button>}
    </div>}
  </div>;
}
