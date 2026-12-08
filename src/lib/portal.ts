// Customer portal (upgrade 24, migration 0079): what a customer sees at /status/<token>. The database
// (portal_view) decides what is returned; this file validates and words it.
import { z } from 'zod';

export const PORTAL_TOKEN = /^[0-9a-f]{64}$/;
export const portalViewSchema = z.object({
  reference: z.string(), firm: z.string(), firm_email: z.string().nullable(), procedure_url: z.string().nullable(),
  status: z.enum(['received', 'investigating', 'answered', 'closed', 'ombudsman']), open: z.boolean(),
  received: z.string(), due: z.string().nullable(), demo: z.boolean(),
  letters: z.array(z.object({ kind: z.string(), subject: z.string(), body: z.string(), sent_at: z.string() })),
  messages: z.array(z.object({ body: z.string(), sent_at: z.string() })),
});
export type PortalView = z.infer<typeof portalViewSchema>;

/** Plain-language status steps for the customer. */
export const PORTAL_STEPS = [
  { key: 'received', label: 'Received', text: 'We have your complaint.' },
  { key: 'investigating', label: 'Looking into it', text: 'We are investigating your complaint.' },
  { key: 'answered', label: 'Answered', text: 'We have sent you our final response.' },
] as const;
export function portalStatus(v: Pick<PortalView, 'status'>) {
  switch (v.status) {
    case 'received': return { step: 0, label: 'Received', text: 'We have your complaint and will start looking into it shortly.' };
    case 'investigating': return { step: 1, label: 'Looking into it', text: 'We are investigating your complaint.' };
    case 'answered': return { step: 2, label: 'Answered', text: 'We have sent you our final response. If you are not happy with it, the letter explains what you can do next.' };
    case 'closed': return { step: 2, label: 'Closed', text: 'Your complaint is closed.' };
    case 'ombudsman': return { step: 2, label: 'With the ombudsman', text: 'Your complaint has been referred to the ombudsman. They will contact you about the next steps.' };
  }
}
export const PORTAL_LETTER_NAMES: Record<string, string> = {
  acknowledgement: 'Acknowledgement', holding: 'Update on the delay', progress_update: 'Progress update', information_request: 'Request for information',
  final_upheld: 'Final response', final_partially_upheld: 'Final response', final_not_upheld: 'Final response', summary_resolution: 'Resolution confirmation', closure: 'Closure', custom: 'Letter',
};
export const messageProblem = (text: string) => { const n = text.trim().length; return n < 10 ? 'Write at least 10 characters.' : n > 3000 ? 'Keep it under 3,000 characters.' : null; };
export const portalUrl = (origin: string, token: string) => `${origin.replace(/\/$/, '')}/status/${token}`;
