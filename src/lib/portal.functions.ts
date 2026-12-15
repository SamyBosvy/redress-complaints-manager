import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { publicClient } from './public-forms.functions';
import { PORTAL_TOKEN, portalViewSchema, type PortalView } from './portal';

const token = z.string().regex(PORTAL_TOKEN);
/** The customer's view behind a portal link, or null when the link is wrong, expired or revoked. */
export const getPortal = createServerFn({ method: 'GET' })
  .inputValidator((input: unknown) => z.object({ token }).parse(input))
  .handler(async ({ data }): Promise<PortalView | null> => {
    const client = publicClient(process.env['SUPABASE_URL']!, process.env['SUPABASE_PUBLISHABLE_KEY']!);
    const { data: row, error } = await client.rpc('portal_view', { _token: data.token });
    if (error) throw new Error('Your complaint could not be loaded. Please try again.');
    return row ? portalViewSchema.parse(row) : null;
  });
export const sendPortalMessage = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => z.object({ token, body: z.string().trim().min(10).max(3000) }).parse(input))
  .handler(async ({ data }) => {
    const client = publicClient(process.env['SUPABASE_URL']!, process.env['SUPABASE_PUBLISHABLE_KEY']!);
    const { error } = await client.rpc('portal_send_message', { _token: data.token, _body: data.body });
    if (error) throw new Error(error.message);
    return { ok: true };
  });
export const sendPortalFeedback = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => z.object({ token, rating: z.number().int().min(1).max(5), comment: z.string().trim().max(1000) }).parse(input))
  .handler(async ({ data }) => {
    const client = publicClient(process.env['SUPABASE_URL']!, process.env['SUPABASE_PUBLISHABLE_KEY']!);
    const { error } = await client.rpc('portal_send_feedback', { _token: data.token, _rating: data.rating, _comment: data.comment });
    if (error) throw new Error(error.message);
    return { ok: true };
  });
