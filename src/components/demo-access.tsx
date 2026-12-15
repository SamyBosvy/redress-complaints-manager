import { useState } from 'react';
import { toast } from 'sonner';
import { useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { membershipQuery } from '@/lib/org';
import { defaultLanding } from '@/lib/my-day';
import { DEMO_ROLES, DEMO_ROLE_LABELS, DEMO_UNAVAILABLE_MESSAGE, type DemoRole } from '@/lib/demo';
import { startDemoSession } from '@/lib/demo.functions';

/** Sign into a demo role (also used to switch roles from inside the app). */
export function useEnterDemo() {
  const [busy, setBusy] = useState<DemoRole | null>(null);
  const navigate = useNavigate();
  const qc = useQueryClient();
  async function enter(role: DemoRole) {
    setBusy(role);
    try {
      const tokens = await startDemoSession({ data: { role } });
      const { error } = await supabase.auth.setSession(tokens);
      if (error) throw error;
      await qc.cancelQueries();
      qc.clear();
      const m = await qc.ensureQueryData(membershipQuery);
      // The demo story for the QA Reviewer is approving or returning final responses, so land on QA review.
      await navigate({ to: m?.role === 'qa_reviewer' ? '/app/qa' : defaultLanding(m?.role) });
    } catch {
      toast.error(DEMO_UNAVAILABLE_MESSAGE);
    } finally {
      setBusy(null);
    }
  }
  return { busy, enter };
}

export function DemoAccess({ className }: { className?: string }) {
  const { busy, enter } = useEnterDemo();
  return (
    <section aria-labelledby="demo-access-heading" className={className}>
      <h2 id="demo-access-heading" className="text-sm font-semibold">Try the live demo</h2>
      <p className="mt-1 text-sm text-muted-foreground">Fictional firm and data. No sign-up needed.</p>
      <div className="mt-3 grid gap-2">
        {DEMO_ROLES.map(role => (
          <Button key={role} variant="outline" className="h-auto min-h-12 justify-between gap-3 whitespace-normal py-2 text-left" disabled={busy !== null} onClick={() => void enter(role)}>
            <span>
              <span className="block font-medium">{busy === role ? 'Opening…' : DEMO_ROLE_LABELS[role].label}</span>
              <span className="block text-xs font-normal text-muted-foreground">{DEMO_ROLE_LABELS[role].hint}</span>
            </span>
            <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
          </Button>
        ))}
      </div>
    </section>
  );
}
