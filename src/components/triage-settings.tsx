import {useState} from 'react';
import {useQueryClient} from '@tanstack/react-query';
import {toast} from 'sonner';
import {supabase} from '@/integrations/supabase/client';
import {Switch} from '@/components/ui/switch';
import type {Organisation} from '@/lib/org';
export function TriageSettings({org}:{org:Organisation}){
  const [busy,setBusy]=useState(false);const qc=useQueryClient();
  async function change(enabled:boolean){setBusy(true);try{const {error}=await supabase.from('organisations').update({copilot_enabled:enabled}).eq('id',org.id);if(error)throw error;await qc.invalidateQueries({queryKey:['membership']});toast.success(enabled?'AI triage enabled.':'AI triage disabled.');}catch{toast.error('Could not change the AI triage setting.');}finally{setBusy(false);}}
  return <section className="max-w-3xl border-t pt-6"><label className="flex items-center justify-between gap-4 font-semibold"><span>AI triage copilot</span><Switch checked={org.copilot_enabled} disabled={busy} onCheckedChange={x=>void change(x)}/></label><p className="mt-2 text-sm text-muted-foreground">Messages, after redaction, are processed by Lovable’s AI provider. Names in the text are not removed. When off, keyword rules only apply and nothing leaves Redress. Every assessment is advisory; a person decides what happens next.</p></section>;
}