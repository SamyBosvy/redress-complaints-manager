import { FlaskConical } from 'lucide-react';
import { useIsDemoSession } from '@/lib/demo-session';
import { DEMO_BANNER_TEXT, DEMO_ROLES, DEMO_ROLE_LABELS, type DemoRole } from '@/lib/demo';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useEnterDemo } from './demo-access';
import { DemoTour } from './demo-tour';

const isDemoRole = (r: string | null | undefined): r is DemoRole => DEMO_ROLES.includes(r as DemoRole);

export function DemoBanner({ user, role }: { user: string | undefined; role?: string | null | undefined }) {
  const demo = useIsDemoSession(user);
  const { busy, enter } = useEnterDemo();
  if (!demo) return null;
  return (
    <>
      <div role="note" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b bg-accent px-4 py-1.5 text-sm text-accent-foreground print:hidden">
        <FlaskConical aria-hidden="true" className="size-4 shrink-0" />
        <span className="min-w-0 flex-1">{DEMO_BANNER_TEXT}</span>
        {isDemoRole(role) && <label className="flex items-center gap-2">
          <span className="text-xs">Viewing as</span>
          <Select value={busy ?? role} disabled={busy !== null} onValueChange={v => { if (isDemoRole(v) && v !== role) void enter(v); }}>
            <SelectTrigger aria-label="Switch demo role" className="h-8 w-48 bg-background text-foreground"><SelectValue /></SelectTrigger>
            <SelectContent>{DEMO_ROLES.map(r => <SelectItem key={r} value={r}>{busy === r ? 'Opening…' : DEMO_ROLE_LABELS[r].label}</SelectItem>)}</SelectContent>
          </Select>
        </label>}
      </div>
      {isDemoRole(role) && <DemoTour role={role} />}
    </>
  );
}
