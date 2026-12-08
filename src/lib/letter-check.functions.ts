import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { canCheckLetter, letterCheckInput, letterCheckResult, prepareLetterCheck, validateLetterCheck } from './letter-check';
import { inferLetterCheck, LETTER_CHECK_INSTRUCTIONS } from './letter-check.server';
import { logAiActivity, sha256Hex } from './ai-activity.server';
import { AI_MODEL } from './ai-activity';
import { demoAiBlocked } from './demo-ai.server';
import { DEMO_AI_LIMIT_MESSAGE } from './demo';

/** Upgrade 29: advisory AI review of a letter in the composer. Nothing is changed or sent. */
export const checkLetter = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((input: unknown) => letterCheckInput.parse(input)).handler(async ({ data, context }) => {
  const { supabase, userId } = context;
  const { data: member } = await supabase.from('org_members').select('role').eq('org_id', data.orgId).eq('user_id', userId).eq('active', true).maybeSingle();
  // Read under the user's own access rules, so restricted cases stay restricted.
  const { data: c, error: caseError } = await supabase.from('complaints').select('id,assigned_to,received_at,final_due,extended_due,holding_sent_at,complainant_name,summary,desired_outcome,outcome,redress_amount,redress_currency,goodwill_amount,goodwill_currency,country_code,anonymised_at,privacy_processing').eq('org_id', data.orgId).eq('id', data.caseId).maybeSingle();
  if (caseError || !c) throw new Error('This complaint is unavailable.');
  if (!canCheckLetter(member?.role, userId, c.assigned_to)) throw new Error('Only the handler, Team Leads, Org Admins and QA can check letters on this complaint.');
  if (c.anonymised_at || c.privacy_processing) throw new Error('This complaint is read-only.');
  const { data: org, error: orgError } = await supabase.from('organisations').select('copilot_enabled').eq('id', data.orgId).single();
  if (orgError || !org) throw new Error('Could not read the firm settings.');
  if (!org.copilot_enabled) throw new Error('AI is switched off for this firm. An Org Admin can switch it on in Settings.');
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const prepared = prepareLetterCheck(c, data);
  const base = { org_id: data.orgId, user_id: userId, feature: 'letter_check', complaint_id: c.id, input_sha256: await sha256Hex(prepared.letter), input_chars: prepared.letter.length, redactions: prepared.redactions } as const;
  if (await demoAiBlocked(supabase, supabaseAdmin, data.orgId, 'check')) {
    await logAiActivity(supabaseAdmin, { ...base, status: 'demo_cap', result: { letter: data.kind } });
    throw new Error(DEMO_AI_LIMIT_MESSAGE);
  }
  const logged = { ...base, model: AI_MODEL, prompt_sha256: await sha256Hex(LETTER_CHECK_INSTRUCTIONS) };
  const started = Date.now();
  try {
    const result = validateLetterCheck(await inferLetterCheck(prepared.letter, prepared.context), prepared.letter);
    await logAiActivity(supabaseAdmin, { ...logged, status: 'ok', duration_ms: Date.now() - started, result: letterCheckResult(data.kind, result) });
    return result;
  } catch {
    await logAiActivity(supabaseAdmin, { ...logged, status: 'error', duration_ms: Date.now() - started, result: { letter: data.kind } });
    throw new Error('The AI could not check this letter. Check it yourself or try again.');
  }
});
