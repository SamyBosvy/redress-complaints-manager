import { useEffect, useState } from 'react';
import { useRouter, useRouterState } from '@tanstack/react-router';
import { ChevronDown, Compass, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DEMO_TOUR, onStepPage, readTour, writeTour, type TourState } from '@/lib/demo-tour';
import { DEMO_ROLE_LABELS, type DemoRole } from '@/lib/demo';

const store = () => (typeof window === 'undefined' ? undefined : window.localStorage);

/** A small card in the corner that walks demo visitors through what matters for their role. */
export function DemoTour({ role }: { role: DemoRole }) {
  const router = useRouter();
  const path = useRouterState({ select: s => s.location.pathname });
  const [state, setState] = useState<TourState | null>(null);
  useEffect(() => { setState(readTour(role, store())); }, [role]);
  // On phones and short laptop screens the full card would sit on top of the page it describes, so it starts as a one-line button.
  const [open, setOpen] = useState(false);
  useEffect(() => { setOpen(window.innerWidth >= 768 && window.innerHeight >= 800); }, []);
  if (!state) return null;
  const steps = DEMO_TOUR[role];
  const save = (next: TourState) => { setState(next); writeTour(role, next, store()); };
  if (state.done) return <Button variant="outline" size="sm" data-demo-tour className="fixed bottom-4 right-4 z-40 shadow-md print:hidden" onClick={() => save({ step: 0, done: false })}><Compass aria-hidden="true" className="size-4" />Show the tour</Button>;
  const step = steps[state.step]!;
  const here = onStepPage(step, path);
  const last = state.step === steps.length - 1;
  if (!open) return <Button size="sm" aria-expanded={false} data-demo-tour className="fixed bottom-4 right-4 z-40 max-w-[calc(100vw-2rem)] shadow-md print:hidden" onClick={() => setOpen(true)}><Compass aria-hidden="true" className="size-4 shrink-0" /><span className="truncate">Tour {state.step + 1} of {steps.length}: {step.title}</span></Button>;
  return (
    <aside aria-label="Demo tour" data-demo-tour className="fixed bottom-4 right-4 z-40 w-[min(22rem,calc(100vw-2rem))] rounded-lg border bg-card p-4 text-sm shadow-lg print:hidden">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-primary">{DEMO_ROLE_LABELS[role].label} tour · {state.step + 1} of {steps.length}</p>
        <span className="-mr-2 -mt-2 flex shrink-0"><Button variant="ghost" size="icon" className="size-7" aria-label="Minimise the tour" onClick={() => setOpen(false)}><ChevronDown aria-hidden="true" className="size-4" /></Button>
        <Button variant="ghost" size="icon" className="size-7" aria-label="Close the tour" onClick={() => save({ ...state, done: true })}><X aria-hidden="true" className="size-4" /></Button></span>
      </div>
      <h2 className="mt-1 font-semibold">{step.title}</h2>
      <p className="mt-1 text-muted-foreground">{step.body}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {!here && <Button size="sm" onClick={() => router.history.push(step.path)}>Take me there</Button>}
        {state.step > 0 && <Button size="sm" variant="ghost" onClick={() => save({ step: state.step - 1, done: false })}>Back</Button>}
        <Button size="sm" variant={here ? 'default' : 'outline'} onClick={() => {
          if (last) { save({ step: state.step, done: true }); return; }
          const next = steps[state.step + 1]!;
          save({ step: state.step + 1, done: false });
          if (!onStepPage(next, path)) router.history.push(next.path);
        }}>{last ? 'Finish' : 'Next'}</Button>
      </div>
    </aside>
  );
}
