import { createFileRoute, useRouter } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { useState } from 'react';
import { CheckCircle2, Circle, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { getPortal, sendPortalMessage } from '@/lib/portal.functions';
import { PORTAL_LETTER_NAMES, PORTAL_STEPS, PORTAL_TOKEN, messageProblem, portalStatus } from '@/lib/portal';
import { formatDay, formatDateTime } from '@/lib/dates';
import { DEMO_FORM_NOTICE } from '@/lib/demo';

export const Route = createFileRoute('/status/$token')({
  loader: async ({ params }) => {
    if (!PORTAL_TOKEN.test(params.token)) return null;
    try { return await getPortal({ data: { token: params.token } }); } catch { return null; }
  },
  head: () => ({ meta: [{ title: 'Your complaint — Redress' }, { name: 'robots', content: 'noindex, nofollow' }, { name: 'referrer', content: 'no-referrer' }] }),
  component: Portal,
});

function Portal() {
  const view = Route.useLoaderData();
  const { token } = Route.useParams();
  const router = useRouter();
  const send = useServerFn(sendPortalMessage);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  if (!view) return <main id="main-content" tabIndex={-1} className="mx-auto max-w-xl px-5 py-16">
    <h1 className="text-2xl font-semibold">This link does not work</h1>
    <p className="mt-3 text-muted-foreground">It may have expired or been replaced. Please contact the firm that handled your complaint and ask for a new link.</p>
  </main>;
  const st = portalStatus(view);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const problem = messageProblem(text);
    if (problem) { setError(problem); return; }
    setBusy(true); setError('');
    try { await send({ data: { token, body: text.trim() } }); setText(''); setSent(true); await router.invalidate(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Your message could not be sent. Please try again.'); }
    finally { setBusy(false); }
  }
  return <div className="min-h-screen bg-background">
    <header className="mx-auto max-w-3xl border-b px-5 py-5"><p className="text-sm text-muted-foreground">{view.firm}</p><h1 className="text-2xl font-semibold">Your complaint {view.reference}</h1></header>
    <main id="main-content" tabIndex={-1} className="mx-auto max-w-3xl space-y-8 px-5 py-8">
      {view.demo && <p role="note" className="rounded-md border border-warning/50 bg-warning/10 p-3 text-sm">{DEMO_FORM_NOTICE}</p>}
      <section aria-labelledby="where">
        <h2 id="where" className="text-lg font-semibold">Where it stands: {st.label}</h2>
        <p className="mt-1">{st.text}</p>
        <ol className="mt-4 grid gap-3 sm:grid-cols-3">{PORTAL_STEPS.map((s, i) => <li key={s.key} className={`flex items-start gap-2 rounded-md border p-3 text-sm ${i <= st.step ? 'border-primary/40 bg-primary/5' : 'text-muted-foreground'}`}>
          {i <= st.step ? <CheckCircle2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-primary" /> : <Circle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />}
          <span><span className="font-medium">{s.label}</span><span className="sr-only">{i <= st.step ? ' (done)' : ' (not yet)'}</span></span>
        </li>)}</ol>
        <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
          <div><dt className="text-muted-foreground">Received</dt><dd className="font-medium">{formatDay(view.received)}</dd></div>
          {view.due && <div><dt className="text-muted-foreground">We will send our final response by</dt><dd className="font-medium">{formatDay(view.due)}</dd></div>}
        </dl>
      </section>
      <section aria-labelledby="letters">
        <h2 id="letters" className="text-lg font-semibold">Letters we have sent you</h2>
        {view.letters.length === 0 ? <p className="mt-1 text-sm text-muted-foreground">None yet.</p> :
          <ul className="mt-3 space-y-2">{view.letters.map((l, i) => <li key={i}><details className="rounded-md border">
            <summary className="cursor-pointer p-3 text-sm"><span className="font-medium">{PORTAL_LETTER_NAMES[l.kind] ?? 'Letter'}</span> — {formatDay(l.sent_at)}<span className="block text-muted-foreground">{l.subject}</span></summary>
            <p className="whitespace-pre-wrap border-t p-3 text-sm">{l.body}</p>
          </details></li>)}</ul>}
      </section>
      <section aria-labelledby="messages">
        <h2 id="messages" className="text-lg font-semibold">Messages you have sent</h2>
        {view.messages.length === 0 ? <p className="mt-1 text-sm text-muted-foreground">None yet.</p> :
          <ul className="mt-3 space-y-2">{view.messages.map((m, i) => <li key={i} className="rounded-md border p-3 text-sm"><p className="text-xs text-muted-foreground">{formatDateTime(m.sent_at)}</p><p className="mt-1 whitespace-pre-wrap">{m.body}</p></li>)}</ul>}
        {view.open ? <form onSubmit={submit} className="mt-4 space-y-2">
          <Label htmlFor="message">Send a message to the person handling your complaint</Label>
          <Textarea id="message" rows={5} maxLength={3000} value={text} onChange={e => { setText(e.target.value); setSent(false); }} aria-describedby="message-help" aria-invalid={!!error} />
          <p id="message-help" className="text-xs text-muted-foreground">For example, information they asked for. Do not include passwords, full card numbers or PINs. Up to 5 messages a day.</p>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {sent && <p role="status" className="text-sm text-success">Message sent. The person handling your complaint will see it.</p>}
          <Button type="submit" disabled={busy}><Send aria-hidden="true" className="h-4 w-4" />{busy ? 'Sending…' : 'Send message'}</Button>
        </form> : <p className="mt-3 text-sm text-muted-foreground">This complaint is no longer open, so you cannot send messages here.{view.firm_email ? <> Contact <a className="underline" href={`mailto:${view.firm_email}`}>{view.firm_email}</a>.</> : ''}</p>}
      </section>
      {view.procedure_url && <p className="text-sm"><a className="underline" href={view.procedure_url} rel="noopener noreferrer" target="_blank">How {view.firm} handles complaints</a></p>}
      <p className="text-xs text-muted-foreground">Keep this link private: anyone with it can see your complaint.</p>
    </main>
  </div>;
}
