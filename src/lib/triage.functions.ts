import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { triageInputSchema } from './triage';

/** Assess one pasted customer message. Never creates a complaint or contacts anyone. */
export const assessMessage = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => triageInputSchema.parse(v))
  .handler(async ({ context, data }) => {
    const { runTriage } = await import('./triage.server');
    return runTriage(context.supabase, context.userId, data);
  });
