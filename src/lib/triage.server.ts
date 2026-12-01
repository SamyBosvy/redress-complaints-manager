import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import {
  ASSESSMENT_TOOL, ORG_DAILY_LIMIT, USER_HOURLY_LIMIT, mergeAssessment, parseClaudeResponse, redact, ruleSignals, sha256Hex, systemPrompt, userPrompt,
  type AiAssessment, type AiStatus, type TriageInput,
} from './triage';

type Client = SupabaseClient<Database>;
const TRIAGE_ROLES = ['org_admin', 'complaints_manager', 'agent', 'qa_reviewer'];
export const DEFAULT_MODEL = 'claude-haiku-5-5';

export async function callClaude(
  opts: { apiKey: string; model: string; system: string; user: string; rootCauseIds: Set<string> },
  fetchImpl: typeof fetch = fetch,
): Promise<AiAssessment> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const res = await fetchImpl('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: controller.signal,
      headers: { 'content-type': 'application/json', 'x-api-key': opts.apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: opts.model,
        max_tokens: 1024,
        temperature: 0,
        system: opts.system,
        tools: [ASSESSMENT_TOOL],
        tool_choice: { type: 'tool', name: ASSESSMENT_TOOL.name },
        messages: [{ role: 'user', content: opts.user }],
      }),
    });
    if (!res.ok) throw new Error(`Anthropic API returned ${res.status}`);
    return parseClaudeResponse(await res.json(), opts.rootCauseIds);
  } finally {
    clearTimeout(timer);
  }
}

export async function runTriage(client: Client, userId: string, input: TriageInput, fetchImpl: typeof fetch = fetch) {
  const { data: member, error } = await client.from('org_members')
    .select('role, organisations(copilot_enabled)')
    .eq('org_id', input.orgId).eq('user_id', userId).eq('active', true).maybeSingle();
  if (error) throw error;
  if (!member || !TRIAGE_ROLES.includes(member.role)) throw new Error('Your role cannot use triage in this organisation.');
  const copilotEnabled = !!(member.organisations as { copilot_enabled?: boolean } | null)?.copilot_enabled;

  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const hourAgo = new Date(Date.now() - 3600_000).toISOString();
  const dayAgo = new Date(Date.now() - 86400_000).toISOString();
  const [{ count: mine }, { count: firm }] = await Promise.all([
    supabaseAdmin.from('complaint_triage').select('id', { count: 'exact', head: true }).eq('created_by', userId).gte('created_at', hourAgo),
    supabaseAdmin.from('complaint_triage').select('id', { count: 'exact', head: true }).eq('org_id', input.orgId).gte('created_at', dayAgo),
  ]);
  if ((mine ?? 0) >= USER_HOURLY_LIMIT) throw new Error('You have reached the limit of assessments for this hour. Try again later.');
  if ((firm ?? 0) >= ORG_DAILY_LIMIT) throw new Error('Your organisation has reached its daily triage limit.');

  const { text, redactions } = redact(input.text);
  const signals = ruleSignals(input.text);

  let ai: AiAssessment | null = null;
  let aiStatus: AiStatus = 'disabled';
  const apiKey = process.env['ANTHROPIC_API_KEY'];
  const model = process.env['ANTHROPIC_MODEL'] || DEFAULT_MODEL;
  if (copilotEnabled) {
    if (!apiKey) aiStatus = 'unavailable';
    else {
      const { data: causes } = await client.from('root_causes').select('id,name').eq('org_id', input.orgId).eq('active', true).order('sort_order');
      const list = (causes ?? []).map(c => ({ id: c.id, name: c.name }));
      try {
        ai = await callClaude({ apiKey, model, system: systemPrompt(list), user: userPrompt({ channel: input.channel, language: input.language, text }), rootCauseIds: new Set(list.map(c => c.id)) }, fetchImpl);
        aiStatus = 'ok';
      } catch (e) {
        console.error('Triage AI call failed', e instanceof Error ? e.message : e);
        aiStatus = 'error';
      }
    }
  }

  const result = mergeAssessment(signals, ai);
  const { data: row, error: insertError } = await supabaseAdmin.from('complaint_triage').insert({
    org_id: input.orgId,
    created_by: userId,
    channel: input.channel,
    language: input.language,
    message_redacted: text,
    message_sha256: await sha256Hex(input.text),
    redactions,
    rule_signals: signals,
    ai_status: aiStatus,
    model: ai ? model : null,
    verdict: result.verdict,
    confidence: result.confidence,
    reasons: result.reasons,
    suggested_product: result.product,
    suggested_category: result.category,
    suggested_root_cause_id: result.root_cause_id,
    vulnerability_signals: result.vulnerability_signals,
    needs_person: result.needs_person,
    needs_person_reasons: result.needs_person_reasons,
  }).select('*').single();
  if (insertError) throw insertError;
  return row;
}
