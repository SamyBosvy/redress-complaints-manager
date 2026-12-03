import type { DemoRole } from './demo';

// Server-only. These accounts belong to the fictional demo firm; each must be
// on public.signup_allowlist before it is created.
export const DEMO_ACCOUNT_EMAILS: Record<DemoRole, string> = {
  complaints_manager: 'samy.bosvy+demo-manager@gmail.com',
  agent: 'samy.bosvy+demo-agent@gmail.com',
  qa_reviewer: 'samy.bosvy+demo-qa@gmail.com',
  read_only: 'samy.bosvy+demo-readonly@gmail.com',
};
