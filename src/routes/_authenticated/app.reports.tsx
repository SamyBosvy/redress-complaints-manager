import { money } from '@/lib/format';
import { supabase } from '@/integrations/supabase/client';
import { satisfactionSummary } from '@/lib/satisfaction';
import { complaintsPolicy } from '@/lib/complaints-policy';
import { settingsQuery } from '@/lib/settings';
import { formatDay } from '@/lib/dates';
import { upcoming } from '@/lib/reg-calendar';
import { DateInput } from '@/components/date-input';
import { acknowledgementSearch, responseMetrics } from '@/lib/response-metrics';
import { AfmKurReport } from '@/components/afm-kur-report';
import { ComplaintThemes } from '@/components/ai-insights';
import { BoardReport } from '@/components/board-report';
import { boardReader } from '@/lib/board-report';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { auditDateBoundary } from '@/lib/audit';
import { firmDate } from '@/lib/reopening';
import { Chart, ReportCharts, reportLink, ViewComplaints } from '@/components/report-charts';
import type { QueueSearch } from '@/lib/queue';
import { EmptyState } from '@/components/empty-state';
import { MiDashboard } from '@/components/mi-dashboard';
import { TableSkeleton } from '@/components/table-skeleton';
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownRight, ArrowUpRight, ChevronDown, Download, FileText, Minus } from "lucide-react";

import { membershipQuery, useMembership } from "@/lib/org";
import { membersQuery, countriesQuery, CATEGORIES, PRODUCTS, CHANNELS } from "@/lib/complaints";
import { FcaReturn } from "@/components/fca-return";
import { ConsumerDuty } from "@/components/consumer-duty";
import { SystemicIssues } from "@/components/systemic-issues";
import { DisputesReport } from "@/components/disputes-report";
import { canSeeSystemic } from "@/lib/systemic";
import { COUNTRIES } from "@/lib/countries";
import { inScope, REPORT_SCOPES, type ReportScope, regulatoryQuery, regulatoryReport, regulatoryCsvRows, summaryComparison, reportBuckets, PERIOD_PRESETS, parseReportSearch, selectedPeriod, previousPeriod, breakdown, formatCurrencyTotals, type ReportRow } from "@/lib/reports";
import { loadPdfFont } from '@/lib/pdf-font';
import { toast } from 'sonner';
import { downloadFile, toCsv } from "@/lib/csv";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { qaReviewsQuery } from '@/lib/qa';
import { qaAnalytics, qaAnalyticsTables, QA_METHODOLOGY } from '@/lib/qa-analytics';

export const Route = createFileRoute("/_authenticated/app/reports")({
  staticData: { sitemap: false },
  validateSearch: parseReportSearch,
  loader: async ({ context }) => {
    const m = await context.queryClient.ensureQueryData(membershipQuery);
    if (m?.org) await context.queryClient.ensureQueryData(membersQuery(m.org.id));
  },
  head: () => ({ meta: [{ title: "Reports — Redress" }, { name: "description", content: "Complaints dashboard, breakdowns and the regulatory reporting pack." }, { property: "og:title", content: "Reports — Redress" }, { property: "og:description", content: "Complaints dashboard, breakdowns and the regulatory reporting pack." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  pendingComponent: () => <TableSkeleton columns={6} />,
  component: Reports,
});

const countryName = (code: string) => COUNTRIES[code] ?? code;
const OUTCOMES: Record<string, string> = { upheld: "Upheld", partially_upheld: "Partially upheld", not_upheld: "Not upheld", withdrawn: "Withdrawn" };


function Reports() {
  const m = useMembership();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  if (!m?.org) return null;
  return <ReportViews membership={{...m, org:m.org}} search={search} navigate={navigate}/>;
}

function ReportViews({membership:m,search,navigate}:{membership:NonNullable<ReturnType<typeof useMembership>>&{org:NonNullable<NonNullable<ReturnType<typeof useMembership>>['org']>};search:ReturnType<typeof Route.useSearch>;navigate:ReturnType<typeof Route.useNavigate>}){
 const [view,setView]=useState('reports');const {data:members}=useSuspenseQuery(membersQuery(m.org.id));
 return <div className="min-w-0"><Tabs value={view} onValueChange={setView} className="mb-6"><TabsList><TabsTrigger value="reports">Reports</TabsTrigger>{boardReader(m.role)&&<TabsTrigger value="board">Board report</TabsTrigger>}</TabsList></Tabs>{view==='board'?<BoardReport org={m.org.id} zone={m.org.time_zone} role={m.role} user={m.user.id} nameOf={id=>members.find(m=>m.user_id===id)?.name??'Former member'}/>:<ReportsContent membership={m} search={search} navigate={navigate}/>}</div>;
}

function ReportsContent({ membership: m, search, navigate }: { membership: NonNullable<ReturnType<typeof useMembership>> & { org: NonNullable<NonNullable<ReturnType<typeof useMembership>>['org']> }; search: ReturnType<typeof Route.useSearch>; navigate: ReturnType<typeof Route.useNavigate> }) {
  const orgId = m.org.id;
  const { data: members } = useSuspenseQuery(membersQuery(orgId));
  const { data: countries = [] } = useQuery(countriesQuery(orgId));
  const servesUk = countries.some(c => c.country_code === 'GB');
  const servesNl = countries.some(c => c.country_code === 'NL');
  const nameOf = (u: string | null) => (u ? members.find((x) => x.user_id === u)?.name ?? "Former user" : "Unassigned");

  const zone=m.org.time_zone;
  const today = firmDate(new Date(),zone);
  const range = selectedPeriod(search, today);
  const { from, to } = range;
  const priorRange = previousPeriod(range);
  const [dim, setDim] = useState<"product" | "category" | "country" | "channel" | "agent">("product");
  const currentQuery = useQuery(regulatoryQuery(orgId, to, zone));
  const priorQuery = useQuery(regulatoryQuery(orgId, priorRange.to, zone));
  const qaQuery = useQuery(qaReviewsQuery(orgId));
  const isLoading = currentQuery.isLoading || qaQuery.isLoading || (!!search.compare && priorQuery.isLoading);
  const failed = currentQuery.isError || qaQuery.isError || (!!search.compare && priorQuery.isError);
  const allRows = inScope(currentQuery.data?.rows ?? [], search.scope);
  const priorRows = inScope(priorQuery.data?.rows ?? [], search.scope);
  const scopedAdr = <T extends { complaint_id: string }>(adr: T[] | undefined, rs: { id: string }[]) => { const ids = new Set(rs.map(r => r.id)); return (adr ?? []).filter(a => ids.has(a.complaint_id)); };
  const rows = allRows.filter(r => r.received_at.slice(0, 10) >= from && r.received_at.slice(0,10) <= to);
  const report = regulatoryReport(allRows, range, currentQuery.data?.holidays, scopedAdr(currentQuery.data?.adr, allRows),scopedAdr(currentQuery.data?.reopenings, allRows),zone);
  const previous = regulatoryReport(priorRows, priorRange, priorQuery.data?.holidays, scopedAdr(priorQuery.data?.adr, priorRows),scopedAdr(priorQuery.data?.reopenings, priorRows),zone);
  for(const [pack,period] of [[report,range],[previous,priorRange]] as const){pack.qaTables=qaAnalyticsTables(qaAnalytics(qaQuery.data??[],period,zone,m.role,m.user.id),id=>nameOf(id==='unassigned'?null:id)).filter(t=>['QA summary','QA per criterion','QA by agent'].includes(t.title));pack.methodology=[...(search.scope?[`Scope: ${REPORT_SCOPES[search.scope as ReportScope]}. Regulated = about a regulated payment or e-money service; unregulated complaints have no ombudsman route.`]:[]),...pack.methodology??[],...QA_METHODOLOGY];}
  
  const updateSearch = (patch: Partial<typeof search>) => { void navigate({ search: prev => ({ ...prev, ...patch }) }); };
  const dimKey = (r: ReportRow) =>
    dim === "product" ? PRODUCTS[r.product] : dim === "category" ? CATEGORIES[r.category] : dim === "country" ? countryName(r.country_code) : dim === "channel" ? CHANNELS[r.channel] : nameOf(r.assigned_to);
  const bd = useMemo(() => breakdown(rows, dimKey), [rows, dim, members]);



  const allowed = m.role === "org_admin" || m.role === "complaints_manager" || m.role === "read_only";
  if (!allowed) return <p className="text-muted-foreground">You do not have access to reports.</p>;

  const summary = summaryComparison(report, search.compare ? previous : undefined);
  const headline = summaryComparison(report, priorQuery.data ? previous : undefined);
  function exportPackCsv() {
    downloadFile(`regulatory-pack-${from}-to-${to}.csv`, toCsv(regulatoryCsvRows(report, search.compare ? previous : undefined)));
  }
  async function exportPackPdf() {
    try {
      if (!m.org) return;
      const { regulatoryPackPdf } = await import('@/lib/regulatory-pdf');
      const font = await loadPdfFont();
      regulatoryPackPdf({ name: m.org.legal_name, address: m.org.firm_address, licence: m.org.licence_type, regulator: m.org.regulator, generatedBy: members.find(x => x.user_id === m.user.id)?.name || m.user.email || 'Signed-in user', generatedAt: new Date().toISOString() }, report, font, search.compare ? previous : undefined).save(`regulatory-pack-${from}-to-${to}.pdf`);
    } catch { toast.error('Could not generate the reporting pack. Please try again.'); }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Reports</h1>
          <p className="mt-1 text-sm text-muted-foreground">Volumes, deadlines, outcomes and root causes for the selected period.</p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1"><Label htmlFor="report-period">Period</Label><Select value={search.period && Object.hasOwn(PERIOD_PRESETS, search.period) ? search.period : 'this_year'} onValueChange={period => updateSearch({ period })}><SelectTrigger id="report-period" className="w-40"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(PERIOD_PRESETS).map(([key, label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}</SelectContent></Select></div>
          {search.period === 'custom' && <><div className="space-y-1"><Label htmlFor="report-from">From</Label><DateInput id="report-from" value={search.from ?? from} onChange={e => updateSearch({ from: e.target.value })} /></div><div className="space-y-1"><Label htmlFor="report-to">To</Label><DateInput id="report-to" value={search.to ?? to} onChange={e => updateSearch({ to: e.target.value })} /></div></>}
          <div className="space-y-1"><Label htmlFor="report-scope">Complaints</Label><Select value={search.scope ?? 'all'} onValueChange={scope => updateSearch({ scope: scope === 'all' ? undefined : scope as ReportScope })}><SelectTrigger id="report-scope" className="w-44"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(REPORT_SCOPES).map(([key, label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}</SelectContent></Select></div>
          <div className="flex items-center gap-2 pb-2"><Switch id="report-compare" checked={!!search.compare} onCheckedChange={compare => updateSearch({ compare })} /><Label htmlFor="report-compare">Compare with previous period</Label></div>
        </div>
      </div>
      <p className="text-sm text-muted-foreground">{search.scope ? `${REPORT_SCOPES[search.scope as ReportScope]} · ` : ''}{formatDay(from)} to {formatDay(to)}{search.compare ? ` · Compared with ${formatDay(priorRange.from)} to ${formatDay(priorRange.to)}` : ''}</p>
      <div className="flex flex-wrap gap-3"><Button variant="outline" onClick={exportPackCsv} disabled={isLoading || failed}><Download aria-hidden="true" className="h-4 w-4" /> Export CSV</Button><Button variant="outline" onClick={exportPackPdf} disabled={isLoading || failed}><FileText aria-hidden="true" className="h-4 w-4" /> Export PDF</Button><Button variant="outline" asChild><Link to="/app/qa" search={{...search,view:'analytics'}}>QA analytics</Link></Button></div>
      {failed && <p role="alert" className="text-destructive">Could not load the reporting period. Please try again.</p>}

      {isLoading ? <TableSkeleton columns={6} /> : failed ? null : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {HEADLINE.map(label=>{const h=headline.find(x=>x.label===label);return <Headline key={label} label={label} value={h?.value??null} unit={h?.unit} delta={h?.absolute??null} good={HEADLINE_GOOD[label]} previous={priorQuery.data?h?.previous??null:undefined} search={label==='Acknowledged on time'?acknowledgementSearch('on_time',range,zone,today):reportLink(allRows,label,undefined,range)}/>;})}
          </div>
          {!rows.length && <EmptyState icon={FileText} title="No complaints in this period" description="No complaints were received between the selected dates." />}
          <MiDashboard orgId={orgId} from={from} to={to} />
          <ReportCharts rows={allRows} previousRows={priorQuery.data?.rows ?? []} range={range} previousRange={priorRange} compare={!!search.compare} ackOnTime={b=>responseMetrics(allRows,b,currentQuery.data?.holidays,zone).onTimePct}/>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <CardTitle className="text-base">Breakdown</CardTitle>
              <Select value={dim} onValueChange={(v) => setDim(v as typeof dim)}>
                <SelectTrigger aria-label="Breakdown dimension" className="w-40"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="product">By product</SelectItem>
                  <SelectItem value="category">By category</SelectItem>
                  <SelectItem value="country">By country</SelectItem>
                  <SelectItem value="channel">By channel</SelectItem>
                  <SelectItem value="agent">By handler</SelectItem>
                </SelectContent>
              </Select>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th scope="col" className="py-2 pr-4 font-medium">{{ product: "Product", category: "Category", country: "Country", channel: "Channel", agent: "Handler" }[dim]}</th>
                    <th scope="col" className="py-2 pr-4 font-medium">Total</th>
                    <th scope="col" className="py-2 pr-4 font-medium">Resolved</th>
                    <th scope="col" className="py-2 pr-4 font-medium">Within deadline</th>
                    <th scope="col" className="py-2 pr-4 font-medium">Upheld / partial</th>
                    <th scope="col" className="py-2 font-medium">Redress + goodwill</th>
                  </tr>
                </thead>
                <tbody>
                  {bd.map((r) => (
                    <tr key={r.key} className="border-b last:border-0">
                      <td className="py-2.5 pr-4">{r.key}<ViewComplaints search={reportLink(allRows,`By ${dim}`,dim === 'agent' ? (members.find(x=>x.name===r.key)?.user_id ?? 'none') : r.key,range)}/></td>
                      <td className="py-2.5 pr-4 tabular">{r.total}</td>
                      <td className="py-2.5 pr-4 tabular">{r.resolved}</td>
                      <td className="py-2.5 pr-4 tabular">{r.withinPct === null ? "—" : r.withinPct + "%"}</td>
                      <td className="py-2.5 pr-4 tabular">{r.upheldPct === null ? "—" : r.upheldPct + "%"}</td>
                      <td className="py-2.5 tabular">{formatCurrencyTotals(r.redress)}</td>
                    </tr>
                  ))}
                  {bd.length === 0 && <tr><td colSpan={6} className="py-8 text-center text-muted-foreground">No complaints in this period.</td></tr>}
                </tbody>
              </table>
            </CardContent>
          </Card>
          {canSeeSystemic(m.role) && <Group id="systemic" title="Possible systemic issues" description="Clusters of complaints with the same cause, and what the team decided (DISP 1.3.3R).">
            <SystemicIssues orgId={orgId} role={m.role} currency={m.org.base_currency} />
          </Group>}
          {m.org.copilot_enabled && rows.length >= 3 && <Group title="Complaint themes (AI)" description="Recurring problems across this period's complaints, found by AI and linked to the complaints behind each one.">
            <ComplaintThemes orgId={orgId} from={from} to={to} />
          </Group>}
          <Group title="Unauthorised payments and chargebacks" description="Refunds against the end-of-next-business-day rule, and card-scheme dispute outcomes.">
            <DisputesReport orgId={orgId} zone={zone} />
          </Group>
          <Group title="All metrics" description="Every figure in the reporting pack for this period." >
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {summary.filter(s=>!HEADLINE.includes(s.label)).map(s => <Stat search={s.label==='Acknowledged on time'?acknowledgementSearch('on_time',range,zone,today):s.label==='Acknowledgement overdue now'?acknowledgementSearch('overdue',range,zone,today):s.label==='% of cases needing a holding response'?{tab:'all',holding:'yes',holding_by:auditDateBoundary(to,zone,true),receipt_start:auditDateBoundary(from,zone),receipt_end:auditDateBoundary(to,zone,true)}:isResponse(s.label)?undefined:reportLink(allRows,s.label,undefined,range)} key={s.label} label={s.label} value={s.value === null ? 'n/a' : figure(s.value, s.unit)} comparisonText={search.compare ? `Previous: ${s.previous ?? 'n/a'} · Change: ${s.absolute ?? 'n/a'} (${s.percent === null ? 'n/a' : s.percent.toFixed(1) + '%'})` : undefined} />)}
            </div>
          </Group>
          <Group title="Acknowledgement and holding responses" description="Acknowledgement timeliness, holding responses and the method behind them.">
          <div className="flex flex-wrap gap-4"><Button variant="link" asChild><Link to="/app" search={acknowledgementSearch('on_time',range,zone,today)}>Acknowledged on time</Link></Button><Button variant="link" asChild><Link to="/app" search={acknowledgementSearch('late',range,zone,today)}>Acknowledged late</Link></Button><Button variant="link" asChild><Link to="/app" search={acknowledgementSearch('overdue',range,zone,today)}>Acknowledgement overdue</Link></Button></div>
          {(report.responseTables??[]).map(t=><section key={t.title} className="space-y-3 border-t pt-5"><h2 className="font-semibold">{t.title.replace(/agent$/, 'handler')}</h2><div className="max-w-full overflow-x-auto"><table className="w-full text-sm"><thead><tr>{t.headers.map(h=><th key={h} scope="col" className="px-2 text-left">{h}</th>)}{search.compare&&<th scope="col">Previous (same metrics)</th>}</tr></thead><tbody>{t.rows.map(r=><tr key={String(r[0])} className="border-t">{r.map((v,i)=><td key={i} className="px-2 py-3">{i===0?(t.title.endsWith('agent')?nameOf(v==='Unassigned'?null:String(v)):countryName(String(v))):v}</td>)}{search.compare&&<td>{previous.responseTables?.find(p=>p.title===t.title)?.rows.find(p=>p[0]===r[0])?.slice(1).join(' / ')??'n/a'}</td>}</tr>)}</tbody></table></div></section>)}
          <details><summary className="cursor-pointer font-semibold">Response methodology</summary>{report.methodology?.map(text=><p key={text} className="mt-3 text-sm text-muted-foreground">{text}</p>)}</details>
          </Group>
          <Group title="Support needs" description="Outcomes for customers with and without recorded support needs.">
          {['By support needs','By support adjustment'].map(title=><section key={title} className="border-t pt-5"><h2 className="mb-3 font-semibold">{title}</h2>{title==='By support adjustment'&&m.role==='read_only'?<p className="text-sm text-muted-foreground">Adjustment details are restricted.</p>:<div className="max-w-full overflow-x-auto"><table className="w-full text-sm"><thead><tr>{['Group','Count','Share','Upheld / partial','Within deadline'].map(h=><th key={h} scope="col" className="text-left">{h}</th>)}</tr></thead><tbody>{report.tables.find(t=>t.title===title)?.rows.map(r=><tr key={r.label} className="border-t"><td className="py-3">{r.label}{title==='By support needs'&&<ViewComplaints search={reportLink(allRows,title,r.label,range)}/>}</td><td>{r.count}</td><td>{r.share}%</td><td>{r.upheld==null?'n/a':`${r.upheld}%`}</td><td>{r.within==null?'n/a':`${r.within}%`}</td></tr>)}</tbody></table></div>}</section>)}
          </Group>
          <Group title="Customer satisfaction" description="What customers said on their status page after the final response (1 = very unhappy, 5 = very happy).">
            <Satisfaction orgId={m.org.id} from={from} to={to} zone={m.org.time_zone} />
          </Group>
          <Group title="Ombudsman and reopened complaints" description="ADR decisions and why complaints were reopened.">
          <section className="border-t pt-5"><h2 className="mb-3 font-semibold">By ADR outcome</h2><p className="mb-3 text-sm text-muted-foreground tabular">Escalated in this period: {summary.find(x=>x.label==='Escalated to ADR')?.value ?? 0} · still waiting for a decision: {summary.find(x=>x.label==='ADR awaiting a decision')?.value ?? 0}. The table counts decisions made in the period.</p><div className="max-w-full overflow-x-auto"><table className="w-full text-sm"><thead><tr><th scope="col" className="text-left">Decision</th><th scope="col">Count</th><th scope="col">Share</th>{search.compare && <th scope="col">Previous</th>}</tr></thead><tbody>{(report.tables.find(t=>t.title==='By ADR outcome')?.rows ?? []).map(r=><tr key={r.label} className="border-t"><td className="py-3">{r.label}<ViewComplaints search={reportLink(allRows,'By ADR outcome',r.label,range)}/></td><td className="text-center">{r.count}</td><td className="text-center">{r.share}%</td>{search.compare && <td className="text-center">{previous.tables.find(t=>t.title==='By ADR outcome')?.rows.find(p=>p.label===r.label)?.count ?? 0}</td>}</tr>)}</tbody></table></div>{!report.tables.find(t=>t.title==='By ADR outcome')?.rows.length && <p className="text-sm text-muted-foreground">No ADR decisions in this period.</p>}</section>
          <section className="border-t pt-5"><h2 className="mb-3 font-semibold">By reopen reason</h2><table className="w-full text-sm"><thead><tr><th className="text-left">Reason</th><th>Count</th>{search.compare&&<th>Previous</th>}</tr></thead><tbody>{(report.tables.find(t=>t.title==='By reopen reason')?.rows??[]).map(r=><tr key={r.label} className="border-t"><td className="py-3">{r.label}<ViewComplaints search={reportLink(allRows,'By reopen reason',r.label,range)}/></td><td className="text-center">{r.count}</td>{search.compare&&<td className="text-center">{previous.tables.find(t=>t.title==='By reopen reason')?.rows.find(p=>p.label===r.label)?.count??0}</td>}</tr>)}</tbody></table>{!report.tables.find(t=>t.title==='By reopen reason')?.rows.length && <p className="text-sm text-muted-foreground">No complaints reopened in this period.</p>}</section>
          </Group>
          {servesUk && <Group title="Consumer Duty outcomes (UK)" description="Complaints linked to the four Consumer Duty outcomes, and vulnerable customers compared with others (PRIN 2A.9), for the annual board report.">
            <ConsumerDuty orgId={orgId} firm={m.org.legal_name} zone={zone} />
          </Group>}
          {servesNl && <Group title="Netherlands AFM complaints report (KUR)" description="The AFM's yearly Klachtenuitvraag Retail as an XML file for the AFM Portaal.">
            <AfmKurReport orgId={orgId} zone={zone} licenceHint={m.org.regulator_reference} />
          </Group>}
          {servesUk && <Group title="UK complaints return (FCA COM001)" description="Half-yearly from 1 January 2027: payment services and e-money section, due 30 business days after each period.">
            <FcaReturn orgId={orgId} firm={m.org.legal_name} zone={zone} />
          </Group>}
          <Group id="calendar" title="Regulatory calendar" description="Dates coming up under the rules for the countries this firm serves.">
            <ul className="divide-y text-sm">{upcoming(countries.map(c => c.country_code), firmDate(new Date(), m.org.time_zone)).map(d => <li key={d.date + d.title} className="flex flex-wrap gap-x-4 gap-y-1 py-2"><span className="w-28 shrink-0 tabular font-medium">{formatDay(d.date)}</span><span className="min-w-0 flex-1"><span className="font-medium">{d.title}</span> <span className="text-xs text-muted-foreground tabular">· in {d.days} {d.days === 1 ? 'day' : 'days'}</span><span className="block text-muted-foreground">{d.detail}</span></span></li>)}</ul>
          </Group>
          <Group id="policy" title="Complaints handling policy (draft)" description="A draft policy written from this firm's own settings: deadlines per country, ombudsman bodies, QA and record keeping. Review and approve it before use.">
            <PolicyDraft orgId={m.org.id} firm={m.org} />
          </Group>
        </>
      )}
    </div>
  );
}

function Stat({ label, value, comparisonText, search }: { label: string; value: string | number; comparisonText?: string | undefined; search?: QueueSearch | undefined }) {
  return (
    <Card>
      <CardContent className="pt-5">
        {search?<Button variant="link" className="tabular h-auto max-w-full whitespace-normal p-0 text-2xl" asChild><Link to="/app" search={search}>{value}</Link></Button>:<p className="text-2xl font-semibold tabular">{value}</p>}
        <p className="mt-1 text-xs text-muted-foreground">{label}</p>
        {comparisonText && <p className="mt-2 break-words text-xs text-muted-foreground">{comparisonText}</p>}
      </CardContent>
    </Card>
  );
}

/** "60%", "EUR 428.50", "1 business day". */
function figure(value: number, unit?: string | undefined) {
  if (!unit) return value.toLocaleString('en-GB');
  if (unit === '%') return `${value}%`;
  return /^[A-Z]{3}$/.test(unit) ? money(unit, value) : `${value} ${value === 1 ? unit.replace(/s$/, '') : unit}`;
}

function isResponse(label:string){return ['Acknowledged on time','Acknowledgement overdue now','Median business days to acknowledge','Holding responses sent','Resolved after holding response within extended deadline'].includes(label);}

const HEADLINE = ['Complaints received', 'Upheld or partly upheld', 'Resolved within deadline', 'Acknowledged on time'];
/** Which direction is good for each headline figure; null = neither (volume and uphold rate are context, not targets). */
const HEADLINE_GOOD: Record<string, 'up' | null> = { 'Complaints received': null, 'Upheld or partly upheld': null, 'Resolved within deadline': 'up', 'Acknowledged on time': 'up' };
function Headline({ label, value, unit, delta, good, previous, search }: { label: string; value: number | null; unit?: string | undefined; delta: number | null; good: 'up' | null | undefined; previous?: number | null | undefined; search?: QueueSearch | undefined }) {
  const shown = value === null ? 'n/a' : figure(value, unit);
  const tone = delta === null || delta === 0 || !good ? 'text-muted-foreground' : delta > 0 ? 'text-success' : 'text-destructive';
  const deltaText = delta === null ? 'No previous figure' : good === null && previous === 0 ? 'None in the previous period' : `${delta > 0 ? '+' : ''}${Math.round(delta * 10) / 10}${unit === '%' ? ' pts' : ''} vs previous period`;
  const Arrow = delta === null || delta === 0 || deltaText.startsWith('None') ? Minus : delta > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <Card className="overflow-hidden">
      <CardContent className="pt-5">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
        {search ? <Link to="/app" search={search} className="mt-2 block font-display text-4xl font-semibold tabular text-foreground hover:text-primary">{shown}</Link> : <p className="mt-2 font-display text-4xl font-semibold tabular">{shown}</p>}
        {previous !== undefined && <p className={`mt-2 flex items-center gap-1 text-xs ${tone}`}><Arrow aria-hidden="true" className="size-3.5" />{deltaText}</p>}
      </CardContent>
    </Card>
  );
}
function Group({ title, description, children, id }: { title: string; description: string; children: React.ReactNode; id?: string }) {
  const ref = useRef<HTMLDetailsElement>(null);
  // A link to /app/reports#<id> (queue banner) opens and shows the section.
  useEffect(() => { if (id && ref.current && window.location.hash === `#${id}`) { ref.current.open = true; ref.current.scrollIntoView({ block: "start" }); } }, [id]);
  return (
    <details ref={ref} id={id} className="group scroll-mt-4 rounded-lg border bg-card">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 p-4 [&::-webkit-details-marker]:hidden">
        <span><span className="block font-semibold">{title}</span><span className="block text-sm text-muted-foreground">{description}</span></span>
        <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="space-y-6 border-t p-4">{children}</div>
    </details>
  );
}

function PolicyDraft({ orgId, firm }: { orgId: string; firm: Parameters<typeof complaintsPolicy>[0] }) {
  const q = useQuery(settingsQuery(orgId));
  if (!q.data) return <p className="text-sm text-muted-foreground">Loading the firm's settings…</p>;
  const text = complaintsPolicy(firm, q.data.countries, q.data.rules, q.data.assignments, new Date().toISOString().slice(0, 10));
  return <div className="space-y-3"><pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-md border bg-muted/40 p-3 text-xs">{text}</pre><Button variant="outline" onClick={() => downloadFile('complaints-handling-policy-draft.md', text, 'text/markdown;charset=utf-8')}><Download aria-hidden="true" className="h-4 w-4" />Download (Markdown)</Button></div>;
}

function Satisfaction({ orgId, from, to, zone }: { orgId: string; from: string; to: string; zone: string }) {
  const q = useQuery({ queryKey: ['portal-feedback', orgId, from, to], queryFn: async () => {
    const { data, error } = await supabase.from('portal_feedback').select('rating,comment,created_at').eq('org_id', orgId).order('created_at', { ascending: false }).limit(1000);
    if (error) throw error;
    return (data ?? []).filter(r => { const d = firmDate(r.created_at, zone); return d >= from && d <= to; });
  } });
  const s = satisfactionSummary(q.data ?? []);
  if (q.isPending) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (!s.count) return <p className="text-sm text-muted-foreground">No answers in this period. Customers are asked on their status page once their complaint has been answered.</p>;
  return <div className="space-y-3 text-sm"><p className="tabular"><span className="text-2xl font-semibold">{s.average}</span> / 5 average from {s.count} {s.count === 1 ? 'answer' : 'answers'} · {s.satisfiedPct}% gave 4 or 5</p>
    <ul className="space-y-1">{[5, 4, 3, 2, 1].map(n => <li key={n} className="flex items-center gap-2 tabular"><span className="w-4">{n}</span><span className="h-2 rounded bg-primary" style={{ width: `${Math.max(2, (s.byRating[n] ?? 0) / s.count * 240)}px` }} /><span className="text-muted-foreground">{s.byRating[n] ?? 0}</span></li>)}</ul>
    {s.comments.length > 0 && <div><p className="text-xs font-medium text-muted-foreground">Latest comments</p><ul className="list-disc space-y-1 pl-5">{s.comments.slice(0, 5).map((c, i) => <li key={i}>{c}</li>)}</ul></div>}</div>;
}
