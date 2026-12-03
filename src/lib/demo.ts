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
