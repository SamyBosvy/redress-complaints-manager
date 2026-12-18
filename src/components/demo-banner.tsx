import { useQuery } from '@tanstack/react-query';
import { ExternalLink, FlaskConical } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useIsDemoSession } from '@/lib/demo-session';
import { DEMO_BANNER_TEXT, DEMO_ROLES, DEMO_ROLE_LABELS, type DemoRole } from '@/lib/demo';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useEnterDemo } from './demo-access';
import { DemoTour } from './demo-tour';

const isDemoRole = (r: string | null | undefined): r is DemoRole => DEMO_ROLES.includes(r as DemoRole);

export function DemoBanner({ user, role, orgId }: { user: string | undefined; role?: string | null | undefined; orgId?: string | undefined }) {
  const demo = useIsDemoSession(user);
  const { busy, enter } = useEnterDemo();
  // The customer's side of the demo: the firm's public complaint form, which no demo role's menu links to.
  const form = useQuery({
    queryKey: ['public-form-link', orgId], enabled: !!demo && !!orgId, staleTime: 5 * 60_000,
    queryFn: async () => { const { data, error } = await supabase.rpc('public_form_link', { _org: orgId! }); if (error) throw error; return data; },
  }).data;
  if (!demo) return null;
  return (
    <>
      <div role="note" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b bg-accent px-4 py-1.5 text-sm text-accent-foreground print:hidden">
        <FlaskConical aria-hidden="true" className="size-4 shrink-0" />
        <span className="min-w-0 flex-1 basis-[calc(100%-2rem)] sm:basis-0"><span className="sm:hidden">Demo: fictional data, resets daily.</span><span className="hidden sm:inline">{DEMO_BANNER_TEXT}</span></span>
        {form && <a href={`/complain/${form}`} target="_blank" rel="noreferrer" className="inline-flex min-h-8 items-center gap-1 font-medium underline underline-offset-2"><span className="sm:hidden">Customer form</span><span className="hidden sm:inline">Customer complaint form</span><ExternalLink aria-hidden="true" className="size-3.5" /><span className="sr-only">(opens in a new tab)</span></a>}
        {isDemoRole(role) && <label className="ml-auto flex items-center gap-2">
          <span className="sr-only text-xs sm:not-sr-only">Viewing as</span>
          <Select value={busy ?? role} disabled={busy !== null} onValueChange={v => { if (isDemoRole(v) && v !== role) void enter(v); }}>
            <SelectTrigger aria-label="Switch demo role" className="h-8 w-44 bg-background text-foreground sm:w-48"><SelectValue /></SelectTrigger>
            <SelectContent>{DEMO_ROLES.map(r => <SelectItem key={r} value={r}>{busy === r ? 'Opening…' : DEMO_ROLE_LABELS[r].label}</SelectItem>)}</SelectContent>
          </Select>
        </label>}
      </div>
      {isDemoRole(role) && <DemoTour role={role} />}
    </>
  );
}
