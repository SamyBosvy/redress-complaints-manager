import { createFileRoute, useNavigate, useRouter } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { useEffect, useState } from 'react';
import { CheckCircle2, Circle, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { getPortal, sendPortalFeedback, sendPortalMessage } from '@/lib/portal.functions';
import { PORTAL_STEPS, PORTAL_TOKEN, portalStatus } from '@/lib/portal';
import { PORTAL_TEXT, fill, portalDate, portalLanguage, portalLetterName } from '@/lib/portal-i18n';
import { NATIVE_LANGUAGE_NAMES, PUBLIC_FORM_LANGUAGES } from '@/lib/public-form-i18n';

export const Route = createFileRoute('/status/$token')({
  staticData: { sitemap: false },
  validateSearch: (s: Record<string, unknown>): { lang?: string } => (typeof s['lang'] === 'string' ? { lang: s['lang'] } : {}),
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
  const { lang: urlLang } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const router = useRouter();
  const send = useServerFn(sendPortalMessage);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  // The customer's language: ?lang=, else the complaint's correspondence language, else English.
  const lang = portalLanguage(urlLang, view?.language);
  const t = PORTAL_TEXT[lang];
  // The tab title and page language follow the customer's language, not just the visible text.
  useEffect(() => { document.title = `${t.pageTitle} — Redress`; document.documentElement.lang = lang; return () => { document.documentElement.lang = 'en'; }; }, [lang, t.pageTitle]);
  const switcher = <div className="flex items-center gap-2 text-sm">
    <label htmlFor="portal-language" className="text-muted-foreground">{t.languageLabel}</label>
    <select id="portal-language" lang={lang} className="rounded-md border bg-background px-2 py-1" value={lang} onChange={e => void navigate({ search: { lang: e.target.value }, replace: true })}>
      {PUBLIC_FORM_LANGUAGES.map(l => <option key={l} value={l} lang={l}>{NATIVE_LANGUAGE_NAMES[l]}</option>)}
    </select>
  </div>;
  if (!view) return <main id="main-content" tabIndex={-1} lang={lang} className="mx-auto max-w-xl px-5 py-16">
    <div className="mb-6 flex justify-end">{switcher}</div>
    <h1 className="text-2xl font-semibold">{t.invalidTitle}</h1>
    <p className="mt-3 text-muted-foreground">{t.invalidText}</p>
  </main>;
  const st = t.status[portalStatus(view).key];
  const step = portalStatus(view).step;
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const n = text.trim().length;
    if (n < 10 || n > 3000) { setError(n < 10 ? t.tooShort : t.tooLong); return; }
    setBusy(true); setError('');
    try { await send({ data: { token, body: text.trim() } }); setText(''); setSent(true); await router.invalidate(); }
    catch { setError(t.sendError); }
    finally { setBusy(false); }
  }
  return <div className="min-h-screen bg-background" lang={lang}>
    <header className="mx-auto flex max-w-3xl flex-wrap items-end justify-between gap-3 border-b px-5 py-5">
      <div><p className="text-sm text-muted-foreground">{view.firm}</p><h1 className="text-2xl font-semibold">{fill(t.yourComplaint, { reference: view.reference })}</h1></div>
      {switcher}
    </header>
    <main id="main-content" tabIndex={-1} className="mx-auto max-w-3xl space-y-8 px-5 py-8">
      {view.demo && <p role="note" className="rounded-md border border-warning/50 bg-warning/10 p-3 text-sm">{t.demoNotice}</p>}
      <section aria-labelledby="where">
        <h2 id="where" className="text-lg font-semibold">{fill(t.whereStands, { label: st.label })}</h2>
        <p className="mt-1">{st.text}</p>
        <ol className="mt-4 grid gap-3 sm:grid-cols-3">{PORTAL_STEPS.map((s, i) => <li key={s.key} className={`flex items-start gap-2 rounded-md border p-3 text-sm ${i <= step ? 'border-primary/40 bg-primary/5' : 'text-muted-foreground'}`}>
          {i <= step ? <CheckCircle2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-primary" /> : <Circle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />}
          <span><span className="font-medium">{t.steps[s.key]}</span><span className="sr-only">{' '}{i <= step ? t.done : t.notYet}</span></span>
        </li>)}</ol>
        <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
          <div><dt className="text-muted-foreground">{t.received}</dt><dd className="font-medium">{portalDate(view.received, lang)}</dd></div>
          {view.due && <div><dt className="text-muted-foreground">{t.due}</dt><dd className="font-medium">{portalDate(view.due, lang)}</dd></div>}
        </dl>
      </section>
      <section aria-labelledby="letters">
        <h2 id="letters" className="text-lg font-semibold">{t.lettersHeading}</h2>
        {view.letters.length === 0 ? <p className="mt-1 text-sm text-muted-foreground">{t.none}</p> :
          <ul className="mt-3 space-y-2">{view.letters.map((l, i) => <li key={i}><details className="rounded-md border">
            <summary className="cursor-pointer p-3 text-sm"><span className="font-medium">{portalLetterName(t, l.kind)}</span> — {portalDate(l.sent_at, lang)}<span className="block text-muted-foreground">{l.subject}</span></summary>
            <p className="whitespace-pre-wrap border-t p-3 text-sm">{l.body}</p>
          </details></li>)}</ul>}
      </section>
      <section aria-labelledby="messages">
        <h2 id="messages" className="text-lg font-semibold">{t.messagesHeading}</h2>
        {view.messages.length === 0 ? <p className="mt-1 text-sm text-muted-foreground">{t.none}</p> :
          <ul className="mt-3 space-y-2">{view.messages.map((m, i) => <li key={i} className="rounded-md border p-3 text-sm"><p className="text-xs text-muted-foreground">{portalDate(m.sent_at, lang)}</p><p className="mt-1 whitespace-pre-wrap">{m.body}</p></li>)}</ul>}
        {view.open ? <form onSubmit={submit} className="mt-4 space-y-2">
          <Label htmlFor="message">{t.messageLabel}</Label>
          <Textarea id="message" rows={5} maxLength={3000} value={text} onChange={e => { setText(e.target.value); setSent(false); }} aria-describedby="message-help" aria-invalid={!!error} />
          <p id="message-help" className="text-xs text-muted-foreground">{t.messageHelp}</p>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {sent && <p role="status" className="text-sm text-success">{t.messageSent}</p>}
          <Button type="submit" disabled={busy}><Send aria-hidden="true" className="h-4 w-4" />{busy ? t.sending : t.send}</Button>
        </form> : <p className="mt-3 text-sm text-muted-foreground">{t.closedNote}{view.firm_email ? <> {t.contact} <a className="underline" href={`mailto:${view.firm_email}`}>{view.firm_email}</a>.</> : ''}</p>}
      </section>
      {!view.open && view.status !== 'received' && <Feedback token={token} given={!!view.feedback_given} t={t.survey} />}
      {view.procedure_url && <p className="text-sm"><a className="underline" href={view.procedure_url} rel="noopener noreferrer" target="_blank">{fill(t.procedure, { firm: view.firm })}</a></p>}
      <p className="text-xs text-muted-foreground">{t.keepPrivate}</p>
    </main>
  </div>;
}

function Feedback({ token, given, t }: { token: string; given: boolean; t: { heading: string; question: string; comment: string; submit: string; thanks: string } }) {
  const send = useServerFn(sendPortalFeedback);
  const [rating, setRating] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  const [done, setDone] = useState(given);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (done) return <section aria-labelledby="feedback"><h2 id="feedback" className="text-lg font-semibold">{t.heading}</h2><p role="status" className="mt-1 text-sm text-success">{t.thanks}</p></section>;
  return <section aria-labelledby="feedback" className="space-y-3">
    <h2 id="feedback" className="text-lg font-semibold">{t.heading}</h2>
    <fieldset><legend className="text-sm">{t.question}</legend>
      <div className="mt-2 flex gap-2">{[1, 2, 3, 4, 5].map(n => <Button key={n} type="button" variant={rating === n ? 'default' : 'outline'} className="h-11 w-11" aria-pressed={rating === n} onClick={() => setRating(n)}>{n}</Button>)}</div>
    </fieldset>
    <div className="space-y-1"><Label htmlFor="feedback-comment">{t.comment}</Label><Textarea id="feedback-comment" rows={3} maxLength={1000} value={comment} onChange={e => setComment(e.target.value)} /></div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <Button type="button" disabled={!rating || busy} onClick={async () => { if (!rating) return; setBusy(true); setError(''); try { await send({ data: { token, rating, comment } }); setDone(true); } catch (e) { setError(e instanceof Error ? e.message : 'Please try again.'); } finally { setBusy(false); } }}>{t.submit}</Button>
  </section>;
}
