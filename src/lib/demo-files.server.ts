// Server-only. The demo seed runs in SQL and cannot put files in storage, so after a demo reset this adds the
// fictional documents an ombudsman case file needs (customer correspondence + a firm document) to the demo
// ombudsman cases. Idempotent: a complaint that already has attachments is left alone. Never runs for real firms.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';

type DemoFile = { name: string; category: 'correspondence' | 'firm_document'; text: string };

const FILES: Record<string, DemoFile[]> = {
  'Emily Carter': [
    { name: 'Customer complaint email.txt', category: 'correspondence', text: 'From: Emily Carter (fictional demo customer)\nSubject: Fraud on my account\n\nI paid an invoice from what I thought was my builder. The payee warning only appeared after I had confirmed the second payment. You have since paid the money back, but the stress was awful and I want £300 and an apology.\n' },
    { name: 'Scam warning screens at the time.txt', category: 'firm_document', text: 'Northwind Payments EMI (fictional demo firm)\nConfirmation of payee and scam warning screens shown in the app between 1 and 31 October 2026.\nStep 1: payee name check. Step 2: generic scam warning before confirming a new payee.\n' },
  ],
  'Orla Fitzgerald': [
    { name: 'Customer complaint email.txt', category: 'correspondence', text: 'From: Orla Fitzgerald (fictional demo customer)\nSubject: Payments I did not make\n\nTwo card payments I did not make appeared on my statement. Please refund them.\n' },
    { name: 'Card transaction log extract.txt', category: 'firm_document', text: 'Northwind Payments EMI (fictional demo firm)\nCard transaction log extract for the disputed payments: time, merchant, device and authentication method.\n' },
  ],
};

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');

export async function ensureDemoFiles(admin: SupabaseClient<Database>) {
  const { data: state } = await admin.from('demo_state').select('org_id').eq('id', 1).maybeSingle();
  const org = state?.org_id;
  if (!org) return;
  const { data: cases } = await admin.from('complaints').select('id,complainant_name').eq('org_id', org).in('complainant_name', Object.keys(FILES));
  for (const c of cases ?? []) {
    const { count } = await admin.from('complaint_attachments').select('id', { count: 'exact', head: true }).eq('complaint_id', c.id);
    if (count) continue;
    for (const f of FILES[c.complainant_name ?? ''] ?? []) {
      const bytes = new TextEncoder().encode(f.text);
      const path = `${org}/${c.id}/${crypto.randomUUID()}-${f.name.replace(/[^A-Za-z0-9._-]+/g, '-')}`;
      const up = await admin.storage.from('attachments').upload(path, bytes, { contentType: 'text/plain', upsert: false });
      if (up.error) throw up.error;
      const sha256 = hex(await crypto.subtle.digest('SHA-256', bytes));
      const { error } = await admin.from('complaint_attachments').insert({ org_id: org, complaint_id: c.id, storage_path: path, file_name: f.name, mime_type: 'text/plain', size_bytes: bytes.length, sha256, category: f.category });
      if (error) { await admin.storage.from('attachments').remove([path]); throw error; }
    }
  }
}
