import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import type { Organisation } from '@/lib/org';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';

/** Org Admin opt-in for sending redacted customer messages to the AI provider. */
export function CopilotSettings({ org }: { org: Organisation }) {
  const [on, setOn] = useState(org.copilot_enabled);
  const [busy, setBusy] = useState(false);
  const qc = useQueryClient();
  async function change(next: boolean) {
    setBusy(true);
    const { error } = await supabase.from('organisations').update({ copilot_enabled: next }).eq('id', org.id);
    setBusy(false);
    if (error) { toast.error('Could not change the AI copilot setting.'); return; }
    setOn(next);
    await qc.invalidateQueries({ queryKey: ['membership'] });
    toast.success(next ? 'AI copilot switched on.' : 'AI copilot switched off.');
  }
  return (
    <section className="max-w-3xl space-y-3 border-t pt-6" aria-labelledby="copilot-heading">
      <h2 id="copilot-heading" className="font-semibold">AI triage copilot</h2>
      <div className="flex items-center gap-3">
        <Switch id="copilot-enabled" checked={on} disabled={busy} onCheckedChange={v => void change(v)} />
        <Label htmlFor="copilot-enabled">Use AI to assess incoming messages on the Triage page</Label>
      </div>
      <p className="text-sm text-muted-foreground">
        When on, a pasted customer message is sent to Anthropic (Claude) after emails, IBANs, card numbers, phone numbers and long account numbers are removed.
        Names and other details in the text are not removed. Anthropic acts as a sub-processor: add it to your records of processing and privacy notice before switching this on.
        When off, triage uses keyword rules only and nothing leaves Redress. Suggestions never create complaints or contact customers; a person always decides.
      </p>
    </section>
  );
}
