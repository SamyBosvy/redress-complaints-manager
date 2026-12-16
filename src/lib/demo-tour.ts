// Guided tour for demo visitors: a few steps per demo role, each naming a page and what to look at there.
// Progress is kept per role in localStorage so a visitor can switch roles and come back.
import type { DemoRole } from './demo';

export type TourStep = { path: string; title: string; body: string };

export const DEMO_TOUR: Record<DemoRole, TourStep[]> = {
  complaints_manager: [
    { path: '/app', title: 'The team queue', body: 'Every open complaint with its regulatory clock: business days left under that country\'s rules. Amber means at risk, red means overdue. Filter, save views or bulk-reassign from here.' },
    { path: '/app/workload', title: 'Who is carrying what', body: 'Open cases, overdue and due-soon work per Complaints Manager against their capacity. Click a number to see the cases behind it.' },
    { path: '/app/reports', title: 'Reports and returns', body: 'Headline figures, MI by month, the draft UK FCA complaints return, Consumer Duty outcomes and possible systemic issues, all from the same data.' },
    { path: '/app/root-causes', title: 'Fix the cause, then check it worked', body: 'Each root cause has actions with an owner and a due date. Done needs evidence, and 90 days later the team records whether complaints actually went down.' },
    { path: '/app/remediation', title: 'Putting things right for everyone', body: 'When one problem affected many customers, a remediation programme tracks each one, including people who never complained.' },
    { path: '/app/audit', title: 'The audit trail', body: 'Every change by every person, kept in the database and impossible to edit. This is what you show the regulator.' },
  ],
  agent: [
    { path: '/app/my-day', title: 'Your day', body: 'What needs you today: acknowledgements due, deadlines close, customer messages and mentions.' },
    { path: '/app', title: 'Open a complaint', body: 'Pick any case in My complaints. The case page shows the deadline track, customer history and every letter sent.' },
    { path: '/app', title: 'Send a letter', body: 'On a case, open Letters and choose a holding response or final response. Redress fills the deadlines and the right ombudsman wording for the customer\'s country, and checks nothing is missing before it goes.' },
    { path: '/app/triage', title: 'AI triage', body: 'Paste an incoming message: the AI says whether it looks like a complaint, quotes why and flags vulnerability. You decide; nothing is sent automatically.' },
    { path: '/app/ombudsman', title: 'Ombudsman cases', body: 'Cases the FOS, FSPO or Banco de España referred, with the business-file due date and a one-click case file.' },
  ],
  qa_reviewer: [
    { path: '/app/qa', title: 'Four-eyes approval', body: 'Final responses wait here for a second person. Approve to send, or return with feedback. You can never approve your own letter.' },
    { path: '/app/qa', title: 'Sampling scorecards', body: 'Sampling reviews score closed cases against five criteria. One fail fails the review.' },
    { path: '/app/qa?view=analytics', title: 'QA analytics', body: 'Pass rates by handler and criterion, turnaround times and the most recent fail notes.' },
  ],
  read_only: [
    { path: '/app', title: 'See everything, change nothing', body: 'Compliance sees every case and every report, and can leave notes for the team, but cannot alter a complaint.' },
    { path: '/app/reports', title: 'Evidence for the board', body: 'Board pack, regulatory pack and the FCA return draft, exportable as PDF or CSV.' },
    { path: '/app/ai', title: 'AI oversight', body: 'Every AI call is logged with the model, what was sent (as fingerprints, never text) and whether the person agreed or overruled it.' },
    { path: '/app/audit', title: 'The audit trail', body: 'Filter by person, area or case and export with a checksum.' },
  ],
};

export type TourState = { step: number; done: boolean };
export const tourKey = (role: DemoRole) => `redress-demo-tour:${role}`;

export function readTour(role: DemoRole, storage: Pick<Storage, 'getItem'> | undefined): TourState {
  try {
    const raw = JSON.parse(storage?.getItem(tourKey(role)) ?? 'null') as Partial<TourState> | null;
    const max = DEMO_TOUR[role].length - 1;
    const step = typeof raw?.step === 'number' && raw.step >= 0 ? Math.min(Math.floor(raw.step), max) : 0;
    return { step, done: raw?.done === true };
  } catch { return { step: 0, done: false }; }
}

export function writeTour(role: DemoRole, state: TourState, storage: Pick<Storage, 'setItem'> | undefined) {
  try { storage?.setItem(tourKey(role), JSON.stringify(state)); } catch { /* private mode: tour restarts next visit */ }
}

/** Is the visitor already on the step's page (ignoring the query string)? */
export function onStepPage(step: TourStep, pathname: string) {
  return step.path.split('?')[0] === pathname;
}
