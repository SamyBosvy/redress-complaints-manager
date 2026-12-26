import { DateInput, dateEntryErrors } from '@/components/date-input';
import { DateTimeInput } from '@/components/date-time-input';
import { firmLocalToIso, toFirmLocal } from '@/lib/dates';
import { AccessibleField } from '@/components/accessible-field';
import { TEST_COMPLAINT } from '@/lib/onboarding';
import { DuplicateWarning, useDuplicateWarning } from '@/components/customer-history';
import { eligibleHandler } from "@/lib/settings";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { z } from "zod";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { membershipQuery, useMembership } from "@/lib/org";
import { COUNTRIES } from "@/lib/countries";
import { CATEGORIES, CHANNELS, LANGUAGES, PRODUCTS, countriesQuery, membersQuery } from "@/lib/complaints";
import {triagePrefillQuery,decideTriage} from '@/lib/triage-query';
import { COMPLAINANT_TYPES, UNREGULATED_REASONS, adrRoute } from '@/lib/regulation';
import { phoneWarning } from '@/lib/spain';
import { sentOnProblem } from '@/lib/france';
import { DUTY_OUTCOMES, dutyDefault, isDutyOutcome } from '@/lib/consumer-duty';
const DUTY_LABELS = Object.fromEntries(Object.entries(DUTY_OUTCOMES).map(([k, o]) => [k, o.label]));

export const Route = createFileRoute("/_authenticated/app/new")({
  staticData: { sitemap: false },
  validateSearch: (search:Record<string,unknown>):{test?:boolean;triage?:string} => ({...(search['test']===true||search['test']==='true'?{test:true}:{}),...(z.string().uuid().safeParse(search['triage']).success?{triage:String(search['triage'])}:{})}),
  loaderDeps:({search})=>({triage:search.triage}),
  loader: async ({ context,deps }) => {
    const m = await context.queryClient.ensureQueryData(membershipQuery);
    if(!m?.org)throw new Error('Select an organisation.');
    await Promise.all([
      context.queryClient.ensureQueryData(countriesQuery(m.org.id)),
      context.queryClient.ensureQueryData(membersQuery(m.org.id)),
    ]);
    return {triage:deps.triage?await context.queryClient.ensureQueryData(triagePrefillQuery(m.org.id,deps.triage)):null};
  },
  head: () => ({ meta: [{ title: "New complaint — Redress" }, { name: "description", content: "Log a customer complaint for your firm." }, { property: "og:title", content: "New complaint — Redress" }, { property: "og:description", content: "Log a customer complaint for your firm." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: NewComplaintPage,
});

function NewComplaintPage() { const search = Route.useSearch(); return <NewComplaint key={search.triage ?? 'manual'} />; }

/** Plain wording for an unanswered choice, instead of the validator's own "Invalid enum value…". */
const pick = (message: string) => ({ errorMap: () => ({ message }) });
type FieldErrors = Partial<Record<string, string>>;
/** The first problem of each field, keyed by field name. */
function fieldErrors(issues: readonly { message: string; path: (string | number)[] }[]): FieldErrors {
  const out: FieldErrors = {};
  for (const i of issues) out[String(i.path[0])] ??= i.message;
  return out;
}
const schema = z.object({
  received_at: z.string().min(1, "Date received is required"),
  customer_sent_on: z.string(),
  channel: z.enum(Object.keys(CHANNELS) as [keyof typeof CHANNELS], pick("Choose a channel")),
  country_code: z.string().min(2, "Country is required"),
  language: z.string(),
  complainant_name: z.string().trim().min(1, "Customer name is required").max(200),
  complainant_email: z.string().trim().email("Invalid email").max(255).or(z.literal("")),
  complainant_phone: z.string().trim().max(50),
  customer_ref: z.string().trim().max(100),
  vulnerable: z.boolean(),
  vulnerability_failure: z.boolean(),
  product: z.enum(Object.keys(PRODUCTS) as [keyof typeof PRODUCTS], pick("Choose a product")),
  category: z.enum(Object.keys(CATEGORIES) as [keyof typeof CATEGORIES], pick("Choose a category")),
  duty_outcome: z.string(),
  summary: z.string().trim().min(1, "Summary is required").max(10000),
  desired_outcome: z.string().trim().max(5000),
  assigned_to: z.string(),
  priority: z.enum(["standard", "high"], pick("Choose a priority")),
  regulated: z.enum(["yes", "no"], pick("Say whether the complaint is regulated")),
  complainant_type: z.enum(Object.keys(COMPLAINANT_TYPES) as [keyof typeof COMPLAINANT_TYPES], pick("Choose a complainant type")),
  unregulated_reason: z.string(),
  unregulated_note: z.string().trim().max(500),
}).refine(d => d.regulated === "yes" || Object.hasOwn(UNREGULATED_REASONS, d.unregulated_reason), { message: "Choose why the complaint is unregulated", path: ["unregulated_reason"] })
  .refine(d => d.regulated === "yes" || d.unregulated_reason !== "other" || d.unregulated_note.length > 0, { message: "Explain why the complaint is unregulated", path: ["unregulated_note"] });

function NewComplaint() {
  const m = useMembership()!;
  const orgId = m.org!.id;
  const { data: countries } = useSuspenseQuery(countriesQuery(orgId));
  const { data: members } = useSuspenseQuery(membersQuery(orgId));
  const qc = useQueryClient();
  const navigate = useNavigate();
  const test = Route.useSearch().test === true;
  const triage=Route.useLoaderData().triage;
  const [saved,setSaved]=useState<{id:string;reference:string}|null>(null);
  const [busy, setBusy] = useState(false);
  const [v, setV] = useState({
    received_at: toFirmLocal(new Date(), m.org!.time_zone), customer_sent_on: '', duty_outcome: '', channel: triage?.channel??"", country_code: countries.length === 1 ? countries[0]?.country_code??'' : "",
    language: triage?.language??"en", complainant_name: test?TEST_COMPLAINT.complainant_name:"", complainant_email: "", complainant_phone: "", customer_ref: test?TEST_COMPLAINT.customer_ref:"",
    vulnerable: Array.isArray(triage?.vulnerability_signals)&&triage.vulnerability_signals.length>0, vulnerability_failure: false, product: triage?.suggested_product??"", category: triage?.suggested_category??"", summary: triage?.message_redacted??(test?TEST_COMPLAINT.summary:""), desired_outcome: "",
    assigned_to: m.role === "agent" ? m.user.id : "none", priority: "standard",
    regulated: "yes", complainant_type: "consumer", unregulated_reason: "", unregulated_note: "",
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const form = useRef<HTMLFormElement>(null);
  const set = (k: keyof typeof v) => (val: string | boolean) => { setV((p) => ({ ...p, [k]: val })); setErrors(({ [k]: _done, ...rest }) => rest); };
  // Show every problem next to its field and take the person to the first one.
  function show(problems: FieldErrors) {
    setErrors(problems);
    requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
  }
  const duplicateLookup = useDuplicateWarning(orgId, { customerRef: v.customer_ref, email: v.complainant_email });

  if (m.role === "read_only") return <p className="text-muted-foreground">Read-only users cannot log complaints.</p>;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if(saved&&triage){setBusy(true);try{await decideTriage(orgId,triage.id,'logged',saved.id);await finish(saved);}catch{toast.error(`Complaint ${saved.reference} is saved. Retry to record the triage link; do not log it again.`);}finally{setBusy(false);}return;}
    const p = schema.safeParse(v);
    const entryErrors = dateEntryErrors(form.current);
    if (!p.success) { show({ ...fieldErrors(p.error.issues), ...entryErrors }); return; }
    if (Object.keys(entryErrors).length) { show(entryErrors); return; }
    const received = firmLocalToIso(p.data.received_at, m.org!.time_zone);
    if (Date.parse(received) > Date.now() + 60_000) { show({ received_at: "The date received can't be in the future" }); return; }
    const d = p.data;
    const sentProblem = d.country_code === 'FR' ? sentOnProblem(d.customer_sent_on, d.received_at.slice(0, 10)) : null;
    if (sentProblem) { show({ customer_sent_on: sentProblem }); return; }
    setBusy(true);
    const { data, error } = await supabase.from("complaints").insert({
      org_id: orgId,
      received_at: received,
      customer_sent_on: d.country_code === 'FR' && d.customer_sent_on ? d.customer_sent_on : null,
      channel: d.channel, country_code: d.country_code, language: d.language,
      complainant_name: d.complainant_name, complainant_email: d.complainant_email || null,
      complainant_phone: d.complainant_phone || null, customer_ref: d.customer_ref || null,
      vulnerable: d.vulnerable, vulnerability_failure: d.vulnerability_failure,
      duty_outcome: d.country_code === 'GB' ? (isDutyOutcome(d.duty_outcome) ? d.duty_outcome : dutyDefault(d.category)) : null,
      product: d.product, category: d.category, summary: d.summary, desired_outcome: d.desired_outcome || null,
      assigned_to: d.assigned_to === "none" ? null : d.assigned_to, priority: d.priority,
      regulated: d.regulated === "yes", complainant_type: d.complainant_type,
      unregulated_reason: d.regulated === "yes" ? null : d.unregulated_reason,
      unregulated_note: d.regulated === "yes" ? null : d.unregulated_note || null,
    }).select("id,reference").single();
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    if(triage){setSaved(data);setBusy(true);try{await decideTriage(orgId,triage.id,'logged',data.id);}catch{toast.error(`Complaint ${data.reference} is saved. Retry to record the triage link; do not log it again.`);setBusy(false);return;}setBusy(false);}
    await finish(data);
  }
  async function finish({id,reference}:{id:string;reference:string}){
    await qc.invalidateQueries({ queryKey: ["queue"] });
    await qc.invalidateQueries({ queryKey: ["setup-progress",orgId] });
    await qc.invalidateQueries({queryKey:['triage',orgId]});
    toast.success(`Complaint ${reference} logged.`);
    navigate({ to: "/app/c/$id", params: { id } });
  }

  const countryOpts = countries.length ? Object.fromEntries(countries.map((c) => [c.country_code, COUNTRIES[c.country_code] ?? c.country_code])) : COUNTRIES;

  return (
    <form ref={form} noValidate onSubmit={submit} className="mx-auto max-w-4xl">
      <h1 className="text-2xl font-semibold">New complaint</h1>
      <p className="mt-1 text-sm text-muted-foreground">Fields marked * are required. The reference and deadlines are set automatically.</p>
      {triage&&<p role="note" className="mt-4 border-l-4 border-primary bg-primary/5 p-3 text-sm">Prefilled from an advisory triage assessment. Add the customer’s details and check all suggestions before saving.{triage.message_redacted.length>10000&&' Shorten the summary to the existing 10,000-character limit before saving.'}</p>}
      {saved&&<p role="alert" className="mt-3 text-sm">Complaint {saved.reference} has already been saved. Retry only records its triage link.</p>}

      <Section title="Receipt">
        <F label="Date and time received *" error={errors['received_at']}><DateTimeInput name="received_at" timeLabel="Time received" value={v.received_at} max={toFirmLocal(new Date(), m.org!.time_zone)} onChange={set("received_at")} /></F>
        <F label="Channel *" error={errors['channel']}><Pick value={v.channel} onChange={set("channel")} options={CHANNELS} /></F>
        <F label="Customer country *" error={errors['country_code']}><Pick value={v.country_code} onChange={set("country_code")} options={countryOpts} /></F>
        <F label="Language"><Pick value={v.language} onChange={set("language")} options={LANGUAGES} /></F>
        {v.country_code === 'FR' && <F label="Date the customer sent it" error={errors['customer_sent_on']}><DateInput name="customer_sent_on" className="tabular" value={v.customer_sent_on} max={v.received_at.slice(0, 10)} onChange={(e) => set("customer_sent_on")(e.target.value)} /><span className="mt-1 block text-xs text-muted-foreground">Postmark date for letters. France: the 2-month answer deadline counts from this date (ACPR 2022-R-01).</span></F>}
        {phoneWarning(v.country_code, v.channel) && <p role="note" className="border-l-4 border-warning bg-muted p-3 text-sm sm:col-span-2">{phoneWarning(v.country_code, v.channel)}</p>}
      </Section>

      <Section title="Complainant">
        <F label="Name *" error={errors['complainant_name']}><Input value={v.complainant_name} onChange={(e) => set("complainant_name")(e.target.value)} /></F>
        <F label="Customer / account ID" error={errors['customer_ref']}><Input value={v.customer_ref} onChange={(e) => set("customer_ref")(e.target.value)} onBlur={duplicateLookup.onBlur} /></F>
        <F label="Email" error={errors['complainant_email']}><Input type="email" value={v.complainant_email} onChange={(e) => set("complainant_email")(e.target.value)} onBlur={duplicateLookup.onBlur} /></F>
        <F label="Phone" error={errors['complainant_phone']}><Input value={v.complainant_phone} onChange={(e) => set("complainant_phone")(e.target.value)} /></F>
        <div className="sm:col-span-2 space-y-2">
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={v.vulnerable} onCheckedChange={(c) => set("vulnerable")(!!c)} /> Vulnerable customer
          </label>
          {v.vulnerable && <p className="text-xs text-muted-foreground">Support details can be assessed on the case after logging it.</p>}
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={v.vulnerability_failure} onCheckedChange={(c) => set("vulnerability_failure")(!!c)} /> The complaint is about how we handled the customer's vulnerability
          </label>
        </div>
      </Section>

      <Section title="Complaint">
        <F label="Product *" error={errors['product']}><Pick value={v.product} onChange={set("product")} options={PRODUCTS} /></F>
        <F label="Category *" error={errors['category']}><Pick value={v.category} onChange={set("category")} options={CATEGORIES} /></F>
        {v.country_code === "GB" && <F label="Consumer Duty outcome"><Pick value={isDutyOutcome(v.duty_outcome) ? v.duty_outcome : dutyDefault(v.category) ?? ""} onChange={set("duty_outcome")} options={DUTY_LABELS} /></F>}
        <div className="sm:col-span-2"><F label="Summary *" error={errors['summary']}><Textarea rows={4} value={v.summary} onChange={(e) => set("summary")(e.target.value)} /></F></div>
        <div className="sm:col-span-2"><F label="Outcome the customer wants" error={errors['desired_outcome']}><Textarea rows={2} value={v.desired_outcome} onChange={(e) => set("desired_outcome")(e.target.value)} /></F></div>
      </Section>

      <Section title="Regulation">
        <F label="Regulated? *"><Pick value={v.regulated} onChange={set("regulated")} options={{ yes: "Regulated — about a payment or e-money service", no: "Unregulated" }} /></F>
        <F label="Complainant type *"><Pick value={v.complainant_type} onChange={set("complainant_type")} options={COMPLAINANT_TYPES} /></F>
        {v.regulated === "no" && <>
          <F label="Why unregulated *" error={errors['unregulated_reason']}><Pick value={v.unregulated_reason} onChange={set("unregulated_reason")} options={UNREGULATED_REASONS} /></F>
          <F label={v.unregulated_reason === "other" ? "Explanation *" : "Explanation"} error={errors['unregulated_note']}><Input maxLength={500} value={v.unregulated_note} onChange={(e) => set("unregulated_note")(e.target.value)} placeholder="No customer personal data" /></F>
        </>}
        {(() => { const r = adrRoute({ regulated: v.regulated === "yes", complainant_type: v.complainant_type, country_code: v.country_code }, countries.find(c => c.country_code === v.country_code)?.adr_name); return <p role="note" className={`sm:col-span-2 border-l-4 p-3 text-sm ${r.open ? "border-primary bg-primary/5" : "border-warning bg-muted"}`}><span className="font-medium">{r.label}.</span> {r.detail}</p>; })()}
      </Section>

      <Section title="Handling">
        <F label="Assigned to">
          <Pick value={v.assigned_to} onChange={set("assigned_to")} options={{ none: "Unassigned", ...Object.fromEntries(members.filter(eligibleHandler).map((x) => [x.user_id, x.name])) }} />
        </F>
        <F label="Priority"><Pick value={v.priority} onChange={set("priority")} options={{ standard: "Standard", high: "High" }} /></F>
      </Section>

      <DuplicateWarning lookup={duplicateLookup} />
      {Object.keys(errors).length > 0 && <p role="alert" className="mt-6 border-l-4 border-destructive bg-destructive/8 p-3 text-sm">{Object.keys(errors).length === 1 ? "One field needs attention" : `${Object.keys(errors).length} fields need attention`} before the complaint can be logged: {Object.values(errors).join("; ")}.</p>}
      <div className="mt-6 flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={() => navigate({ to: "/app" })}>Cancel</Button>
        <Button type="submit" disabled={busy}>{saved?'Retry triage link':'Log complaint'}</Button>
      </div>
    </form>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="mt-6 min-w-0 rounded-lg border bg-card p-5">
      <legend className="px-1 text-sm font-semibold">{title}</legend>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}
function F({ label, error, children }: { label: string; error?: string | undefined; children: React.ReactNode }) {
  return <AccessibleField label={label} error={error}>{children}</AccessibleField>;
}
function Pick({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: Record<string, string> }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger><SelectValue placeholder="Select" /></SelectTrigger>
      <SelectContent>{Object.entries(options).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
    </Select>
  );
}
