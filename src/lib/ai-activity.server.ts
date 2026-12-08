import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';

type Insert = Database['public']['Tables']['ai_activity']['Insert'];

export async function sha256Hex(text: string): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), b => b.toString(16).padStart(2, '0')).join('');
}

/** Append one AI activity row with the service client (the only writer besides the decision trigger).
 *  A logging failure never undoes the staff member's work; it is reported without any content. */
export async function logAiActivity(admin: SupabaseClient<Database>, row: Insert): Promise<void> {
  const { error } = await admin.from('ai_activity').insert(row);
  if (error) console.warn('AI activity log unavailable', { feature: row.feature, status: row.status, code: error.code });
}
