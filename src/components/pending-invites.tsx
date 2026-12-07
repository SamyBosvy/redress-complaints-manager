import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { MailCheck } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { ROLE_LABELS } from '@/lib/org';
import { formatDate } from '@/lib/letters';
import { savedInviteToken } from '@/lib/pending-invite';

type Invite = { legal_name: string; role: keyof typeof ROLE_LABELS; expires_at: string };

/** On the setup wizard: tells an invited user to join their firm instead of creating a new one. */
export function PendingInvites() {
  const [invites, setInvites] = useState<Invite[]>([]);
  const [hasToken, setHasToken] = useState(false);
  useEffect(() => {
    let live = true;
    setHasToken(Boolean(savedInviteToken()));
    void supabase.rpc('my_pending_invites').then(({ data }) => { if (live) setInvites((data ?? []) as Invite[]); });
    return () => { live = false; };
  }, []);
  if (!invites.length) return null;
  return <section role="status" className="mt-6 rounded-lg border border-primary/40 bg-accent/40 p-4">
    <div className="flex gap-3">
      <MailCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-primary" />
      <div className="min-w-0 space-y-2 text-sm">
        {invites.map(i => <p key={`${i.legal_name}-${i.expires_at}`} className="font-medium">{i.legal_name} invited you to join as {ROLE_LABELS[i.role] ?? i.role} (link valid until {formatDate(i.expires_at)}).</p>)}
        <p className="text-muted-foreground">You don't need to set up a firm. {hasToken ? 'Accept the invitation to join.' : 'Open the invitation link you were sent, then click Accept invitation.'}</p>
        {hasToken && <Button asChild size="sm"><Link to="/invite">Accept invitation</Link></Button>}
      </div>
    </div>
  </section>;
}
