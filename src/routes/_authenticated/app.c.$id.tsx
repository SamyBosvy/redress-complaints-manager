import { firmToday, formatDateTime, formatDay } from '@/lib/dates';
import { STAGES as STAGE_LABELS } from '@/lib/ombudsman';
import { CountryBadge } from '@/components/country-flag';
import { DeadlineTrack } from '@/components/deadline-track';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { letterFooter, regulatoryStatement, withFooter } from "@/lib/firm-identity";
import { CaseTimeline } from '@/components/case-timeline';
import { NoteComposer } from '@/components/note-composer';
import { parseTimelineSearch } from '@/lib/timeline';
import { CaseAttachments } from '@/components/case-attachments';
import { SupportNeeds } from '@/components/support-needs';
import { AuditHistory } from '@/components/audit-history';
import { CaseReopen } from '@/components/case-reopen';
import { CaseReopenRequests } from '@/components/case-reopen-requests';
import { CaseAdr } from '@/components/case-adr';
import { CaseClassification, ClassificationBadges } from '@/components/case-classification';
import { adrRoute, classificationValue, NO_ROUTE_TEXT, offersReferral, withoutAdrReferral } from '@/lib/regulation';
import { EditComplaintDetails } from '@/components/edit-complaint-details';
import { canEditDetails } from '@/lib/complaint-details';
import { rootCausesQuery,type RootCause } from '@/lib/root-causes';
import { RootCauseSelect } from '@/components/root-cause-select';
import { CloseChecklistDialog } from '@/components/close-checklist';
import { CaseQuickResolution } from '@/components/case-quick-resolution';
import { quickClose } from '@/lib/quick-resolution';
import { ackIssues, ackRegime } from '@/lib/ack-rules';
import { fortyDayIssues, updateState } from '@/lib/ireland';
import { languageIssue } from '@/lib/spain';
import { mediatorIssues, sentDateCounts } from '@/lib/france';
import { DUTY_OUTCOMES, isDutyOutcome } from '@/lib/consumer-duty';
import { CustomerPortal, createPortalLink } from '@/components/customer-portal';
import { PaymentDisputes } from '@/components/payment-disputes';
import { AppScamClaimCard } from '@/components/app-scam-claim';
import { CaseRestriction, RestrictedBadge } from '@/components/case-restriction';
import { LetterCheck } from '@/components/letter-check';
import { CaseSummary, CaseTranslationCard } from '@/components/ai-insights';
import { CaseOmbudsman } from '@/components/ombudsman-case';
import { canCheckLetter } from '@/lib/letter-check';
import { firmDate } from '@/lib/reopening';
import { CaseClockPause } from '@/components/case-clock-pause';
import { nextStatuses, transitionRequirement, workflowError } from '@/lib/workflow';
import { AccessibleField } from '@/components/accessible-field';
import { createFileRoute, Link } from "@tanstack/react-router";
import { queryOptions, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Copy, FileDown, Printer } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DeadlineClock } from "@/components/deadline-clock";
import { DeadlineStrip } from "@/components/deadline-strip";
import { letterDate } from "@/lib/letters";
import { eligibleHandler } from "@/lib/settings";
import { openPausesQuery } from "@/lib/clock-pauses";
import { StatusPill } from "@/components/status-pill";
import { CustomerHistory } from '@/components/customer-history';
import { CaseLetters } from '@/components/case-letters';
import { caseLettersQuery } from '@/lib/case-letters-query';
import { matchLetterEvent } from '@/lib/case-letters';
import {DeadlineRecalculation} from '@/components/deadline-recalculation';
import {canRecalculate} from '@/lib/workspace-access';
import { membershipQuery, useMembership } from "@/lib/org";
import { COUNTRIES } from "@/lib/countries";
import { letterTemplateFor } from "@/lib/template-language";
import { CATEGORIES, CHANNELS, LANGUAGES, PRODUCTS, STATUSES, countriesQuery, membersQuery, type Status } from "@/lib/complaints";
import { openGaps, CUSTOM_LETTER_NOTE, DELAY_PLACEHOLDER, editLetterDraft, letterDraft, withDelayReason, adrScheme, caseMergeValues, composerGroups, formatDate, hasAdrBlock, isFinal, letterTypeLabel, mergeTemplate, needsAdrBlock, parseChoice, statusAfterLetter, type CustomLetterType } from "@/lib/letters";
import { customLetterTypesQuery } from "@/lib/custom-letter-types";
import { SelectGroup, SelectLabel } from "@/components/ui/select";
import { templatesQuery } from "./app.templates";
import type { Database } from "@/integrations/supabase/types";
import { CURRENCIES, caseCurrency } from '@/lib/currencies';
import { loadPdfFont } from '@/lib/pdf-font';

const ruleSetQuery = (org: string, rule: string | null | undefined) => queryOptions({
  queryKey: ['rule-set', org, rule], enabled: !!rule,
  queryFn: async () => { const { data, error } = await supabase.from('rule_sets').select('name,legal_basis,update_days,final_unit').eq('org_id', org).eq('id', rule!).maybeSingle(); if (error) throw error; return data; },
});

const caseQuery = (id: string) =>
  queryOptions({
    queryKey: ["case", id],
    queryFn: async () => {
      const c = await supabase.from("complaint_queue").select("*").eq("id", id).single();
      if (c.error) throw c.error;
      const {data:privacy,error:privacyError}=await supabase.from('complaints').select('privacy_processing,withdrawal_reason,redress_none,goodwill_none,adr_rights_given,root_cause_id,regulated,complainant_type,unregulated_reason,unregulated_note,vulnerability_failure,quick_resolution,quick_accepted_at,quick_acceptance_note,rule_set_id,customer_sent_on,duty_outcome,restricted,restricted_reason,restricted_by,restricted_at').eq('org_id',c.data.org_id ?? '').eq('id',id).single();
      if(privacyError)throw privacyError;
      let noticeReceipt: {privacy_notice_language: string | null} | null = null;
      if (c.data.channel === 'web_form' && c.data.org_id) {
        const {data:receipt,error:receiptError} = await supabase.rpc('public_form_notice_receipt', {_org:c.data.org_id,_case:id});
        if(receiptError)throw receiptError;
        if(receipt && typeof receipt === 'object' && !Array.isArray(receipt) && ('privacy_notice_language' in receipt)) noticeReceipt = {privacy_notice_language:typeof receipt['privacy_notice_language'] === 'string' ? receipt['privacy_notice_language'] : null};
      }
      return { c: {...c.data,...privacy}, noticeReceipt };
    },
  });

type CaseRecord = Awaited<ReturnType<NonNullable<ReturnType<typeof caseQuery>['queryFn']>>>['c'];

export const Route = createFileRoute("/_authenticated/app/c/$id")({
  staticData: { sitemap: false },
  validateSearch: parseTimelineSearch,
  loader: async ({ context, params }) => {
    const m = await context.queryClient.ensureQueryData(membershipQuery);
    if(!m?.org)return;
    const orgId = m.org.id;
    await Promise.all([
      context.queryClient.ensureQueryData(caseQuery(params.id)),
      context.queryClient.ensureQueryData(membersQuery(orgId)),
      context.queryClient.ensureQueryData(templatesQuery(orgId)),
      context.queryClient.ensureQueryData(countriesQuery(orgId)),
    ]);
  },
  head: () => ({ meta: [{ title: "Complaint — Redress" }, { name: "description", content: "Review complaint details, correspondence and the case timeline." }, { property: "og:title", content: "Complaint — Redress" }, { property: "og:description", content: "Review complaint details, correspondence and the case timeline." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: CaseView,
  errorComponent: CaseUnavailable,
});

type Patch = Database["public"]["Tables"]["complaints"]["Update"];
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- before/after hold a different shape for each event kind
type Detail = { body?: string; reference?: string; stage?: string; referral?: string; items?: number; file_sent_on?: string; outstanding?: number; letter?: string; fix?: number; consider?: number; restricted?: boolean; user?: string; dispute?: string; change?: string; state?: string; refund_due?: string; refunded_on?: string; paused_days?: number; final?: string; accepted_at?: string; note?: string; window_ends?: string; changes?: Record<string,{old:unknown;new:unknown}>; channel?: string; before?: any; after?: any; reason?: string; template?: string; custom_type_id?: string; custom_type_name?: string; text?: string; comment?: string; path?: string; name?: string };

const OUTCOMES = { upheld: "Upheld", partially_upheld: "Partially upheld", not_upheld: "Not upheld", withdrawn: "Withdrawn" } as const;

function CaseView() {
  const { id } = Route.useParams();
  const navigate = Route.useNavigate();
  const m = useMembership()!;
  const orgId = m.org!.id;
  const qc = useQueryClient();
  const { data: { c, noticeReceipt } } = useSuspenseQuery(caseQuery(id));
  const { data: members } = useSuspenseQuery(membersQuery(orgId));
  const {data:causes=[]}=useQuery(rootCausesQuery(orgId));
  const {data:configuredCountries=[]}=useQuery(countriesQuery(orgId));
  const {data:deadlineRule=null}=useQuery(ruleSetQuery(orgId,c.rule_set_id));
  const nameOf = (u: string | null | undefined) => (u ? members.find((x) => x.user_id === u)?.name ?? "Unknown user" : "Unassigned");
  const canEdit = !c.anonymised_at && !c.privacy_processing && m.role !== "read_only" && (m.role !== "agent" || !c.assigned_to || c.assigned_to === m.user.id);
  const [closeOpen,setCloseOpen] = useState(false);
  const [nextOpen,setNextOpen] = useState(false);
  const [transitionBusy,setTransitionBusy] = useState(false);
  const [letterOpen, setLetterOpen] = useState(false);
  const [expandedLetters, setExpandedLetters] = useState<Set<string>>(new Set());
  const [revealLetter, setRevealLetter] = useState<string | null>(null);
  const [tab, setTab] = useState<'overview'|'letters'|'attachments'|'notes'|'audit'>('overview');
  const lettersResult = useQuery(caseLettersQuery(orgId, id, Boolean(c.anonymised_at)));
  const pauses = useQuery(openPausesQuery(orgId));
  const { data: letterTypes = [] } = useQuery(customLetterTypesQuery(orgId));
  const letters = c.anonymised_at ? [] : lettersResult.data ?? [];
  const {data:updateDue=null}=useQuery({queryKey:['progress-update-due',orgId,id,c.status,letters.length],enabled:!!deadlineRule?.update_days,queryFn:async()=>{const {data,error}=await supabase.rpc('progress_update_due',{_org:orgId,_case:id});if(error)throw error;return (data as string|null)??null;}});
  const updateInfo=updateState(updateDue,firmToday());
  const toggleLetter = (letterId: string) => setExpandedLetters(current => {
    const next = new Set(current);
    if (next.has(letterId)) next.delete(letterId); else next.add(letterId);
    return next;
  });
  const showLetter = (letterId: string) => {
    setExpandedLetters(current => new Set([...current, letterId]));
    setRevealLetter(letterId);
    setTab('letters');
    requestAnimationFrame(() => {
      document.getElementById(`letter-${letterId}`)?.scrollIntoView({ block: 'center' });
      document.getElementById(`letter-${letterId}`)?.focus({ preventScroll: true });
    });
  };

  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ["case", id] }), qc.invalidateQueries({ queryKey: ["queue"] }), qc.invalidateQueries({ queryKey: ['case-letters', orgId, id] }), qc.invalidateQueries({ queryKey: ['timeline', orgId, id] })]);

  async function update(patch: Patch) {
    const { error } = await supabase.from("complaints").update(patch).eq("id", id);
    if (error) { toast.error(workflowError(error.message)); return false; }
    await refresh();
    return true;
  }

  const status = c.status as Status;

  return (
    <div className="mx-auto max-w-7xl">
      <div className="flex items-center justify-between gap-3 print:hidden"><Link to="/app" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft aria-hidden="true" className="h-4 w-4" /> Queue</Link><Button variant="outline" size="sm" onClick={() => window.print()}><Printer aria-hidden="true" className="h-4 w-4" /> Print case</Button></div>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="font-mono text-sm text-muted-foreground">{c.reference}</p>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold">{c.complainant_name}</h1>
            <StatusPill status={status} /><RestrictedBadge restricted={c.restricted} />{c.vulnerable&&<span className="rounded border px-2 py-1 text-xs text-muted-foreground">Support needs</span>}<ClassificationBadges c={c} adrName={configuredCountries.find(x=>x.country_code===c.country_code)?.adr_name}/><CaseReopen orgId={orgId} id={id} role={m.role} mode={m.org?.reopen_deadline_mode??'restart'} c={c} onSaved={refresh}/>
          </div>
          {c.anonymised_at && <p className="mt-1 text-sm text-muted-foreground">Working records anonymised · Historical audit retained</p>}
          {c.legal_hold && <p className="mt-1 text-sm text-warning">Legal hold · Excluded from retention anonymisation</p>}
          <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground"><span>{CATEGORIES[c.category!]} · {PRODUCTS[c.product!]} · {COUNTRIES[c.country_code!] ?? c.country_code}</span><CountryBadge code={c.country_code} language={c.language} /></p>
        </div>
        <div className="flex flex-wrap gap-2">{c.id && c.org_id && canEditDetails(m.role,m.user.id,c) && <EditComplaintDetails c={{...c,id:c.id,org_id:c.org_id}} countries={configuredCountries.map(x=>x.country_code)} onSaved={refresh}/>} {canEdit && <Button onClick={() => setLetterOpen(true)}>Generate letter</Button>}</div>
      </div>

      <DeadlineStrip paused={!!c.id && !!pauses.data?.has(c.id)} c={{ status, days_left: c.days_left, final_due: c.final_due, extended_due: c.extended_due, holding_sent_at: c.holding_sent_at, ack_due: c.ack_due, closed_at: c.closed_at, resolved_within_deadline: c.resolved_within_deadline }} receivedAt={c.received_at} />
      <DeadlineTrack c={{ received_at: c.received_at, acknowledged_at: c.acknowledged_at, ack_due: c.ack_due, holding_sent_at: c.holding_sent_at, final_due: c.final_due, extended_due: c.extended_due, final_sent_at: finalSentAt(letters), closed_at: c.closed_at, adr_escalated_on: c.adr_escalated_on, adr_decision_on: c.adr_decision_on, status }} />
      <CaseReopenRequests org={orgId} id={id} user={m.user.id} role={m.role} defaultMode={m.org?.reopen_deadline_mode??'restart'} onSaved={refresh}/>
      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Tabs value={tab} onValueChange={v => setTab(v as typeof tab)} className="min-w-0">
          <TabsList className="h-auto w-full flex-wrap justify-start gap-1 print:hidden" aria-label="Case sections">
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="letters">Letters{letters.length ? <span className="ml-1.5 rounded-full bg-background px-1.5 text-xs tabular">{letters.length}</span> : null}</TabsTrigger>
            <TabsTrigger value="attachments">Attachments</TabsTrigger>
            <TabsTrigger value="notes">Notes</TabsTrigger>
            {['org_admin', 'complaints_manager', 'read_only'].includes(m.role ?? '') && <TabsTrigger value="audit">Audit</TabsTrigger>}
          </TabsList>
          {/* forceMount keeps every section in the page, so printing the case still prints all of it. */}
          <TabsContent forceMount value="overview" className="print-values data-[state=inactive]:hidden print:data-[state=inactive]:block space-y-6 pt-4">
          <Card title="Handling">
            <div className="grid gap-4 sm:grid-cols-3">
              {m.role!=="read_only"&&<div className="space-y-2"><Button variant="outline" disabled={!canEdit || !nextStatuses(status,m.role,m.org?.qa_required ?? false,canEdit).length} onClick={()=>setNextOpen(true)}>Next step</Button></div>}
              <Field label="Assigned to">
                <Select value={c.assigned_to ?? "none"} disabled={!canEdit} onValueChange={(v) => update({ assigned_to: v === "none" ? null : v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Unassigned</SelectItem>
                    {members.filter((x) => eligibleHandler(x) || x.user_id === c.assigned_to).map((x) => <SelectItem key={x.user_id} value={x.user_id}>{x.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Priority">
                <Select value={c.priority!} disabled={!canEdit} onValueChange={(v) => update({ priority: v as "standard" | "high" })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="standard">Standard</SelectItem><SelectItem value="high">High</SelectItem></SelectContent>
                </Select>
              </Field>
            </div>
          </Card>

          <Card title="Complaint">
            <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              <Item k="Received" v={formatDateTime(c.received_at)} />
              <Item k="Channel" v={CHANNELS[c.channel!]} />
              <Item k="Email" v={c.complainant_email} />
              <Item k="Phone" v={c.complainant_phone} />
              <Item k="Customer ID" v={c.customer_ref} />
              <Item k="Language" v={LANGUAGES[c.language as keyof typeof LANGUAGES] ?? c.language} />
              {noticeReceipt && <Item k="Privacy notice acknowledged" v={noticeReceipt.privacy_notice_language ? (LANGUAGES[noticeReceipt.privacy_notice_language as keyof typeof LANGUAGES] ?? noticeReceipt.privacy_notice_language) : 'Default notice (language unspecified)'} />}
              <Item k="Vulnerable" v={c.vulnerable ? "Yes" : "No"} />
              <Item k="About our handling of vulnerability" v={c.vulnerability_failure ? "Yes" : "No"} />
              {c.country_code === "GB" && <Item k="Consumer Duty outcome" v={isDutyOutcome(c.duty_outcome) ? `${DUTY_OUTCOMES[c.duty_outcome].label} (${DUTY_OUTCOMES[c.duty_outcome].rule})` : "Not set"} />}
            </dl>
            <h3 className="mt-5 text-xs font-medium uppercase tracking-wide text-muted-foreground">Summary</h3>
            <p className="mt-1 whitespace-pre-wrap text-sm">{c.summary}</p>
            {c.desired_outcome && <>
              <h3 className="mt-4 text-xs font-medium uppercase tracking-wide text-muted-foreground">Outcome the customer wants</h3>
              <p className="mt-1 whitespace-pre-wrap text-sm">{c.desired_outcome}</p>
            </>}
          </Card>

          {c.id&&c.org_id&&<CaseClassification c={{...c,id:c.id,org_id:c.org_id}} adrName={configuredCountries.find(x=>x.country_code===c.country_code)?.adr_name} canChange={!c.anonymised_at&&!c.legal_hold&&!c.privacy_processing&&(m.role==='org_admin'||m.role==='complaints_manager'||(m.role==='agent'&&c.assigned_to===m.user.id))} onSaved={refresh}/>}
          {c.id&&c.org_id&&<CaseClockPause c={{...c,id:c.id,org_id:c.org_id}} canChange={!c.anonymised_at&&!c.legal_hold&&!c.privacy_processing&&(m.role==='org_admin'||m.role==='complaints_manager'||(m.role==='agent'&&c.assigned_to===m.user.id))} onSaved={refresh}/>}
          {c.id&&c.org_id&&<CaseQuickResolution c={{...c,id:c.id,org_id:c.org_id}} letters={letters} canChange={!c.anonymised_at&&!c.legal_hold&&!c.privacy_processing&&(m.role==='org_admin'||m.role==='complaints_manager'||(m.role==='agent'&&c.assigned_to===m.user.id))} onSaved={refresh}/>}
          <SupportNeeds org={orgId} id={id} role={m.role} user={m.user.id} assigned={c.assigned_to} locked={Boolean(c.anonymised_at||c.privacy_processing||c.legal_hold||status==='closed')} zone={m.org?.time_zone??'Europe/Dublin'} onSaved={refresh}/>
          {c.id && c.org_id && c.country_code === 'GB' && (c.category === 'fraud_or_scam' || c.product === 'credit_transfer') && <Card title="APP scam reimbursement (UK)"><AppScamClaimCard orgId={c.org_id} caseId={c.id} today={firmDate(new Date().toISOString(), m.org?.time_zone ?? 'Europe/Dublin')} vulnerable={!!c.vulnerable} canEdit={!c.anonymised_at && !c.privacy_processing && status !== 'closed' && (m.role === 'org_admin' || m.role === 'complaints_manager' || (m.role === 'agent' && c.assigned_to === m.user.id))} /></Card>}
          {c.id && c.org_id && c.product !== 'other' && <Card title="Payment disputes"><PaymentDisputes orgId={c.org_id} caseId={c.id} today={firmDate(new Date().toISOString(), m.org?.time_zone ?? 'Europe/Dublin')} currency={caseCurrency(c.country_code, m.org?.base_currency ?? 'EUR')} suggestUnauthorised={c.category === 'unauthorised_transaction'} canEdit={!c.anonymised_at && !c.privacy_processing && status !== 'closed' && (m.role === 'org_admin' || m.role === 'complaints_manager' || (m.role === 'agent' && c.assigned_to === m.user.id))} /></Card>}
          <OutcomeCard causes={causes} c={c} baseCurrency={caseCurrency(c.country_code, m.org?.base_currency ?? 'EUR')} canEdit={canEdit && c.status !== 'closed'} onSave={update} />
          {c.id && c.org_id && <section className="border-t pt-5"><h2 className="mb-4 text-sm font-semibold">Ombudsman case</h2><CaseOmbudsman c={{ id: c.id, org_id: c.org_id, status: c.status, assigned_to: c.assigned_to, anonymised_at: c.anonymised_at, privacy_processing: c.privacy_processing }} role={m.role} userId={m.user.id} today={firmDate(new Date().toISOString(), m.org?.time_zone ?? 'Europe/Dublin')} firm={m.org?.legal_name ?? ''} onSaved={refresh} /></section>}
          <CaseAdr timeZone={m.org?.time_zone??'Europe/Dublin'} orgId={orgId} id={id} role={m.role} userId={m.user.id} c={c} body={configuredCountries.find(x=>x.country_code===c.country_code)?.adr_name ?? ''} currency={caseCurrency(c.country_code, m.org?.base_currency ?? 'EUR')} noRoute={adrRoute(c,configuredCountries.find(x=>x.country_code===c.country_code)?.adr_name).open?undefined:'No ombudsman route for this complaint, so no escalation can be recorded. If the ombudsman has accepted it anyway, change the classification first.'} onSaved={refresh}/>
          </TabsContent>
          <TabsContent forceMount value="letters" className="data-[state=inactive]:hidden print:data-[state=inactive]:block space-y-6 pt-4">
          <CaseLetters letters={letters} loading={lettersResult.isPending} error={lettersResult.isError} anonymised={Boolean(c.anonymised_at)} members={members} reference={c.reference ?? ''} firm={m.org?.legal_name ?? ''} address={m.org?.firm_address} identity={m.org} expanded={expandedLetters} onToggle={toggleLetter} revealId={revealLetter} customTypes={letterTypes} onGenerate={canEdit ? () => setLetterOpen(true) : undefined} />

          </TabsContent>
          <TabsContent forceMount value="attachments" className="data-[state=inactive]:hidden print:data-[state=inactive]:block space-y-6 pt-4">
          <CaseAttachments org={orgId} id={id} user={m.user.id} role={m.role} assigned={c.assigned_to} anonymised={Boolean(c.anonymised_at)} processing={Boolean(c.privacy_processing)} legalHold={Boolean(c.legal_hold)} members={members} onSaved={refresh}/>
          </TabsContent>
          <TabsContent forceMount value="notes" className="data-[state=inactive]:hidden print:data-[state=inactive]:block space-y-6 pt-4">
          <div className="print:hidden"><Card title="Internal notes">
            <p className="mb-2 text-xs text-muted-foreground">Never shown to the customer. Notes appear in the timeline; filter it with Notes.</p>
            {((canEdit && (m.role !== 'agent' || c.assigned_to === m.user.id)) || (m.role === 'read_only' && !c.anonymised_at && !c.privacy_processing)) && <NoteComposer org={orgId} id={id} onSaved={refresh}/>}
          </Card></div>
          </TabsContent>
          {['org_admin', 'complaints_manager', 'read_only'].includes(m.role ?? '') && <TabsContent forceMount value="audit" className="data-[state=inactive]:hidden print:data-[state=inactive]:block space-y-6 pt-4"><AuditHistory orgId={orgId} role={m.role} zone={m.org?.time_zone ?? 'Europe/Dublin'} filters={{}} caseId={id} /></TabsContent>}
        </Tabs>

        <aside aria-label="Deadlines, customer history and timeline" className="space-y-6 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:self-start lg:overflow-y-auto lg:pr-1 print:static print:max-h-none print:overflow-visible">
          {c.id && c.org_id && m.org?.copilot_enabled && !c.anonymised_at && !c.privacy_processing && <div className="print:hidden"><Card title="AI summary"><CaseSummary orgId={c.org_id} caseId={c.id} /></Card></div>}
          {c.id && c.org_id && m.org?.copilot_enabled && !c.anonymised_at && !c.privacy_processing && c.language && c.language !== 'en' && <Card title="Translation (AI)"><CaseTranslationCard orgId={c.org_id} caseId={c.id} /></Card>}
          {c.id && c.org_id && <CaseRestrictionCard c={{...c,id:c.id,org_id:c.org_id}} role={m.role} members={members} onSaved={refresh} />}
          {c.id && c.org_id && <Card title="Customer link and messages"><CustomerPortal orgId={c.org_id} caseId={c.id} canManage={!c.anonymised_at && !c.privacy_processing && (m.role === "org_admin" || m.role === "complaints_manager" || (m.role === "agent" && c.assigned_to === m.user.id))} /></Card>}
          <Card title="Deadlines">
            <dl className="space-y-2 text-sm tabular">
              {deadlineRule && <Row k="Deadline rule" v={deadlineRule.legal_basis ? `${deadlineRule.name} — ${deadlineRule.legal_basis}` : deadlineRule.name} />}
              <Row k="Received" v={formatDate(c.received_at)} />
              {c.customer_sent_on && <Row k={sentDateCounts(c.country_code, deadlineRule?.final_unit) ? "Sent by the customer (deadline counts from here)" : "Sent by the customer"} v={formatDate(c.customer_sent_on)} />}
              <Row k="Acknowledgement due" v={formatDate(c.ack_due)} />
              {updateInfo && updateDue && <div className="flex justify-between gap-4"><dt className={updateInfo.tone==='muted'?'text-muted-foreground':updateInfo.tone==='warning'?'font-medium text-warning':'font-medium text-destructive'}>{updateInfo.label}</dt><dd className="text-right">{formatDate(updateDue)}</dd></div>}
              <Row k="Final response due" v={formatDate(c.final_due)} strike={!!c.holding_sent_at} />
              <Row k="Extended deadline" v={!c.extended_due || c.extended_due === c.final_due ? "None under this rule" : c.holding_sent_at ? formatDate(c.extended_due) : `${formatDate(c.extended_due)} if a holding response is justified`} />
              {c.holding_reason && <Row k="Reason for delay" v={c.holding_reason} />}
            </dl>
            <div className="mt-4 flex items-center justify-between border-t pt-3 text-sm">
              <span className="text-muted-foreground">Business days remaining</span>
              <DeadlineClock complaintId={c.id} daysLeft={c.days_left} status={status} due={c.holding_sent_at ? c.extended_due : c.final_due} receivedAt={c.received_at} />
            </div>
            {canRecalculate(m.role,Boolean(c.anonymised_at),c.privacy_processing) && c.country_code && c.product && c.received_at && <DeadlineRecalculation org={orgId} id={id} country={c.country_code} product={c.product} received={c.received_at} dates={{ack_due:c.ack_due,final_due:c.final_due,extended_due:c.extended_due}} onSaved={refresh}/>}
          </Card>

          <CustomerHistory orgId={orgId} currentId={id} identity={c.anonymised_at ? {} : { customerRef: c.customer_ref, email: c.complainant_email }} />

          <CaseTimeline org={orgId} id={id} user={m.user.id} search={Route.useSearch()} onSearch={search => { void navigate({ search, replace: true }); }} nameOf={nameOf} renderEvent={e => <EventLine e={e} types={letterTypes} nameOf={nameOf} letterId={matchLetterEvent(e, letters)} letterKind={letters.find(l => l.id === matchLetterEvent(e, letters))?.kind} onLetter={showLetter}/>}/>

        </aside>
      </div>

      {nextOpen && <Dialog open onOpenChange={setNextOpen}><DialogContent className="max-h-[90dvh] overflow-y-auto"><DialogHeader><DialogTitle>Next step</DialogTitle></DialogHeader>{nextStatuses(status,m.role,m.org?.qa_required ?? false,canEdit).map(next=>{const requirement=transitionRequirement(next,status,letters,c.holding_reason);return <div key={next} className="space-y-1"><Button className="w-full whitespace-normal" variant="outline" disabled={transitionBusy || (next!=='closed' && (!!requirement || lettersResult.isPending || lettersResult.isError))} onClick={async()=>{if(next==='closed'){setNextOpen(false);setCloseOpen(true);return;}setTransitionBusy(true);try{if(await update({status:next}))setNextOpen(false);}finally{setTransitionBusy(false);}}}>{STATUSES[next]}</Button>{requirement && <p className="text-sm text-muted-foreground">{requirement}</p>}</div>;})}</DialogContent></Dialog>}
      {closeOpen && <CloseChecklistDialog causes={causes} c={c} finalSent={quickClose(c,letters)?.evidenceSent ?? (['final_response_sent','escalated_to_adr'].includes(status) && letters.some(l=>l.kind.startsWith('final_') && l.status==='sent'))} quickNote={quickClose(c,letters)?.note} baseCurrency={caseCurrency(c.country_code, m.org?.base_currency ?? 'EUR')} adrRequired={quickClose(c,letters)?.adrRequired ?? adrRoute(c,configuredCountries.find(x=>x.country_code===c.country_code)?.adr_name).open} onClose={()=>setCloseOpen(false)} onSave={update}/>}
      {letterOpen && <LetterDialog c={c} onClose={() => setLetterOpen(false)} onSent={refresh} />}
    </div>
  );
}

type Ev = { kind: string; detail: unknown };
function EventLine({ e, types, nameOf, letterId, letterKind, onLetter }: { e: Ev; types: CustomLetterType[]; nameOf: (u: string | null) => string; letterId?: string | undefined; letterKind?: string | undefined; onLetter: (id: string) => void }) {
  const d = (e.detail ?? {}) as Detail;
  switch (e.kind) {
    case "reopen_requested": case "reopen_request_approved": case "reopen_request_rejected": return <p className="whitespace-pre-wrap break-words">{d.text || e.kind.replaceAll('_',' ')}</p>;
    case "adr_escalated": case "adr_decision": return <p>{d.text || "ADR working record removed"}</p>;
    case "details_edited": return <div><p>Details updated: {d.reason}</p><ul className="mt-1 space-y-1">{Object.entries(d.changes??{}).map(([key,value])=><li key={key} className="break-words">{key.replace(/_/g," ")}: {String(value.old??"—")} → {String(value.new??"—")}</li>)}</ul></div>;
    case "quick_resolution_recorded": return <p>Resolved quickly: customer accepted on {formatDateTime(d.accepted_at)}{d.note ? ` — ${d.note}` : ''}{d.window_ends ? ` (window ended ${formatDay(d.window_ends)})` : ''}</p>;
    case "quick_resolution_cleared": return <p>Fast resolution removed: back to the full process</p>;
    case "clock_paused": return <p>Clock paused: {d.reason}</p>;
    case "customer_message": return <p>The customer sent a message through their link (see Customer link and messages).</p>;
    case "portal_link_created": return <p>Customer link created.</p>;
    case "customer_feedback": return <p>Customer rated the handling {String((d as Record<string, unknown>)["rating"] ?? "")} out of 5 on their status page</p>;
    case "app_claim": return <p>{String(d.text ?? "APP scam claim updated")}</p>;
    case "payment_dispute": return <p>{d.dispute === "chargeback" ? `Chargeback ${d.change === "insert" ? "recorded" : "updated"}: ${String(d.state ?? "")}` : `Unauthorised payment ${d.change === "insert" ? "recorded" : "updated"}: ${d.state === "refunded" ? `refunded ${d.refunded_on ? formatDate(d.refunded_on) : ""}` : d.state === "withheld" ? "refund withheld, suspected fraud reported" : `refund due by ${d.refund_due ? formatDate(d.refund_due) : ""}`}`}</p>;
    case "portal_links_revoked": return <p>Customer links turned off.</p>;
    case "ombudsman_case": return <p>{d.change === "registered" ? `Ombudsman case registered: ${String(d.body ?? "")} ${String(d.reference ?? "")}${d.referral === "premature" ? " (firm to answer first)" : ""}` : d.change === "stage" ? `Ombudsman case stage: ${STAGE_LABELS[String(d.stage) as keyof typeof STAGE_LABELS] ?? String(d.stage ?? "")}` : d.change === "file_built" ? `Ombudsman case file built (${String(d.items ?? 0)} items)` : d.change === "file_sent" ? `Case file sent to the ombudsman ${d.file_sent_on ? formatDate(String(d.file_sent_on)) : ""}` : "Ombudsman escalation recorded"}</p>;
    case "ai_case_summary": return <p>AI summary of the case made{Number(d.outstanding ?? 0) ? ` (${d.outstanding} outstanding item${Number(d.outstanding) === 1 ? "" : "s"})` : ""}.</p>;
    case "ai_letter_check": return <p>AI letter check{d.letter ? ` (${String(d.letter).replaceAll("_", " ")})` : ""}: {Number(d.fix ?? 0) + Number(d.consider ?? 0) === 0 ? "no findings" : `${d.fix ?? 0} to fix, ${d.consider ?? 0} to consider`}.</p>;
    case "restriction": return <p className="whitespace-pre-wrap break-words">{d.restricted ? "Access restricted to named people" : "Restriction removed"}{d.reason ? `: ${d.reason}` : ""}</p>;
    case "case_access": return <p className="whitespace-pre-wrap break-words">{d.change === "granted" ? `Access given to ${nameOf(d.user ?? null)}${d.reason ? `: ${d.reason}` : ""}` : `Access removed for ${nameOf(d.user ?? null)}`}</p>;
    case "clock_resumed": return <p>Clock resumed after {d.paused_days} {d.paused_days === 1 ? 'day' : 'days'}: final response now due {formatDay(d.final)}</p>;
    case "classification_changed": return <div><p>Classification changed: {d.reason}</p><ul className="mt-1 space-y-1">{Object.entries(d.changes??{}).map(([key,value])=><li key={key} className="break-words">{{regulated:"Regulation",complainant_type:"Complainant type",unregulated_reason:"Why unregulated",unregulated_note:"Explanation"}[key]??key}: {classificationValue(key,value.old)} → {classificationValue(key,value.new)}</li>)}</ul></div>;
    case "created": return <p>Complaint logged via {CHANNELS[d.channel as keyof typeof CHANNELS] ?? d.channel}</p>;
    case "status": return <p>Status: {STATUSES[d.before as Status]} → <strong>{STATUSES[d.after as Status]}</strong></p>;
    case "reassigned": return <p>Reassigned: {nameOf(d.before)} → <strong>{nameOf(d.after)}</strong></p>;
    case "deadline": return <p>Deadline: {formatDate(d.before)} → <strong>{formatDate(d.after)}</strong>{d.reason ? ` (${d.reason})` : ""}</p>;
    case "deadline_recalculated": return <p>Deadlines recalculated{d.reason ? `: ${d.reason}` : ''}</p>;
    case "outcome": return <p>Outcome updated: {d.after?.outcome ? OUTCOMES[d.after.outcome as keyof typeof OUTCOMES] : "—"}</p>;
    case "priority": return <p>Priority: {d.before} → <strong>{d.after}</strong></p>;
    case "letter_sent": case "letter_drafted": {
      // QA approvals before 0087 logged the generic template 'final': use the letter's own type when we have it.
      const template = d.template === "final" ? (letterKind ?? "final") : String(d.template);
      const label = template === "final" ? "Final response" : letterTypeLabel(template, d.custom_type_id, types, d.custom_type_name);
      const verb = e.kind === "letter_drafted" ? "Letter drafted for QA approval" : "Letter sent";
      return <p>{letterId ? <a href={`#letter-${letterId}`} className="text-primary hover:underline" onClick={event => { event.preventDefault(); onLetter(letterId); }}>{verb}: <strong>{label}</strong></a> : <>{verb}: <strong>{label}</strong></>}</p>; }
    case "qa_returned": return <p className="whitespace-pre-wrap">Final response returned by QA{d.comment ? `: ${d.comment}` : ''}</p>;
    case "note": return <p className="whitespace-pre-wrap rounded bg-muted px-2 py-1">{d.text}</p>;
    case "attachment": return <p>Attachment added</p>;
    case "attachment_removed": return <p>Attachment removed</p>;
    default: return <p>{e.kind}</p>;
  }
}

function OutcomeCard({ c, causes, baseCurrency, canEdit, onSave }: { causes:RootCause[]; c: CaseRecord; baseCurrency: string; canEdit: boolean; onSave: (p: Patch) => Promise<boolean> }) {
  const [v, setV] = useState({
    outcome: c.outcome ?? "", redress_amount: c.redress_amount ?? "", redress_currency: c.redress_currency ?? baseCurrency,
    goodwill_amount: c.goodwill_amount ?? "", goodwill_currency: c.goodwill_currency ?? baseCurrency,
    root_cause_id: c.root_cause_id ?? "", root_cause_note: c.root_cause_note ?? "",
  });
  const num = (x: string | number) => (x === "" ? null : Math.max(0, Number(x)));
  return (
    <Card title="Outcome">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Outcome">
          <Select value={v.outcome} disabled={!canEdit} onValueChange={(o) => setV({ ...v, outcome: o })}>
            <SelectTrigger><SelectValue placeholder="Not decided" /></SelectTrigger>
            <SelectContent>{Object.entries(OUTCOMES).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
        <Field label="Root cause"><RootCauseSelect disabled={!canEdit} value={v.root_cause_id} legacy={c.root_cause_category} causes={causes} onChange={value=>setV({...v,root_cause_id:value})}/></Field>
        <Field label="Redress paid">
          <div className="flex gap-2">
            <Input type="number" min={0} step="0.01" className="tabular" disabled={!canEdit} value={v.redress_amount} onChange={(e) => setV({ ...v, redress_amount: e.target.value })} />
            <Select disabled={!canEdit} value={v.redress_currency} onValueChange={(currency) => setV({ ...v, redress_currency: currency })}>
              <SelectTrigger className="w-24 shrink-0" aria-label="Redress currency"><SelectValue /></SelectTrigger>
              <SelectContent>{CURRENCIES.map((currency) => <SelectItem key={currency} value={currency}>{currency}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        </Field>
        <Field label="Goodwill gesture">
          <div className="flex gap-2">
            <Input type="number" min={0} step="0.01" className="tabular" disabled={!canEdit} value={v.goodwill_amount} onChange={(e) => setV({ ...v, goodwill_amount: e.target.value })} />
            <Select disabled={!canEdit} value={v.goodwill_currency} onValueChange={(currency) => setV({ ...v, goodwill_currency: currency })}>
              <SelectTrigger className="w-24 shrink-0" aria-label="Goodwill currency"><SelectValue /></SelectTrigger>
              <SelectContent>{CURRENCIES.map((currency) => <SelectItem key={currency} value={currency}>{currency}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        </Field>
        <div className="sm:col-span-2"><Field label="Root cause details"><Textarea rows={2} disabled={!canEdit} value={v.root_cause_note} maxLength={2000} onChange={(e) => setV({ ...v, root_cause_note: e.target.value })} /></Field></div>
      </div>
      {c.status === 'closed' && !c.anonymised_at && <p className="mt-4 text-sm text-muted-foreground">This complaint is closed. Reopen it to change the outcome.</p>}
      {canEdit && (
        <div className="mt-4 flex justify-end">
          <Button variant="outline" onClick={async () => {
            if (await onSave({
              outcome: (v.outcome || null) as keyof typeof OUTCOMES | null, redress_amount: num(v.redress_amount), redress_currency: v.redress_amount === "" ? null : v.redress_currency || null,
              goodwill_amount: num(v.goodwill_amount), goodwill_currency: v.goodwill_amount === "" ? null : v.goodwill_currency || null,
              redress_none: false, goodwill_none: false, root_cause_id: v.root_cause_id || null, root_cause_note: v.root_cause_note || null,
            })) toast.success("Outcome saved.");
          }}>Save outcome</Button>
        </div>
      )}
    </Card>
  );
}

function LetterDialog({ c, onClose, onSent }: { c: CaseRecord; onClose: () => void; onSent: () => Promise<unknown> }) {
  const m = useMembership()!;
  const orgId = m.org!.id;
  const { data: templates } = useSuspenseQuery(templatesQuery(orgId));
  const { data: countries } = useSuspenseQuery(countriesQuery(orgId));
  const { data: members } = useSuspenseQuery(membersQuery(orgId));
  const { data: letterRule = null } = useQuery(ruleSetQuery(orgId, c.rule_set_id));
  const { data: types = [] } = useQuery(customLetterTypesQuery(orgId));
  const [choice, setChoice] = useState<string>(c.status === "received" ? "acknowledgement" : "holding");
  const { kind, customTypeId } = parseChoice(choice);
  const customType = types.find(t => t.id === customTypeId) ?? null;
  const sameType = (x: { kind: string; custom_type_id: string | null }) => x.kind === kind && (x.custom_type_id ?? null) === customTypeId;
  const [lang, setLang] = useState<string>(c.language ?? "en");
  const [subject, setSubject] = useState("");
  const [letter, setLetter] = useState(() => letterDraft(""));
  const body = letter.body;
  const setBody = (change: (body: string) => string) => setLetter((l) => editLetterDraft(l, change(l.body)));
  const [reason, setReason] = useState("");
  const [linkBusy, setLinkBusy] = useState(false);
  const [loadedKey, setLoadedKey] = useState("");
  const adr = countries.find((x) => x.country_code === c.country_code);
  const agent = members.find((x) => x.user_id === (c.assigned_to ?? m.user.id));
  const {data:causes=[]}=useQuery(rootCausesQuery(orgId));

  const route = adrRoute(c, adr?.adr_name);
  const stripReferral = needsAdrBlock(kind, customType) && !route.open;
  const stripAckReferral = kind === "acknowledgement" && !route.open;
  const key = `${choice}:${lang}:${stripReferral}:${stripAckReferral}`;
  const values = caseMergeValues(c, { firm: m.org?.legal_name ?? '', address: m.org?.firm_address, firmEmail:m.org?.complaints_email, procedureUrl: m.org?.complaints_procedure_url, regulatoryStatement: m.org ? regulatoryStatement(m.org, lang) : '', agent: agent?.name, agentEmail:agent?.email, adrName: adr?.adr_name, adrContact: [adr?.adr_contact, adr?.adr_website].filter(Boolean).join(', '), language:lang, extended:kind==='holding', rootCause:causes.find(x=>x.id===c.root_cause_id)?.name??c.root_cause_category??'' });
  if (loadedKey !== key) {
    const t = templates.find((x) => sameType(x) && x.language === lang) ?? templates.find((x) => sameType(x) && x.language === "en");
    setSubject(mergeTemplate(t?.subject ?? "", values));
    // Keep an already-typed delay reason when the letter type or language is switched.
    setLetter(withDelayReason(letterDraft(mergeTemplate(stripReferral ? withoutAdrReferral(t?.body ?? "", lang).text : stripAckReferral ? withoutAdrReferral(t?.body ?? "", lang, false).text : t?.body ?? "", values)), reason));
    setLoadedKey(key);
  }
  const tpl = templates.find((x) => sameType(x) && x.language === lang);
  const adrMissing = needsAdrBlock(kind, customType) && route.open && tpl && !hasAdrBlock(tpl.body);

  const langProblem = languageIssue(c.country_code, c.language, lang);
  const fortyDay = kind === "holding" && !!letterRule?.update_days ? fortyDayIssues(body, { adrName: adr?.adr_name, adrContact: values.adr_body_contact, routeOpen: route.open }) : [];
  const mediator = isFinal(kind) && c.country_code === "FR" ? mediatorIssues(body, { adrName: adr?.adr_name, adrContact: values.adr_body_contact, routeOpen: route.open }) : [];
  const ackProblems = kind === "acknowledgement" ? ackIssues(body, { country: c.country_code, reference: c.reference, dateReceived: values.date_received, finalDeadline: values.final_deadline, procedureUrl: m.org?.complaints_procedure_url, adrName: adr?.adr_name, adrContact: values.adr_body_contact, routeOpen: route.open }) : [];
  const used = tpl ?? templates.find((x) => sameType(x) && x.language === "en");
  // The delay reason and the customer link have their own field and button below; everything else is written in the letter.
  const gaps = openGaps(`${subject}\n${body}`, `${used?.subject ?? ""}\n${used?.body ?? ""}`).filter(g => g !== DELAY_PLACEHOLDER && g !== "{portal_link}");
  const finalBlocked = isFinal(kind) && !["acknowledged","under_investigation","holding_response_sent","reopened"].includes(c.status ?? "");
  const draft = isFinal(kind) && m.org?.qa_required;
  async function markSent() {
    if(finalBlocked)return;
    if (kind === "holding" && !reason.trim()) { toast.error("Record the reason for the delay."); return; }
    if (langProblem) { toast.error(langProblem); return; }
    if (body.includes("{portal_link}")) { toast.error("Create the customer link first (button under the letter), or remove {portal_link}."); return; }
    if (fortyDay.length) { toast.error(`This letter is missing: ${fortyDay.map(p => p.label.toLowerCase()).join('; ')} (CPC 2025 Reg 105(4)(f)).`); return; }
    if (mediator.length) { toast.error(`This final response is missing: ${mediator.map(p => p.label.toLowerCase()).join('; ')} (ACPR 2022-R-01).`); return; }
    if (ackProblems.length) { toast.error(`This acknowledgement is missing: ${ackProblems.map(p => p.label.toLowerCase()).join('; ')}.`); return; }
    if ((stripReferral || stripAckReferral) && offersReferral(body, adr?.adr_name)) { toast.error(`This complaint has no ombudsman route: remove the referral to ${adr?.adr_name} before sending.`); return; }
    if (kind === "holding" && body.includes(DELAY_PLACEHOLDER)) { toast.error(`Replace ${DELAY_PLACEHOLDER} in the letter before sending.`); return; }
    if (gaps.length) { toast.error(`Replace ${gaps.join(", ")} in the letter before sending.`); return; }
    // One database step (0088 send_letter): the letter and the case's status / holding date are saved together or not at all.
    const { error } = await supabase.rpc("send_letter", { _org: orgId, _case: c.id!, _kind: kind, _custom_type_id: (customTypeId ?? null) as string, _language: lang, _subject: subject, _body: body, _holding_reason: (kind === "holding" ? reason.trim().slice(0, 1000) : null) as string });
    if (error) { toast.error(workflowError(error.message)); return; }
    const next = statusAfterLetter(kind, c.status!, m.org!.qa_required);
    await onSent();
    toast.success(next === "pending_qa" ? "Final response sent to QA for approval." : "Letter recorded as sent.");
    onClose();
  }

  async function pdf() {
    try {
      if (!m.org) return;
      const { letterPdf } = await import('@/lib/letter-pdf');
      const font = await loadPdfFont();
      letterPdf({ firm: m.org.legal_name, address: m.org.firm_address, date: letterDate(new Date().toISOString(), lang), subject, body, footer: letterFooter(m.org, lang) }, font).save(`${c.reference}-${kind === 'custom' ? (customType?.name ?? 'custom').replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase() : kind}.pdf`);
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Could not generate PDF.'); }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[90dvh] max-w-3xl flex-col">
        <DialogHeader><DialogTitle>Generate letter</DialogTitle></DialogHeader>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
          <div className="grid gap-3 sm:grid-cols-2">
            <Select value={choice} onValueChange={setChoice}>
              <SelectTrigger aria-label="Letter type"><SelectValue /></SelectTrigger>
              <SelectContent>{composerGroups(types, c.country_code, !!letterRule?.update_days).map(g => <SelectGroup key={g.label}><SelectLabel>{g.label}</SelectLabel>{g.options.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectGroup>)}</SelectContent>
            </Select>
            <Select value={lang} onValueChange={setLang}>
              <SelectTrigger aria-label="Letter language"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(LANGUAGES).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {letterTemplateFor(templates, kind, lang, customTypeId).warning && <p role="status" className="text-sm text-warning">{letterTemplateFor(templates, kind, lang, customTypeId).warning}</p>}
          {kind === "custom" && <p className="text-sm text-muted-foreground">{CUSTOM_LETTER_NOTE}</p>}
          {kind === "custom" && !tpl && !templates.some(x => sameType(x)) && <p className="text-sm text-warning">No template saved for this letter type yet.</p>}
          {draft && <p className="text-sm text-warning">Draft — pending QA</p>}
          {langProblem && <p role="note" className="border-l-4 border-warning bg-muted p-3 text-sm">{langProblem}</p>}
          {body.includes("{portal_link}") && <div role="note" className="flex flex-wrap items-center gap-3 border-l-4 border-primary bg-muted p-3 text-sm"><span>This letter has a {"{portal_link}"} placeholder for the customer's private link.</span><Button type="button" size="sm" variant="outline" disabled={linkBusy} onClick={async () => { setLinkBusy(true); try { const url = await createPortalLink(orgId, c.id!); setBody(b => b.replaceAll("{portal_link}", url)); } catch (e) { toast.error(e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String(e.message) : "Could not create the link."); } finally { setLinkBusy(false); } }}>Create customer link</Button></div>}
          {kind === "holding" && !!letterRule?.update_days && <div role="note" className={`border-l-4 p-3 text-sm ${fortyDay.length ? 'border-warning bg-muted' : 'border-success bg-success/10'}`}>
            <p className="font-medium">{fortyDay.length ? 'Missing for CPC 2025 Reg 105(4)(f) (not resolved in 40 working days):' : 'Meets CPC 2025 Reg 105(4)(f).'}</p>
            {fortyDay.length > 0 && <ul className="mt-1 list-disc space-y-0.5 pl-5">{fortyDay.map(p => <li key={p.label}>{p.label} — {p.fix}</li>)}</ul>}
          </div>}
          {isFinal(kind) && c.country_code === "FR" && route.open && <div role="note" className={`border-l-4 p-3 text-sm ${mediator.length ? 'border-warning bg-muted' : 'border-success bg-success/10'}`}>
            <p className="font-medium">{mediator.length ? 'Missing for ACPR Recommendation 2022-R-01 (mediator):' : 'Meets ACPR Recommendation 2022-R-01 (mediator, how and when).'}</p>
            {mediator.length > 0 && <ul className="mt-1 list-disc space-y-0.5 pl-5">{mediator.map(p => <li key={p.label}>{p.label} — {p.fix}</li>)}</ul>}
          </div>}
          {kind === "acknowledgement" && ackRegime(c.country_code) && <div role="note" className={`border-l-4 p-3 text-sm ${ackProblems.length ? 'border-warning bg-muted' : 'border-success bg-success/10'}`}>
            <p className="font-medium">{ackProblems.length ? `Missing for ${ackRegime(c.country_code)!.regime}:` : `Meets ${ackRegime(c.country_code)!.regime}.`}</p>
            {ackProblems.length > 0 && <ul className="mt-1 list-disc space-y-0.5 pl-5">{ackProblems.map(p => <li key={p.check}>{p.label} <span className="text-muted-foreground">({p.source})</span> — {p.fix}</li>)}</ul>}
          </div>}
          {finalBlocked && <p className="text-sm text-warning">A final response cannot be re-sent while awaiting QA or after it has been sent.</p>}
          {stripReferral && <p role="note" className="border-l-4 border-warning bg-muted p-3 text-sm"><span className="font-medium">{route.label}.</span> The ombudsman paragraph was replaced with a no-route statement{lang in NO_ROUTE_TEXT ? '' : ' in English'}. Check it before sending.</p>}
          {adrMissing && <p className="text-sm text-warning">This {kind === "custom" ? "letter" : "final response"} template has no ADR referral block.</p>}
          {!adr?.adr_name && isFinal(kind) && <p className="text-sm text-warning">No ADR body is set for this customer's country.</p>}
          {adrScheme(adr?.adr_name) === "fos" && isFinal(kind) && <p className="text-sm text-warning">Enclose the Financial Ombudsman Service consumer leaflet with this final response.</p>}
          <Input aria-label="Letter subject" value={subject} onChange={(e) => setSubject(e.target.value)} />
          {kind === "holding" && (
            <div className="space-y-1.5">
              <Label htmlFor="letter-delay-reason">Reason for the delay *</Label>
              <Input id="letter-delay-reason" value={reason} maxLength={1000} onChange={(e) => { const next = e.target.value; setLetter((l) => withDelayReason(l, next)); setReason(next); }} />
              <p className="text-xs text-muted-foreground">{!c.extended_due || c.extended_due === c.final_due
                ? <>This rule gives no extra time: the holding response explains the delay, but the final response is still due {formatDate(c.final_due)}.</>
                : <>Use a holding response only when the delay is caused by exceptional circumstances beyond the firm's control (PSD2 art. 101, FCA DISP 1.6.2AR). Give that reason here; the letter must also state the new deadline, {formatDate(c.extended_due)}.</>}</p>
            </div>
          )}
          {gaps.length > 0 && <p role="note" className="border-l-4 border-warning bg-muted p-3 text-sm"><span className="font-medium">Still to write:</span> {gaps.join(", ")}. The letter can't be sent until {gaps.length === 1 ? "this is" : "these are"} replaced with your own text.</p>}
          <Textarea aria-label="Letter body" rows={14} value={body} onChange={(e) => { const next = e.target.value; setBody(() => next); }} />
          {m.org?.copilot_enabled && c.id && canCheckLetter(m.role, m.user.id, c.assigned_to) && <LetterCheck orgId={orgId} caseId={c.id} kind={(kind === "custom" ? (customType?.name ?? "custom") : kind).slice(0, 40)} language={lang} subject={subject} body={body} />}
          {m.org && (letterFooter(m.org, lang).length
            ? <p className="whitespace-pre-wrap border-t pt-2 text-xs text-muted-foreground"><span className="font-medium">Footer on the PDF and copied text:</span>{"\n"}{letterFooter(m.org, lang).join("\n")}</p>
            : <p className="text-sm text-warning">No firm identity footer: an Org Admin can add the registered office, company number, regulator and reference in Settings → Organisation.</p>)}
        </div>
        <DialogFooter className="flex-wrap gap-2">
          <Button disabled={!!draft} variant="outline" onClick={async () => { try { await navigator.clipboard.writeText(`${subject}\n\n${withFooter(body, m.org, lang)}`); toast.success("Copied."); } catch { toast.error("Copy unavailable. Select and copy the text."); } }}><Copy aria-hidden="true" className="h-4 w-4" /> Copy</Button>
          <Button disabled={!!draft} variant="outline" onClick={pdf}><FileDown aria-hidden="true" className="h-4 w-4" /> Download PDF</Button>
          <Button disabled={finalBlocked} onClick={markSent}>{draft ? "Submit for QA" : "Mark as sent"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CaseRestrictionCard(props: React.ComponentProps<typeof CaseRestriction>) {
  if (!props.c.restricted && !["org_admin", "complaints_manager"].includes(props.role ?? "")) return null;
  return <Card title="Who can see this complaint"><CaseRestriction {...props} /></Card>;
}
function CaseUnavailable() {
  return <div className="mx-auto max-w-xl py-16 text-center"><h1 className="text-xl font-semibold">You can't open this complaint</h1><p className="mt-2 text-sm text-muted-foreground">It may be restricted to named people, or the link may be wrong. Ask a Team Lead if you need access.</p><Link to="/app" className="mt-4 inline-flex text-sm text-primary hover:underline">Back to the queue</Link></div>;
}
function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="rounded-lg border bg-card p-5"><h2 className="mb-4 text-sm font-semibold">{title}</h2>{children}</section>;
}
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <AccessibleField label={label}>{children}</AccessibleField>;
}
function Item({ k, v }: { k: string; v: string | null | undefined }) {
  return <div><dt className="text-xs text-muted-foreground">{k}</dt><dd>{v || "—"}</dd></div>;
}
function Row({ k, v, strike }: { k: string; v: string; strike?: boolean }) {
  return <div className="flex justify-between gap-4"><dt className="text-muted-foreground">{k}</dt><dd className={strike ? "line-through opacity-60" : "text-right"}>{v}</dd></div>;
}

/** First final response actually sent; drafts awaiting QA don't count. */
function finalSentAt(letters: readonly { kind: string; status: string; sent_at: string }[]) {
  return letters.filter(l => l.kind.startsWith('final_') && l.status === 'sent').map(l => l.sent_at).sort()[0] ?? null;
}
