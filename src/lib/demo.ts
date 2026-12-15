// Redress runs as a portfolio demo: no public sign-ups. The database
// (signup_allowlist trigger on auth.users, migration 0044) is authoritative;
// this flag only hides sign-up entry points in the UI.
export const SIGNUPS_OPEN = false;

export const SIGNUPS_CLOSED_MESSAGE = 'Sign-ups are closed. Redress is a demo — use the demo access on the home page.';

// Supabase hides trigger errors behind a generic message, so map the known
// shapes of a refused sign-up to a clear explanation.
export function signupErrorMessage(message: string | undefined | null): string {
  const m = (message ?? '').toLowerCase();
  if (
    m.includes('database error saving new user') ||
    m.includes('sign-ups are closed') ||
    m.includes('signups not allowed')
  ) return SIGNUPS_CLOSED_MESSAGE;
  return message || 'Sign-up failed';
}

// One-click demo access. Emails live server-side only (demo.server.ts); the
// shared password is the DEMO_PASSWORD secret, never shipped to the browser.
export const DEMO_ROLES = ['complaints_manager', 'agent', 'qa_reviewer', 'read_only'] as const;
export type DemoRole = (typeof DEMO_ROLES)[number];
export const DEMO_ROLE_LABELS: Record<DemoRole, { label: string; hint: string }> = {
  complaints_manager: { label: 'Team Lead', hint: 'Whole team queue, assignments, reports' },
  agent: { label: 'Complaints Manager', hint: 'Handles assigned complaints and letters' },
  qa_reviewer: { label: 'QA Reviewer', hint: 'Approves or returns final responses' },
  read_only: { label: 'Compliance (read-only)', hint: 'Sees everything, changes nothing' },
};
export const DEMO_UNAVAILABLE_MESSAGE = "The demo isn't available right now. Please try again later.";

// Shared demo accounts must not run up AI costs: per demo firm per 24 hours.
export const DEMO_AI_DAILY = { assess: 25, draft: 10, check: 15, summary: 15, themes: 5, translate: 15 } as const;
export const DEMO_AI_LIMIT_MESSAGE = "The demo's AI allowance for today is used up. Keyword rules still work; try the AI again tomorrow.";
export const DEMO_AI_CAPPED_REASON = "Demo AI allowance for today used; keyword rules only.";

// Swap the generic "AI is off" reason for the demo-specific one.
export function withDemoCapReason<T extends { needs_person_reasons: string[] }>(assessment: T): T {
  return {
    ...assessment,
    needs_person_reasons: assessment.needs_person_reasons.map(r => (r.startsWith('AI is off') ? DEMO_AI_CAPPED_REASON : r)),
  };
}

export const DEMO_BANNER_TEXT = 'Demo environment: a fictional firm with fictional customers. Data resets daily.';
export const DEMO_FORM_NOTICE = 'This is a demo form for a fictional firm. Do not enter real personal or payment information.';
