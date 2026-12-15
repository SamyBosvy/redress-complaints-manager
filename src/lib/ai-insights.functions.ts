import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { prepareTranslation, translateInput, translationResult, validateTranslation, caseSummaryInput, caseSummaryResult, prepareCaseSummary, prepareThemes, themesInput, themesResult, validateCaseSummary, validateThemes } from './ai-insights';
import { TRANSLATION_INSTRUCTIONS, translationSchema, CASE_SUMMARY_INSTRUCTIONS, THEMES_INSTRUCTIONS, caseSummarySchema, themesSchema } from './ai-insights.server';
import { runStructured } from './ai-run.server';
import { logAiActivity, sha256Hex } from './ai-activity.server';
import { AI_MODEL } from './ai-activity';
import { demoAiBlocked } from './demo-ai.server';
import { DEMO_AI_LIMIT_MESSAGE } from './demo';

async function aiAllowed(supabase: Parameters<typeof demoAiBlocked>[0], orgId: string) {
  const { data: org, error } = await supabase.from('organisations').select('copilot_enabled').eq('id', orgId).single();
  if (error || !org) throw new Error('Could not read the firm settings.');
  if (!org.copilot_enabled) throw new Error('AI is switched off for this firm. An Org Admin can switch it on in Settings.');
}

/** Upgrade 30: summarise one complaint's file for handover or review. Read under the user's own access. */
export const summariseCase = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((input: unknown) => caseSummaryInput.parse(input)).handler(async ({ data, context }) => {
  const { supabase, userId } = context;
  const { data: c, error } = await supabase.from('complaints').select('id,reference,complainant_name,status,category,product,country_code,received_at,final_due,extended_due,holding_sent_at,summary,desired_outcome,outcome,vulnerable,redress_amount,redress_currency,anonymised_at,privacy_processing').eq('org_id', data.orgId).eq('id', data.caseId).maybeSingle();
  if (error || !c) throw new Error('This complaint is unavailable.');
  if (c.anonymised_at || c.privacy_processing) throw new Error('This complaint has been anonymised or is being processed for privacy.');
  await aiAllowed(supabase, data.orgId);
  const [events, letters] = await Promise.all([
    supabase.from('complaint_events').select('kind,created_at,detail').eq('org_id', data.orgId).eq('complaint_id', c.id).order('created_at').limit(500),
    supabase.from('letters').select('kind,status,sent_at,subject,body').eq('org_id', data.orgId).eq('complaint_id', c.id).order('sent_at').limit(50),
  ]);
  if (events.error || letters.error) throw new Error('Could not read the case file.');
  const prepared = prepareCaseSummary(c, events.data, letters.data);
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const base = { org_id: data.orgId, user_id: userId, feature: 'case_summary', complaint_id: c.id, input_sha256: await sha256Hex(JSON.stringify(prepared.input)), input_chars: prepared.chars, redactions: prepared.redactions } as const;
  if (await demoAiBlocked(supabase, supabaseAdmin, data.orgId, 'summary')) { await logAiActivity(supabaseAdmin, { ...base, status: 'demo_cap', result: {} }); throw new Error(DEMO_AI_LIMIT_MESSAGE); }
  const logged = { ...base, model: AI_MODEL, prompt_sha256: await sha256Hex(CASE_SUMMARY_INSTRUCTIONS) };
  const started = Date.now();
  try {
    const result = validateCaseSummary(await runStructured('case_summary', CASE_SUMMARY_INSTRUCTIONS, prepared.input, caseSummarySchema));
    await logAiActivity(supabaseAdmin, { ...logged, status: 'ok', duration_ms: Date.now() - started, result: caseSummaryResult(result) });
    return result;
  } catch {
    await logAiActivity(supabaseAdmin, { ...logged, status: 'error', duration_ms: Date.now() - started, result: {} });
    throw new Error('The AI could not summarise this complaint. Try again later.');
  }
});

/** Upgrade 30: group a period's complaints into themes. Team Leads, Org Admins and Compliance; reads under the user's access. */
export const findThemes = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((input: unknown) => themesInput.parse(input)).handler(async ({ data, context }) => {
  const { supabase, userId } = context;
  const { data: allowed } = await supabase.rpc('has_org_role', { _org: data.orgId, _roles: ['org_admin', 'complaints_manager', 'read_only'] });
  if (!allowed) throw new Error('Themes are available to Team Leads, Org Admins and Compliance.');
  if (data.from > data.to) throw new Error('The period is not valid.');
  await aiAllowed(supabase, data.orgId);
  const end = new Date(`${data.to}T00:00:00Z`); end.setUTCDate(end.getUTCDate() + 2);
  const [rows, roots] = await Promise.all([
    supabase.from('complaints').select('id,reference,complainant_name,category,product,outcome,root_cause_id,summary').eq('org_id', data.orgId).is('anonymised_at', null)
      .gte('received_at', `${data.from}T00:00:00Z`).lt('received_at', end.toISOString()).order('received_at', { ascending: false }).limit(201),
    supabase.from('root_causes').select('id,name').eq('org_id', data.orgId).limit(500),
  ]);
  if (rows.error || roots.error) throw new Error('Could not read the complaints.');
  if (rows.data.length < 3) throw new Error('At least 3 complaints are needed to look for themes.');
  const rootName = (id: string | null) => roots.data.find(r => r.id === id)?.name ?? null;
  const prepared = prepareThemes(rows.data, rootName);
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const base = { org_id: data.orgId, user_id: userId, feature: 'themes', input_sha256: await sha256Hex(JSON.stringify(prepared.items)), input_chars: prepared.chars, redactions: prepared.redactions } as const;
  if (await demoAiBlocked(supabase, supabaseAdmin, data.orgId, 'themes')) { await logAiActivity(supabaseAdmin, { ...base, status: 'demo_cap', result: {} }); throw new Error(DEMO_AI_LIMIT_MESSAGE); }
  const logged = { ...base, model: AI_MODEL, prompt_sha256: await sha256Hex(THEMES_INSTRUCTIONS) };
  const started = Date.now();
  try {
    const idOf = (ref: string) => rows.data.find(r => r.reference === ref)?.id;
    const result = validateThemes(await runStructured('complaint_themes', THEMES_INSTRUCTIONS, { period: { from: data.from, to: data.to }, complaints: prepared.items }, themesSchema), prepared.items, idOf, prepared.capped);
    await logAiActivity(supabaseAdmin, { ...logged, status: 'ok', duration_ms: Date.now() - started, result: themesResult(result) });
    return result;
  } catch {
    await logAiActivity(supabaseAdmin, { ...logged, status: 'error', duration_ms: Date.now() - started, result: {} });
    throw new Error('The AI could not find themes. Try again later.');
  }
});

/** Upgrade 29: translate a complaint written in another language into English for staff. Not stored; shown beside the original. */
export const translateCase = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((input: unknown) => translateInput.parse(input)).handler(async ({ data, context }) => {
  const { supabase, userId } = context;
  const { data: c, error } = await supabase.from('complaints').select('id,complainant_name,summary,desired_outcome,language,anonymised_at,privacy_processing').eq('org_id', data.orgId).eq('id', data.caseId).maybeSingle();
  if (error || !c) throw new Error('This complaint is unavailable.');
  if (c.anonymised_at || c.privacy_processing) throw new Error('This complaint has been anonymised or is being processed for privacy.');
  if (!c.summary?.trim()) throw new Error('There is no complaint text to translate.');
  await aiAllowed(supabase, data.orgId);
  const prepared = prepareTranslation(c);
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const base = { org_id: data.orgId, user_id: userId, feature: 'translation', complaint_id: c.id, input_sha256: await sha256Hex(JSON.stringify(prepared.input)), input_chars: prepared.chars, redactions: prepared.redactions } as const;
  if (await demoAiBlocked(supabase, supabaseAdmin, data.orgId, 'translate')) { await logAiActivity(supabaseAdmin, { ...base, status: 'demo_cap', result: {} }); throw new Error(DEMO_AI_LIMIT_MESSAGE); }
  const logged = { ...base, model: AI_MODEL, prompt_sha256: await sha256Hex(TRANSLATION_INSTRUCTIONS) };
  const started = Date.now();
  try {
    const result = validateTranslation(await runStructured('translation', TRANSLATION_INSTRUCTIONS, prepared.input, translationSchema), { summary: prepared.input.summary, desired_outcome: prepared.input.desired_outcome });
    await logAiActivity(supabaseAdmin, { ...logged, status: 'ok', duration_ms: Date.now() - started, result: translationResult(result) });
    return result;
  } catch {
    await logAiActivity(supabaseAdmin, { ...logged, status: 'error', duration_ms: Date.now() - started, result: {} });
    throw new Error('The AI could not translate this complaint. Try again later.');
  }
});
