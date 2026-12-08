import { createServerFn } from '@tanstack/react-start';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { Database } from '@/integrations/supabase/types';
import { DEMO_ROLES, DEMO_UNAVAILABLE_MESSAGE } from './demo';
import { DEMO_ACCOUNT_EMAILS } from './demo.server';

function authClient(url: string, key: string) {
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, init) => {
      const headers = new Headers(init?.headers);
      if (key.startsWith('sb_') && headers.get('Authorization') === `Bearer ${key}`) headers.delete('Authorization');
      headers.set('apikey', key);
      return fetch(input, { ...init, headers });
    } },
  });
}

// Public by design: signs a visitor into one of the four fixed demo accounts.
// Only the role is accepted from the client; the email and password never are.
export const startDemoSession = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => z.object({ role: z.enum(DEMO_ROLES) }).parse(input))
  .handler(async ({ data }) => {
    const url = process.env['SUPABASE_URL'];
    const key = process.env['SUPABASE_PUBLISHABLE_KEY'];
    const password = process.env['DEMO_PASSWORD'];
    if (!url || !key || !password) throw new Error(DEMO_UNAVAILABLE_MESSAGE);
    // Fresh demo firm at most once a day. A failed reset never blocks sign-in.
    try {
      const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
      const { error } = await supabaseAdmin.rpc('demo_reset_if_stale');
      if (error) console.error('Demo reset failed', error.message);
      // Files can't be seeded from SQL: add the demo case-file documents (idempotent).
      try { const { ensureDemoFiles } = await import('./demo-files.server'); await ensureDemoFiles(supabaseAdmin); }
      catch (e) { console.error('Demo files failed', e instanceof Error ? e.message : e); }
    } catch (e) {
      console.error('Demo reset failed', e instanceof Error ? e.message : e);
    }
    const { data: auth, error } = await authClient(url, key).auth.signInWithPassword({
      email: DEMO_ACCOUNT_EMAILS[data.role],
      password,
    });
    if (error || !auth.session) throw new Error(DEMO_UNAVAILABLE_MESSAGE);
    return { access_token: auth.session.access_token, refresh_token: auth.session.refresh_token };
  });
