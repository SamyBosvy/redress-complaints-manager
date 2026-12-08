import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { useServerFn } from '@tanstack/react-start';
import { useQueryClient } from '@tanstack/react-query';
import { findThemes, summariseCase } from '@/lib/ai-insights.functions';
import type { CaseSummary as Summary, ThemesResult } from '@/lib/ai-insights';
import { Button } from './ui/button';

const message = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

/** Case page: on-request AI summary of the file. Not stored; recorded in AI activity and the timeline. */
export function CaseSummary({ orgId, caseId }: { orgId: string; caseId: string }) {
  const run = useServerFn(summariseCase);
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [s, setS] = useState<Summary | null>(null);
  async function go() {
    setBusy(true);
    try { setS(await run({ data: { orgId, caseId } })); await qc.invalidateQueries({ queryKey: ['timeline', orgId, caseId] }); }
    catch (e) { toast.error(message(e, 'The AI could not summarise this complaint.')); }
    finally { setBusy(false); }
  }
  const list = (title: string, items: string[]) => items.length > 0 && <div><p className="text-xs font-medium text-muted-foreground">{title}</p><ul className="list-disc space-y-0.5 pl-5">{items.map((x, i) => <li key={i}>{x}</li>)}</ul></div>;
  return <div className="space-y-3 text-sm">
    {!s && <p className="text-muted-foreground">A quick read of the file for a handover or review: what it is about, what has been done, what is left.</p>}
    {s && <div role="status" className="space-y-2">
      <p>{s.about}</p>
      {list('Done', s.done)}
      {list('Outstanding', s.outstanding)}
      {s.watch.length > 0 && <div className="border-l-4 border-warning pl-3">{list('Needs care', s.watch)}</div>}
      <p className="text-xs text-muted-foreground">AI summary from the case record, not stored. Check the file before relying on it.</p>
    </div>}
    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={go}><Sparkles aria-hidden="true" className="h-4 w-4" />{busy ? 'Summarising…' : s ? 'Summarise again' : 'Summarise with AI'}</Button>
  </div>;
}

/** Reports: AI themes across the selected period, each linking to its complaints in the queue. */
export function ComplaintThemes({ orgId, from, to }: { orgId: string; from: string; to: string }) {
  const run = useServerFn(findThemes);
  const [busy, setBusy] = useState(false);
  const [r, setR] = useState<{ key: string; result: ThemesResult } | null>(null);
  const key = `${from}:${to}`;
  async function go() {
    setBusy(true);
    try { setR({ key, result: await run({ data: { orgId, from, to } }) }); }
    catch (e) { toast.error(message(e, 'The AI could not find themes.')); }
    finally { setBusy(false); }
  }
  const res = r?.key === key ? r.result : null;
  return <div className="space-y-3 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="max-w-3xl text-muted-foreground">The AI reads the redacted summaries of this period's complaints and groups them by shared underlying problem. Each theme lists its complaints. A starting point for root-cause analysis, alongside the rule-based systemic-issue check.</p>
      <Button type="button" variant="outline" disabled={busy} onClick={go}><Sparkles aria-hidden="true" className="h-4 w-4" />{busy ? 'Reading complaints…' : res ? 'Look again' : 'Find themes with AI'}</Button>
    </div>
    {res && <div role="status" className="space-y-3">
      <p>{res.overview}</p>
      <p className="text-xs text-muted-foreground">{res.analysed} complaints read{res.capped ? ' (the 200 most recent in the period)' : ''}. Recorded in AI activity.</p>
      {res.themes.length === 0 ? <p className="text-muted-foreground">No theme covering 2 or more complaints was found.</p> :
        <ul className="grid gap-3 md:grid-cols-2">{res.themes.map((t, i) => <li key={i} className="rounded-md border p-3">
          <div className="flex items-start justify-between gap-2"><p className="font-medium">{t.title}</p><span className="tabular shrink-0 rounded bg-muted px-1.5 py-0.5 text-xs">{t.references.length} complaints</span></div>
          <p className="mt-1">{t.description}</p>
          {t.suggestedAction && <p className="mt-1 text-xs"><span className="text-muted-foreground">Could check: </span>{t.suggestedAction}</p>}
          <Link to="/app" search={{ tab: 'all', report_ids: t.ids.join(',') }} className="mt-2 inline-flex text-xs text-primary hover:underline">See the {t.references.length} complaints</Link>
        </li>)}</ul>}
    </div>}
  </div>;
}
