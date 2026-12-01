import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, ShieldAlert, Sparkles } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { membershipQuery, useMembership } from '@/lib/org';
import { pageHead } from '@/lib/settings';
import { CATEGORIES, CHANNELS, LANGUAGES, PRODUCTS } from '@/lib/complaints';
import { assessMessage } from '@/lib/triage.functions';
import { NEEDS_PERSON_LABELS, TRIAGE_MAX_CHARS, VERDICT_LABELS, type NeedsPersonReason, type Verdict } from '@/lib/triage';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { Database } from '@/integrations/supabase/types';

type TriageRow = Database['public']['Tables']['complaint_triage']['Row'];
type Quote = { quote: string; why: string };

const historyQuery = (orgId: string) => queryOptions({
  queryKey: ['triage-history', orgId],
  queryFn: async () => {
    const { data, error } = await supabase.from('complaint_triage')
      .select('id,created_at,channel,language,verdict,needs_person,decision,complaint_id,ai_status')
      .eq('org_id', orgId).order('created_at', { ascending: false }).limit(20);
    if (error) throw error;
    return data;
  },
});

export const Route = createFileRoute('/_authenticated/app/triage')({
  head: () => pageHead('Triage', 'Check whether a customer message is a complaint before logging it.'),
  loader: async ({ context }) => { await context.queryClient.ensureQueryData(membershipQuery); },
  component: TriagePage,
});

const VERDICT_TONE: Record<Verdict, string> = {
  complaint: 'bg-destructive text-destructive-foreground',
  unsure: 'bg-warning text-warning-foreground',
  not_complaint: 'bg-success text-success-foreground',
};
const AI_NOTE: Record<string, string | null> = {
  ok: null,
  disabled: 'AI is switched off for your organisation, so only keyword rules ran.',
  unavailable: 'The AI service is not configured yet, so only keyword rules ran.',
  error: 'The AI service did not answer, so only keyword rules ran.',
};

function TriagePage() {
  const m = useMembership();
  if (!m?.org) return null;
  if (m.role === 'read_only') return <ReadOnlyHistory orgId={m.org.id} />;
  return <Triage orgId={m.org.id} copilot={m.org.copilot_enabled} admin={m.role === 'org_admin'} />;
}

function Triage({ orgId, copilot, admin }: { orgId: string; copilot: boolean; admin: boolean }) {
  const assess = useServerFn(assessMessage);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [channel, setChannel] = useState<keyof typeof CHANNELS>('email');
  const [language, setLanguage] = useState<keyof typeof LANGUAGES>('en');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<TriageRow | null>(null);

  async function run(e: React.FormEvent) {
    e.preventDefault();
    if (text.trim().length < 10) { toast.error('Paste at least a sentence of the customer message.'); return; }
    setBusy(true);
    try {
      const row = await assess({ data: { orgId, channel, language, text } });
      setResult(row as TriageRow);
      await qc.invalidateQueries({ queryKey: ['triage-history', orgId] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not assess this message.');
    } finally { setBusy(false); }
  }

  async function decide(decision: 'not_complaint' | 'dismissed') {
    if (!result) return;
    const { error } = await supabase.from('complaint_triage').update({ decision }).eq('id', result.id);
    if (error) { toast.error('Could not record the decision.'); return; }
    toast.success(decision === 'not_complaint' ? 'Recorded as not a complaint.' : 'Dismissed.');
    setResult(null); setText('');
    await qc.invalidateQueries({ queryKey: ['triage-history', orgId] });
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Triage</h1>
        <p className="mt-1 text-sm text-muted-foreground">Paste a customer email, chat or call note to check whether it is a complaint. Suggestions are advisory: you decide, and nothing is logged or sent automatically.</p>
        {!copilot && <p className="mt-2 text-sm">AI assessment is off for your organisation, so keyword rules only. {admin ? <Link to="/app/settings" className="text-primary underline">Switch it on in Settings</Link> : 'An Org Admin can switch it on in Settings.'}</p>}
      </div>

      <form onSubmit={run} className="space-y-4 rounded-lg border bg-card p-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="triage-channel">Channel</Label>
            <Select value={channel} onValueChange={v => setChannel(v as keyof typeof CHANNELS)}>
              <SelectTrigger id="triage-channel"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(CHANNELS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="triage-language">Language of the message</Label>
            <Select value={language} onValueChange={v => setLanguage(v as keyof typeof LANGUAGES)}>
              <SelectTrigger id="triage-language"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(LANGUAGES).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="triage-text">Customer message</Label>
          <Textarea id="triage-text" rows={8} maxLength={TRIAGE_MAX_CHARS} value={text} onChange={e => setText(e.target.value)} placeholder="Paste the message here" />
          <p className="text-xs text-muted-foreground">Emails, IBANs, card, phone and long account numbers are removed before the text is stored or sent to the AI. {text.length}/{TRIAGE_MAX_CHARS}</p>
        </div>
        <Button type="submit" disabled={busy}><Sparkles aria-hidden className="mr-2 h-4 w-4" />{busy ? 'Assessing…' : 'Assess message'}</Button>
      </form>

      {result && <Assessment row={result} onLog={() => navigate({ to: '/app/new', search: { triage: result.id } })} onDecide={decide} />}

      <History orgId={orgId} />
    </div>
  );
}

function Assessment({ row, onLog, onDecide }: { row: TriageRow; onLog: () => void; onDecide: (d: 'not_complaint' | 'dismissed') => void }) {
  const reasons = (row.reasons as Quote[] | null) ?? [];
  const vulnerability = (row.vulnerability_signals as Quote[] | null) ?? [];
  const verdict = row.verdict as Verdict;
  const note = AI_NOTE[row.ai_status];
  return (
    <section aria-labelledby="assessment-heading" className="space-y-4 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="assessment-heading" className="text-lg font-semibold">Assessment</h2>
        <Badge className={VERDICT_TONE[verdict]}>{VERDICT_LABELS[verdict]}</Badge>
        {row.confidence !== null && <span className="text-sm text-muted-foreground">Confidence {Math.round(Number(row.confidence) * 100)}%</span>}
      </div>
      {note && <p className="text-sm text-muted-foreground">{note}</p>}
      {row.needs_person && (
        <div role="alert" className="flex gap-3 rounded-md border border-warning bg-warning/10 p-3">
          <ShieldAlert aria-hidden className="mt-0.5 h-5 w-5 shrink-0" />
          <div><p className="font-medium">A person must handle this</p>
            <ul className="mt-1 list-disc pl-5 text-sm">{row.needs_person_reasons.map(r => <li key={r}>{NEEDS_PERSON_LABELS[r as NeedsPersonReason] ?? r}</li>)}</ul></div>
        </div>
      )}
      {reasons.length > 0 && <div><h3 className="text-sm font-semibold">Why</h3><ul className="mt-1 space-y-1 text-sm">{reasons.map((r, i) => <li key={i}><q className="font-medium">{r.quote}</q> — {r.why}</li>)}</ul></div>}
      {vulnerability.length > 0 && <div><h3 className="flex items-center gap-1 text-sm font-semibold"><AlertTriangle aria-hidden className="h-4 w-4" />Possible vulnerability</h3><ul className="mt-1 space-y-1 text-sm">{vulnerability.map((r, i) => <li key={i}><q className="font-medium">{r.quote}</q> — {r.why}</li>)}</ul></div>}
      <dl className="grid gap-2 text-sm sm:grid-cols-2">
        <div><dt className="text-muted-foreground">Suggested product</dt><dd>{row.suggested_product ? PRODUCTS[row.suggested_product] : 'No suggestion'}</dd></div>
        <div><dt className="text-muted-foreground">Suggested category</dt><dd>{row.suggested_category ? CATEGORIES[row.suggested_category] : 'No suggestion'}</dd></div>
      </dl>
      <div className="flex flex-wrap gap-2 border-t pt-4">
        <Button onClick={onLog}>Log as complaint</Button>
        <Button variant="outline" onClick={() => onDecide('not_complaint')}>Not a complaint</Button>
        <Button variant="ghost" onClick={() => onDecide('dismissed')}>Dismiss</Button>
      </div>
    </section>
  );
}

const DECISION_LABELS: Record<string, string> = { pending: 'Pending', logged: 'Logged as complaint', not_complaint: 'Not a complaint', dismissed: 'Dismissed' };

function History({ orgId }: { orgId: string }) {
  const { data } = useQuery(historyQuery(orgId));
  if (!data?.length) return null;
  return (
    <section aria-labelledby="triage-history" className="space-y-2">
      <h2 id="triage-history" className="text-lg font-semibold">Recent assessments</h2>
      <ul className="divide-y rounded-lg border">
        {data.map(r => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
            <span>{new Date(r.created_at).toLocaleString()} · {CHANNELS[r.channel]} · {LANGUAGES[r.language as keyof typeof LANGUAGES] ?? r.language}</span>
            <span className="flex items-center gap-2">
              <Badge variant="outline">{VERDICT_LABELS[r.verdict as Verdict]}</Badge>
              {r.complaint_id ? <Link to="/app/c/$id" params={{ id: r.complaint_id }} className="text-primary underline">{DECISION_LABELS[r.decision]}</Link> : <span className="text-muted-foreground">{DECISION_LABELS[r.decision]}</span>}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ReadOnlyHistory({ orgId }: { orgId: string }) {
  return <div className="mx-auto max-w-4xl space-y-6"><h1 className="text-2xl font-semibold">Triage</h1><p className="text-sm text-muted-foreground">Read-only members can review triage decisions but cannot assess messages.</p><History orgId={orgId} /></div>;
}
