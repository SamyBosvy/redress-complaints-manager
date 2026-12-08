import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { useServerFn } from '@tanstack/react-start';
import { checkLetter } from '@/lib/letter-check.functions';
import { TOPICS, type LetterCheck as Result } from '@/lib/letter-check';
import { Button } from './ui/button';

/** Composer panel: ask the AI to read the letter before sending. Advisory only. */
export function LetterCheck({ orgId, caseId, kind, language, subject, body }: { orgId: string; caseId: string; kind: string; language: string; subject: string; body: string }) {
  const run = useServerFn(checkLetter);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ checked: string; r: Result } | null>(null);
  const current = `${subject}\n\n${body}`;
  const stale = result !== null && result.checked !== current;
  async function check() {
    setBusy(true);
    try { setResult({ checked: current, r: await run({ data: { orgId, caseId, kind, language, subject, body } }) }); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'The AI could not check this letter.'); }
    finally { setBusy(false); }
  }
  const fix = result?.r.findings.filter(f => f.severity === 'fix').length ?? 0;
  return <div className="space-y-2 rounded-md border p-3 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-muted-foreground">AI reads the letter for unanswered points, contradictions with the case, jargon and tone. You decide what to change.</p>
      <Button type="button" size="sm" variant="outline" disabled={busy || body.trim().length < 20} onClick={check}><Sparkles aria-hidden="true" className="h-4 w-4" />{busy ? 'Checking…' : result ? 'Check again' : 'Check with AI'}</Button>
    </div>
    {result && <div role="status" className="space-y-2">
      <p className={fix ? 'font-medium text-warning' : 'font-medium text-success'}>{result.r.findings.length === 0 ? 'No findings.' : `${fix} to fix, ${result.r.findings.length - fix} to consider.`} <span className="font-normal text-foreground">{result.r.summary}</span></p>
      {stale && <p className="text-xs text-muted-foreground">The letter has changed since this check.</p>}
      {result.r.findings.length > 0 && <ul className="space-y-2">{result.r.findings.map((f, i) => <li key={i} className={`border-l-4 pl-3 ${f.severity === 'fix' ? 'border-warning' : 'border-muted-foreground/40'}`}>
        <p><span className="font-medium">{f.severity === 'fix' ? 'Fix' : 'Consider'} · {TOPICS[f.topic]}.</span> {f.issue}</p>
        {f.quote && <p className="text-xs text-muted-foreground">“{f.quote}”</p>}
        {f.suggestion && <p className="text-xs"><span className="text-muted-foreground">Suggestion: </span>{f.suggestion}</p>}
      </li>)}</ul>}
      <p className="text-xs text-muted-foreground">Advisory. Names and identifiers were hidden before the AI saw the letter; the check is recorded in AI activity and on the timeline.</p>
    </div>}
  </div>;
}
