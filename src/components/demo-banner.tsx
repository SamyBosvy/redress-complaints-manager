import { FlaskConical } from 'lucide-react';
import { useIsDemoSession } from '@/lib/demo-session';
import { DEMO_BANNER_TEXT } from '@/lib/demo';

export function DemoBanner({ user }: { user: string | undefined }) {
  const demo = useIsDemoSession(user);
  if (!demo) return null;
  return (
    <div role="note" className="flex items-center gap-2 border-b bg-accent px-4 py-2 text-sm text-accent-foreground print:hidden">
      <FlaskConical aria-hidden="true" className="size-4 shrink-0" />
      <span>{DEMO_BANNER_TEXT}</span>
    </div>
  );
}
