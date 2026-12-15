import { describe, expect, it } from 'vitest';
import { DEMO_TOUR, onStepPage, readTour, writeTour } from './demo-tour';
import { DEMO_ROLES } from './demo';
import { appNavigation } from './app-navigation';

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };

describe('demo tour', () => {
  it('every demo role has steps on pages that role can open', () => {
    for (const role of DEMO_ROLES) {
      const allowed = appNavigation(role).flatMap(g => g.links.map(l => l.to as string));
      expect(DEMO_TOUR[role].length).toBeGreaterThan(2);
      for (const s of DEMO_TOUR[role]) expect(allowed).toContain(s.path.split('?')[0]);
    }
  });
  it('remembers progress per role and clamps bad values', () => {
    const s = mem();
    expect(readTour('agent', s)).toEqual({ step: 0, done: false });
    writeTour('agent', { step: 3, done: false }, s);
    expect(readTour('agent', s)).toEqual({ step: 3, done: false });
    expect(readTour('qa_reviewer', s)).toEqual({ step: 0, done: false });
    s.setItem('redress-demo-tour:qa_reviewer', '{"step":99}');
    expect(readTour('qa_reviewer', s).step).toBe(DEMO_TOUR.qa_reviewer.length - 1);
    s.setItem('redress-demo-tour:read_only', 'not json');
    expect(readTour('read_only', s)).toEqual({ step: 0, done: false });
  });
  it('matches the page without the query string', () => {
    expect(onStepPage({ path: '/app/qa?view=analytics', title: '', body: '' }, '/app/qa')).toBe(true);
    expect(onStepPage({ path: '/app', title: '', body: '' }, '/app/qa')).toBe(false);
  });
});
