import { createFileRoute } from '@tanstack/react-router';
import { useSuspenseQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useMembership, membershipQuery } from '@/lib/org';
import { pageHead, settingsQuery, effectiveRule, saveRuleAssignment } from '@/lib/settings';
import { PRODUCTS } from '@/lib/complaints';
import { COUNTRIES } from '@/lib/countries';
import { DEADLINE_UNITS, asUnit, presetProduct, presetsFor, ruleProblem, unitLabel, type DeadlineUnit, type RulePreset } from '@/lib/deadline-rules';
import { Field, Pick } from '@/components/settings/controls';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

export const Route = createFileRoute('/_authenticated/app/settings/rules')({
  staticData: { sitemap: false },
  loader: async ({ context }) => { const m = await context.queryClient.ensureQueryData(membershipQuery); if (m?.org) await context.queryClient.ensureQueryData(settingsQuery(m.org.id)); },
  head: () => pageHead('Rule sets', 'Deadline rules per country and product: business days, weeks or months.'),
  component: Rules,
});

function Rules() { const m = useMembership(); return m?.org ? <RulesContent org={m.org.id} edit={m.role === 'org_admin'} /> : null; }

type Form = { name: string; ack_days: number; final_days: number; final_unit: DeadlineUnit; extended_days: number; extended_unit: DeadlineUnit; legal_basis: string; update_days: number | null };
const EMPTY: Form = { name: '', ack_days: 1, final_days: 15, final_unit: 'business_days', extended_days: 35, extended_unit: 'business_days', legal_basis: '', update_days: null };

function RulesContent({ org, edit }: { org: string; edit: boolean }) {
  const { data } = useSuspenseQuery(settingsQuery(org));
  const qc = useQueryClient();
  const [v, set] = useState<Form>(EMPTY);
  const [editing, setEditing] = useState<string | null>(null);
  const [country, setCountry] = useState('all');
  const [product, setProduct] = useState('all');
  const [rule, setRule] = useState(data.rules[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ['settings', org] });
  async function act(action: () => PromiseLike<{ error: unknown }>, ok = 'Rules saved. Existing deadlines are unchanged.') {
    setBusy(true);
    try { const r = await action(); if (r.error) throw r.error; await refresh(); toast.success(ok); return true; }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save rules.'); return false; }
    finally { setBusy(false); }
  }
  const options = Object.fromEntries(data.rules.map(r => [r.id, r.name]));
  const defaultId = data.rules.find(r => r.is_default)?.id ?? data.rules[0]?.id ?? '';
  const assigned = (cc: string, p: string | null) => data.assignments.some(a => a.country_code === cc && (a.product ?? null) === p);
  const sameTiming = (ruleId: string, p: RulePreset) => { const r = data.rules.find(x => x.id === ruleId); return !!r && r.final_days === p.final_days && asUnit(r.final_unit) === p.final_unit && r.extended_days === p.extended_days && asUnit(r.extended_unit) === p.extended_unit; };
  // "Other" presets show until the country has an assignment for product "other"; payment-services presets only
  // when the country's card complaints currently get different timing.
  const missingPresets = data.countries.flatMap(c => presetsFor(c.country_code).filter(p => p.scope === 'other' ? !assigned(c.country_code, 'other') : !sameTiming(effectiveRule(data.assignments, c.country_code, 'card', defaultId), p)));

  async function addPreset(p: RulePreset) {
    setBusy(true);
    try {
      const existing = data.rules.find(r => r.name === p.name);
      let id = existing?.id;
      if (!id) {
        const { country: _c, scope: _s, ...row } = p;
        const { data: created, error } = await supabase.from('rule_sets').insert({ ...row, org_id: org, is_default: false }).select('id').single();
        if (error) throw error;
        id = created.id;
      }
      const { error } = await saveRuleAssignment(org, id, p.country, presetProduct(p));
      if (error) throw error;
      await refresh();
      toast.success(`${p.name} added. New complaints use it; existing deadlines are unchanged.`);
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not add the rule.'); }
    finally { setBusy(false); }
  }

  return <div className="space-y-7">
    <h2 className="font-semibold">Rule sets</h2>
    <div className="overflow-x-auto"><table className="w-full min-w-[52rem] text-left text-sm">
      <thead><tr className="border-b [&>th]:pr-3 [&>th]:font-medium"><th scope="col" className="py-3">Name</th><th scope="col">Acknowledgement</th><th scope="col">Final</th><th scope="col">Extended</th><th scope="col">Progress updates</th><th scope="col">Legal basis</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
      <tbody>{data.rules.map(r => <tr key={r.id} className="border-b align-top">
        <td className="py-3 pr-3">{r.name}{r.is_default ? ' · Default' : ''}</td>
        <td className="py-3 pr-3">{unitLabel(r.ack_days, 'business_days')}</td>
        <td className="py-3 pr-3">{unitLabel(r.final_days, r.final_unit)}</td>
        <td className="py-3 pr-3">{unitLabel(r.extended_days, r.extended_unit)}</td>
        <td className="py-3 pr-3">{r.update_days ? `Every ${unitLabel(r.update_days, 'business_days')}` : '—'}</td>
        <td className="py-3 pr-3 text-muted-foreground">{r.legal_basis ?? '—'}</td>
        <td className="py-3">{edit && <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => { setEditing(r.id); set({ name: r.name, ack_days: r.ack_days, final_days: r.final_days, final_unit: asUnit(r.final_unit), extended_days: r.extended_days, extended_unit: asUnit(r.extended_unit), legal_basis: r.legal_basis ?? '', update_days: r.update_days ?? null }); }}>Edit</Button>
          <Button variant="ghost" size="sm" disabled={busy || r.is_default} onClick={() => act(() => supabase.rpc('set_default_rule', { _org: org, _rule: r.id }))}>Make default</Button>
        </div>}</td>
      </tr>)}</tbody>
    </table></div>

    {edit && missingPresets.length > 0 && <section aria-labelledby="presets-title" className="rounded-lg border bg-card p-4">
      <h3 id="presets-title" className="font-semibold">Standard rules for your countries</h3>
      <p className="mt-1 text-sm text-muted-foreground">Payment services and e-money complaints follow PSD2 deadlines; other complaints follow each country's own rule. "Other complaints" rules apply to the product "{PRODUCTS.other}".</p>
      <ul className="mt-3 divide-y">{missingPresets.map(p => <li key={p.name} className="flex flex-wrap items-center gap-3 py-2 text-sm">
        <span className="min-w-0 flex-1"><span className="font-medium">{p.name}</span> <span className="text-muted-foreground">— {p.legal_basis}</span></span>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => addPreset(p)}>Add and assign</Button>
      </li>)}</ul>
    </section>}

    {edit && <form className="grid items-end gap-3 sm:grid-cols-3 lg:grid-cols-4" onSubmit={async e => {
      e.preventDefault();
      const problem = ruleProblem(v.final_days, v.final_unit, v.extended_days, v.extended_unit);
      if (problem) { toast.error(problem); return; }
      const row = { ...v, legal_basis: v.legal_basis.trim() || null };
      const ok = await act(() => editing ? supabase.from('rule_sets').update(row).eq('id', editing).eq('org_id', org) : supabase.from('rule_sets').insert({ ...row, org_id: org }));
      if (ok) { setEditing(null); set(EMPTY); }
    }}>
      <Field label="Rule name"><Input required maxLength={120} value={v.name} onChange={e => set({ ...v, name: e.target.value })} /></Field>
      <Field label="Acknowledgement (business days)"><Input type="number" min={0} max={1000} required value={v.ack_days} onChange={e => set({ ...v, ack_days: Number(e.target.value) })} /></Field>
      <Field label="Final response within"><Input type="number" min={1} max={1000} required value={v.final_days} onChange={e => set({ ...v, final_days: Number(e.target.value) })} /></Field>
      <Field label="Final counted in"><Pick value={v.final_unit} options={DEADLINE_UNITS} onChange={u => set({ ...v, final_unit: asUnit(u) })} /></Field>
      <Field label="After a holding response, within"><Input type="number" min={1} max={1000} required value={v.extended_days} onChange={e => set({ ...v, extended_days: Number(e.target.value) })} /></Field>
      <Field label="Extended counted in"><Pick value={v.extended_unit} options={DEADLINE_UNITS} onChange={u => set({ ...v, extended_unit: asUnit(u) })} /></Field>
      <Field label="Progress update every (business days)"><Input type="number" min={1} max={60} placeholder="None" value={v.update_days ?? ''} onChange={e => set({ ...v, update_days: e.target.value === '' ? null : Number(e.target.value) })} /></Field>
      <Field label="Legal basis"><Input maxLength={200} placeholder="e.g. FCA DISP 1.6.2R" value={v.legal_basis} onChange={e => set({ ...v, legal_basis: e.target.value })} /></Field>
      <div className="flex gap-2"><Button disabled={busy}>{editing ? 'Save rule' : 'Create rule'}</Button>{editing && <Button type="button" variant="ghost" onClick={() => { setEditing(null); set(EMPTY); }}>Cancel</Button>}</div>
    </form>}

    <section className="space-y-3"><h3 className="font-semibold">Assignments</h3>
      {edit && <form className="grid min-w-0 items-end gap-3 sm:grid-cols-4" onSubmit={e => { e.preventDefault(); void act(() => saveRuleAssignment(org, rule, country === 'all' ? null : country, product === 'all' ? null : product)); }}>
        <Field label="Country"><Pick value={country} options={{ all: 'Any country', ...Object.fromEntries(data.countries.map(c => [c.country_code, COUNTRIES[c.country_code] ?? c.country_code])) }} onChange={setCountry} /></Field>
        <Field label="Product"><Pick value={product} options={{ all: 'Any product', ...PRODUCTS }} onChange={setProduct} /></Field>
        <Field label="Rule"><Pick value={rule} options={options} onChange={setRule} /></Field>
        <Button disabled={busy || !rule}>Assign rule</Button>
      </form>}
      {data.assignments.map(a => <div key={a.id} className="flex items-center gap-3 border-b py-3 text-sm">
        <p className="min-w-0 flex-1">{a.country_code ? COUNTRIES[a.country_code] : 'Any country'} · {a.product ? PRODUCTS[a.product as keyof typeof PRODUCTS] : 'Any product'} → {options[a.rule_set_id]}</p>
        {edit && <Button size="sm" variant="ghost" onClick={() => act(() => supabase.from('rule_set_assignments').delete().eq('id', a.id).eq('org_id', org))}>Remove</Button>}
      </div>)}
    </section>

    <section><h3 className="mb-3 font-semibold">Effective rules</h3>
      <div className="overflow-x-auto"><table className="w-full text-left text-sm [&_td]:pr-3">
        <thead><tr><th scope="col" className="py-3">Country</th><th scope="col">Product</th><th scope="col">Rule</th></tr></thead>
        <tbody>{data.countries.flatMap(c => Object.entries(PRODUCTS).map(([p, label]) => <tr key={`${c.country_code}-${p}`} className="border-b"><td className="py-2">{COUNTRIES[c.country_code]}</td><td>{label}</td><td>{options[effectiveRule(data.assignments, c.country_code, p, defaultId)] ?? 'None'}</td></tr>))}</tbody>
      </table></div>
    </section>
  </div>;
}
