import { plural } from '@/lib/format';
import { firmToday } from '@/lib/dates';
import { DAY_LABELS } from '@/lib/my-day';
import { CountryBadge } from '@/components/country-flag';
import { QueueViews } from '@/components/queue-views';
import { UserAvatar } from "@/components/user-avatar";
import { canDecideRequests, pendingRequestsCountQuery } from '@/lib/reopen-requests';
import { ReopenRequestList } from '@/components/reopen-request-list';
import { SetupProgress } from '@/components/setup-progress';
import { SystemicBanner } from '@/components/systemic-issues';
import { restrictedCasesQuery } from '@/lib/case-restriction';
import { EmptyState } from '@/components/empty-state';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { QueueBulkActions } from '@/components/queue-bulk-actions';
import { TableSelectCell } from '@/components/table-select-cell';
import { selectAllMatching, selectRange } from '@/lib/bulk-actions';
import { eligibleHandler } from '@/lib/settings';
import { supabase } from '@/integrations/supabase/client';
import { shortcutsBlocked } from '@/lib/shortcuts';
import { TableSkeleton } from '@/components/table-skeleton';
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Plus, Search, SlidersHorizontal, X } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DeadlineClock } from "@/components/deadline-clock";
import { AckBadge, StatusPill } from "@/components/status-pill";
import { useMembership, membershipQuery } from "@/lib/org";
import { COUNTRIES } from "@/lib/countries";
import { CATEGORIES, PRODUCTS, STATUSES, countriesQuery, membersQuery, type Status } from "@/lib/complaints";
import {
  PAGE_SIZE, queueEmptyState, ackState, parseQueueSearch, queueCountsQuery, queueQuery, fetchMatchingQueue,
  type QueueItem, type QueueSearch, type QueueSort, type QueueTab,
} from "@/lib/queue";

export const Route = createFileRoute("/_authenticated/app/")({
  staticData: { sitemap: false },
  validateSearch: parseQueueSearch,
  loaderDeps: ({ search }) => ({ search }),
  loader: async ({ context, deps }) => {
    const m = await context.queryClient.ensureQueryData(membershipQuery);
    if (!m?.org) return;
    const orgId = m.org.id;
    const params = { ...deps.search, userId: m.user.id };
    await Promise.all([
      context.queryClient.ensureQueryData(queueQuery(orgId, params)),
      context.queryClient.ensureQueryData(queueCountsQuery(orgId, m.user.id)),
      context.queryClient.ensureQueryData(membersQuery(orgId)),
      context.queryClient.ensureQueryData(countriesQuery(orgId)),
    ]);
  },
  head: () => ({ meta: [{ title: "Queue — Redress" }, { name: "description", content: "Track customer complaints and regulatory deadlines." }, { property: "og:title", content: "Queue — Redress" }, { property: "og:description", content: "Track customer complaints and regulatory deadlines." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  pendingComponent: () => <TableSkeleton columns={6} />,
  component: Queue,
});

const ALL = "__all";
const FILTER_KEYS = ["ack_metric", "ack_from", "ack_to", "ack_zone", "ack_today", "workload", "workload_date", "day_section", "day_date", "day_zone", "holding", "holding_by", "receipt_start", "receipt_end", "reopened", "reopen_from", "reopen_to", "reopen_reason", "status", "category", "product", "country", "agent", "vulnerable", "received_from", "received_to", "outcome", "root_cause", "resolved", "within_deadline", "channel", "report_ids", "report_basis", "adr_from", "adr_to", "adr_metric", "adr_decision", "adr_currency"] as const;

function Queue() {
  const membership = useMembership();
  if (!membership?.org) return null;
  return <QueueContent m={membership} orgId={membership.org.id}/>;
}
function QueueContent({m,orgId}:{m:NonNullable<ReturnType<typeof useMembership>>;orgId:string}) {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/app" });
  const tab: QueueTab = (search.tab === 'reopen_requests' && !canDecideRequests(m.role)) || (search.tab === 'mine' && m.role === 'read_only') ? (m.role === 'read_only' ? 'team' : 'mine') : search.tab ?? (m.role === "agent" ? "mine" : "team");
  const requests = useQuery({...pendingRequestsCountQuery(orgId),enabled:canDecideRequests(m.role)});
  const params = { ...search, tab, userId: m.user.id };
  const { data: page } = useSuspenseQuery(queueQuery(orgId, params));
  const { data: counts } = useSuspenseQuery(queueCountsQuery(orgId, m.user.id));
  const { data: members } = useSuspenseQuery(membersQuery(orgId));
  const { data: countries } = useSuspenseQuery(countriesQuery(orgId));

  const today = firmToday();
  const nameOf = (id: string | null) => (id ? members.find((x) => x.user_id === id)?.name ?? "—" : "Unassigned");
  const update = (patch: Partial<QueueSearch>) =>
    navigate({ search: (prev) => ({ ...prev, ...patch, day_section: Object.keys(patch).some(k=>k==='tab'||(FILTER_KEYS.includes(k as typeof FILTER_KEYS[number])&&k!=='day_section')) ? undefined : patch.day_section ?? (Object.hasOwn(patch,'day_section') ? undefined : search.day_section), report_ids: Object.keys(patch).some(k => FILTER_KEYS.includes(k as typeof FILTER_KEYS[number])) ? undefined : search.report_ids, report_basis: Object.keys(patch).some(k => FILTER_KEYS.includes(k as typeof FILTER_KEYS[number])) ? undefined : search.report_basis, page: patch.page ?? 1 }), replace: true });
  const setTab = (v: string) => update({ tab: v as QueueTab });
  const openCase = (id: string) => navigate({ to: "/app/c/$id", params: { id } });

  const [selected, setSelected] = useState<QueueItem[]>([]);
  const [selecting, setSelecting] = useState(false);
  const [busy, setBusy] = useState(false);
  // Bulk-reassign targets come from the members list every member can read (the directory RPC is Org Admin only).
  const handlers = useMemo(() => (m.role === 'org_admin' || m.role === 'complaints_manager') ? members.filter(eligibleHandler).map(h => ({user_id:h.user_id,name:h.name})) : [], [members, m.role]);
  const anchor = useRef(-1);
  const scope = JSON.stringify({orgId, userId: m.user.id, tab, q:search.q, status:search.status, category:search.category, product:search.product, country:search.country, agent:search.agent, vulnerable:search.vulnerable, drill: FILTER_KEYS.map(k=>search[k])});
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const clearSelection = () => {setSelected([]); anchor.current = -1;};
  useEffect(() => {setSelected([]); anchor.current = -1;}, [scope]);
  useEffect(() => {anchor.current = -1;}, [search.page, search.sort, search.dir]);
  const pageIds = page.rows.flatMap(r => r.id ? [r.id] : []);
  const { data: restrictedIds } = useQuery(restrictedCasesQuery(orgId));
  const selectedIds = new Set(selected.map(r => r.id));
  const wholePage = pageIds.length > 0 && pageIds.every(id => selectedIds.has(id));
  function toggleRow(index: number, checked: boolean, shift: boolean) {
    const ids = selectRange(selected.flatMap(r => r.id ? [r.id] : []), pageIds, shift ? anchor.current : index, index, checked);
    const available = new Map([...selected,...page.rows].map(r => [r.id,r]));
    setSelected(ids.flatMap(id => {const row = available.get(id); return row ? [row] : [];}));
    anchor.current = index;
  }
  async function selectMatching() {
    const originalScope = scope;
    setSelecting(true);
    try {
      const rows = await fetchMatchingQueue(orgId, {...params,tab});
      if (scopeRef.current === originalScope) setSelected(selectAllMatching(rows));
    } catch (error) {toast.error((error as {message?:string})?.message ?? 'Complaints could not be selected.');}
    finally {setSelecting(false);}
  }

  const tableRef = useRef<HTMLTableElement>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (shortcutsBlocked(event.target) || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
      if (event.key === 'Escape' && !busy && !selecting) {setSelected([]); anchor.current = -1; return;}
      const key = event.key.toLowerCase();
      if (key !== 'j' && key !== 'k') return;
      const rows = Array.from(tableRef.current?.querySelectorAll<HTMLTableRowElement>('tbody tr[data-row]') ?? []);
      if (!rows.length) return;
      const index = rows.findIndex(row => row === document.activeElement || row.contains(document.activeElement));
      const next = index < 0 ? (key === 'j' ? 0 : rows.length - 1) : Math.max(0, Math.min(rows.length - 1, index + (key === 'j' ? 1 : -1)));
      event.preventDefault();
      rows[next]?.querySelector<HTMLAnchorElement>('a[href]')?.focus();
      rows[next]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [page.rows, busy, selecting]);

  const countryOpts = countries.length
    ? Object.fromEntries(countries.map((c) => [c.country_code, COUNTRIES[c.country_code] ?? c.country_code]))
    : COUNTRIES;

  const chips: { key: keyof QueueSearch; label: string }[] = [];
  if(search.workload) chips.push({key:'workload',label:`Workload: ${search.workload.replaceAll('_',' ')} (${search.workload_date})`});
  if(search.day_section) chips.push({key:'day_section',label:`My day: ${DAY_LABELS[search.day_section]} (${search.day_date})`});
  if ((search.q ?? "").trim()) chips.push({ key: "q", label: `Search: ${(search.q ?? "").trim()}` });
  if (search.status) chips.push({ key: "status", label: `Status: ${STATUSES[search.status as Status] ?? search.status}` });
  if (search.category) chips.push({ key: "category", label: `Category: ${CATEGORIES[search.category as keyof typeof CATEGORIES] ?? search.category}` });
  if (search.product) chips.push({ key: "product", label: `Product: ${PRODUCTS[search.product as keyof typeof PRODUCTS] ?? search.product}` });
  if (search.country) chips.push({ key: "country", label: `Country: ${COUNTRIES[search.country] ?? search.country}` });
  if (search.agent) chips.push({ key: "agent", label: `Handler: ${search.agent === "none" ? "Unassigned" : nameOf(search.agent)}` });
  if (search.vulnerable) chips.push({ key: "vulnerable", label: search.vulnerable === "true" ? "Vulnerable" : "Not flagged" });
  for (const key of ['received_from','received_to','outcome','root_cause','resolved','within_deadline','channel','adr_from','adr_to','adr_metric','adr_decision','adr_currency'] as const) if(search[key]) chips.push({key,label:`${key.replaceAll('_',' ')}: ${String(search[key]).replaceAll('_',' ')}`});
  if(search.report_ids) chips.push({key:'report_ids',label:'Report snapshot'});
  const moreActive = [search.product, search.agent, search.vulnerable].filter(Boolean).length;
  const clearAll = () =>
    navigate({
      search: (prev) => ({ ...prev, workload:undefined,workload_date:undefined,day_section:undefined,day_date:undefined,day_zone:undefined,q: "", status: undefined, category: undefined, product: undefined, country: undefined, agent: undefined, vulnerable: undefined, received_from:undefined,received_to:undefined,outcome:undefined,root_cause:undefined,resolved:undefined,within_deadline:undefined,channel:undefined,report_ids:undefined,report_basis:undefined,adr_from:undefined,adr_to:undefined,adr_metric:undefined,adr_decision:undefined,adr_currency:undefined,reopened:undefined,reopen_from:undefined,reopen_to:undefined,reopen_reason:undefined,page: 1 }),
      replace: true,
    });

  const total = page.total;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const currentPage = search.page ?? 1;
  const from = total === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1;
  const to = Math.min(total, currentPage * PAGE_SIZE);
  const empty = queueEmptyState(counts.total, total, m.role);
  const canLog = m.role !== "read_only";

  return (
    <div className="mx-auto max-w-7xl">
      <SetupProgress />
      <SystemicBanner orgId={orgId} role={m.role} />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Queue</h1>
          <p className="mt-1 text-sm text-muted-foreground tabular">
            {counts.overdue > 0 ? `${counts.overdue} overdue. ` : ""}
            {plural(counts.atRisk, 'complaint')} due within 3 business days.
            {counts.ackOverdue > 0 ? ` ${plural(counts.ackOverdue, 'acknowledgement')} overdue.` : ""}
          </p>
        </div>
        {canLog && <Button asChild><Link to="/app/new"><Plus aria-hidden="true" className="h-4 w-4" /> New complaint</Link></Button>}
      </div>

      <Tabs value={tab} onValueChange={setTab} className="mt-4">
        <TabsList className="h-auto flex-wrap">
          {m.role!=="read_only"&&<TabsTrigger value="mine">My complaints</TabsTrigger>}
          <TabsTrigger value="team">Team queue</TabsTrigger>
          <TabsTrigger value="risk">At risk <span className="ml-1 tabular text-warning">{counts.atRisk}</span></TabsTrigger>
          <TabsTrigger value="overdue">Overdue <span className="ml-1 tabular text-destructive">{counts.overdue}</span></TabsTrigger>
          <TabsTrigger value="ack">Ack overdue <span className="ml-1 tabular text-destructive">{counts.ackOverdue}</span></TabsTrigger>
          <TabsTrigger value="adr">ADR</TabsTrigger>
          <TabsTrigger value="all">All</TabsTrigger>
          {canDecideRequests(m.role)&&<TabsTrigger value="reopen_requests">Reopen requests <span className="ml-1 tabular">{requests.data??'—'}</span></TabsTrigger>}
        </TabsList>
      </Tabs>

      {tab==='reopen_requests'?<ReopenRequestList org={orgId}/>:<>
      <div className="mt-4 flex flex-wrap gap-2">
        <QueueViews orgId={orgId} user={m.user.id} role={m.role} search={search} onOpen={(s) => navigate({ search: s })} />
        <div className="relative w-full sm:w-56">
          <Search aria-hidden="true" className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <QueueSearchBox value={search.q ?? ""} onSearch={(q) => update({ q })} />
        </div>
        <Filter label="Status" value={search.status ?? ALL} onChange={(v) => update({ status: v === ALL ? undefined : v })} options={STATUSES} />
        <Filter label="Category" value={search.category ?? ALL} onChange={(v) => update({ category: v === ALL ? undefined : v })} options={CATEGORIES} />
        <Filter label="Country" value={search.country ?? ALL} onChange={(v) => update({ country: v === ALL ? undefined : v })} options={countryOpts} />
        {/* Less-used filters sit behind one button so the filter row fits on one line on a laptop. */}
        <Popover>
          <PopoverTrigger asChild><Button variant="outline" className="gap-2"><SlidersHorizontal aria-hidden="true" className="h-4 w-4" />More filters{moreActive > 0 && <span className="rounded-full bg-primary px-1.5 text-xs tabular text-primary-foreground">{moreActive}</span>}</Button></PopoverTrigger>
          <PopoverContent align="start" className="w-72 space-y-3">
            <Filter label="Product" value={search.product ?? ALL} onChange={(v) => update({ product: v === ALL ? undefined : v })} options={PRODUCTS} />
            <Filter label="Handler" value={search.agent ?? ALL} onChange={(v) => update({ agent: v === ALL ? undefined : v })} options={{ none: "Unassigned", ...Object.fromEntries(members.map((x) => [x.user_id, x.name])) }} />
            <Filter label="Vulnerable" value={search.vulnerable ?? ALL} onChange={(v) => update({ vulnerable: v === ALL ? undefined : v })} options={{ true: "Vulnerable", false: "Not flagged" }} />
          </PopoverContent>
        </Popover>
      </div>

      {chips.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {chips.map((c) => (
            <span key={c.key} className="inline-flex max-w-full items-center gap-1 rounded-full bg-secondary px-2.5 py-1 text-xs font-medium text-secondary-foreground">
              <span className="truncate">{c.label}</span>
              <button type="button" aria-label={`Remove filter ${c.label}`} onClick={() => update({ [c.key]: c.key === "q" ? "" : undefined })}
                className="-my-1 shrink-0 rounded-full p-1.5 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <X aria-hidden="true" className="h-3 w-3" />
              </button>
            </span>
          ))}
          <Button variant="ghost" size="sm" onClick={clearAll}>Clear all</Button>
          {search.report_basis === 'current' && <p className="w-full text-xs text-muted-foreground">Showing current status — the report counted status at period end.</p>}
          
        </div>
      )}

      {wholePage && selected.length < total && <Button variant="link" className="mt-3 h-auto max-w-full whitespace-normal text-left" disabled={selecting || busy} onClick={selectMatching}>{selecting ? 'Selecting…' : `Select all ${total} matching the current filters`}</Button>}

      <QueueBulkActions key={scope} rows={selected} orgId={orgId} role={m.role} handlers={handlers} members={members} clear={clearSelection} onBusy={setBusy}/>

      <div className="table-scroll mt-4 max-w-full overflow-x-auto rounded-lg border bg-card">
        {/* Phones: one card per complaint instead of a table that has to scroll sideways. */}
        <ul aria-label="Complaints" className="divide-y sm:hidden">
          {page.rows.map(r => r.id && <li key={r.id}>
            <Link to="/app/c/$id" params={{ id: r.id }} className="block space-y-1.5 px-4 py-3 hover:bg-muted/40 focus-visible:bg-accent focus-visible:outline-none">
              <div className="flex items-center justify-between gap-2"><span className="font-mono text-xs text-primary">{r.reference}</span><DeadlineClock complaintId={r.id} daysLeft={r.days_left} status={r.status as Status} due={r.current_due} receivedAt={r.received_at} /></div>
              <div className="flex min-w-0 items-center gap-2"><span className="truncate font-medium">{r.complainant_name}</span><CountryBadge code={r.country_code} language={r.language} showLanguage={false} className="shrink-0" />{r.priority === "high" && <span className="shrink-0 rounded bg-destructive/8 px-1 py-px text-[10px] font-medium text-destructive">High</span>}{r.vulnerable && <span className="shrink-0 rounded bg-warning/10 px-1 py-px text-[10px] font-medium text-warning">Vuln.</span>}</div>
              <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground"><StatusPill status={r.status as Status} />{r.category ? <span>{CATEGORIES[r.category]}</span> : null}</div>
            </Link>
          </li>)}
          {empty && <li className="px-4 py-8 text-center text-sm text-muted-foreground">{empty.kind === 'empty' ? 'No complaints yet.' : 'No complaints match this view.'}</li>}
        </ul>
        <table ref={tableRef} className="hidden w-full table-fixed text-sm sm:table">
          <thead className="border-b bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th scope="col" className="w-10 px-3 py-2.5"><TableSelectCell aria-label="Select all on this page" disabled={busy || selecting || !pageIds.length} checked={wholePage ? true : pageIds.some(id => selectedIds.has(id)) ? 'indeterminate' : false} onCheckedChange={checked => {
                setSelected(current => checked === true ? selectAllMatching([...current,...page.rows]) : current.filter(r => !r.id || !pageIds.includes(r.id)));
                anchor.current = -1;
              }}/></th>
              <SortTh label="Reference" sortKey="reference" search={search} update={update} className="w-[10.5rem]" />
              <SortTh label="Customer" sortKey="customer" search={search} update={update} className="w-auto" />
              <th scope="col" className="hidden w-[13%] xl:w-[12.5rem] px-3 py-2 font-medium md:table-cell">Category</th>
              <SortTh label="Status" sortKey="status" search={search} update={update} className="w-[9.5rem]" />
              <SortTh label="Handler" sortKey="agent" search={search} update={update} className="hidden w-[11%] lg:table-cell" />
              <SortTh label="Time left" sortKey="time_left" search={search} update={update} className="w-[13rem]" />
            </tr>
          </thead>
          <tbody>
            {page.rows.map((r, index) => {
              if (!r.id) return null;
              const id = r.id;
              const ack = ackState(r.status as Status, r.ack_due, today);
              return (
                // The whole row opens the case with a mouse; keyboard users reach the reference link (J/K move between rows).
                // No role on the row: it contains a checkbox and a link, and interactive content must not be nested.
                <tr key={r.id} data-row
                  onClick={() => openCase(id)}
                  className="cursor-pointer border-b last:border-0 hover:bg-muted/40 focus-within:bg-accent">
                  <td className="px-3 py-2" onClick={e => e.stopPropagation()}><TableSelectCell aria-label={`Select complaint ${r.reference}`} checked={selectedIds.has(id)} disabled={busy || selecting} onClick={e => {e.stopPropagation(); toggleRow(index, !selectedIds.has(id), e.shiftKey);}} /></td>
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">
                    <Link to="/app/c/$id" params={{ id }} onClick={(e) => e.stopPropagation()} aria-label={`Open complaint ${r.reference}, ${r.complainant_name ?? ''}`} className="rounded-sm text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      {r.reference}
                    </Link>
                    {r.priority === "high" && <span className="ml-1.5 rounded bg-destructive/8 px-1 py-px font-sans text-[10px] font-medium text-destructive">High</span>}
                  </td>
                  <td className="overflow-hidden px-3 py-2">
                    <div className="flex min-w-0 items-center gap-2 whitespace-nowrap">
                      <span className="truncate" title={r.complainant_name ?? undefined}>{r.complainant_name}</span>
                      <CountryBadge code={r.country_code} language={r.language} showLanguage={false} className="shrink-0" />
                      {r.id && restrictedIds?.has(r.id) && <span className="shrink-0 rounded bg-destructive/8 px-1 py-px text-[10px] font-medium text-destructive" title="Restricted: visible to named people only">Restr.</span>}
                      {r.vulnerable && <span className="shrink-0 rounded bg-warning/10 px-1 py-px text-[10px] font-medium text-warning" title="Vulnerable customer">Vuln.</span>}
                      {r.regulated === false && <span className="shrink-0 rounded border border-warning/60 px-1 py-px text-[10px] font-medium text-warning" title="Unregulated: no ombudsman route">Unreg.</span>}
                    </div>
                  </td>
                  <td className="hidden truncate whitespace-nowrap px-3 py-2 md:table-cell" title={r.category ? CATEGORIES[r.category] : undefined}>{r.category ? CATEGORIES[r.category] : '—'}</td>
                  <td className="whitespace-nowrap px-3 py-2">
                    <div className="flex flex-wrap items-center gap-1">
                      <StatusPill status={r.status as Status} />
                      {ack && <AckBadge state={ack} />}
                    </div>
                  </td>
                  <td className="hidden overflow-hidden whitespace-nowrap px-3 py-2 lg:table-cell"><span className="inline-flex min-w-0 max-w-full items-center gap-2"><UserAvatar name={nameOf(r.assigned_to)} seed={r.assigned_to} /><span className={`truncate ${r.assigned_to ? '' : 'text-muted-foreground'}`} title={nameOf(r.assigned_to)}>{r.assigned_to ? nameOf(r.assigned_to).split(' ')[0] : nameOf(r.assigned_to)}</span></span></td>
                  <td className="whitespace-nowrap px-3 py-2"><DeadlineClock complaintId={r.id} daysLeft={r.days_left} status={r.status as Status} due={r.current_due} receivedAt={r.received_at} /></td>
                </tr>
              );
            })}
            {empty && (
              <tr><td colSpan={7}><EmptyState
                title={empty.kind === 'empty' ? 'No complaints yet' : 'No complaints match this view'}
                description={empty.kind === 'empty' ? 'Your firm has no recorded complaints.' : 'No complaints meet the selected view criteria.'}
                primaryAction={empty.kind === 'filtered' ? <Button onClick={() => navigate({search: {tab: 'all'}, replace: true})}>Clear filters</Button> : empty.canLog ? <Button asChild><Link to="/app/new">Log your first complaint</Link></Button> : undefined}
                secondaryAction={empty.canShare ? <Button variant="outline" asChild><Link to="/app/forms">Share your public form</Link></Button> : undefined}
              /></td></tr>
            )}
          </tbody>
        </table>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2.5 text-sm">
          <p className="text-muted-foreground tabular">{total === 0 ? "No complaints" : `Showing ${from}–${to} of ${total}`}</p>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" disabled={currentPage <= 1} onClick={() => update({ page: currentPage - 1 })}>
              <ChevronLeft aria-hidden="true" className="h-4 w-4" /> Previous
            </Button>
            <span className="tabular text-muted-foreground">Page {currentPage} of {pages}</span>
            <Button variant="outline" size="sm" disabled={currentPage >= pages} onClick={() => update({ page: currentPage + 1 })}>
              Next <ChevronRight aria-hidden="true" className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>
      </>}
    </div>
  );
}

function SortTh({ label, sortKey, search, update, className }: {
  label: string;
  sortKey: QueueSort;
  search: QueueSearch;
  update: (patch: Partial<QueueSearch>) => void;
  className?: string;
}) {
  const active = search.sort === sortKey;
  const nextDir = active && search.dir === "asc" ? "desc" : "asc";
  return (
    <th scope="col" aria-sort={active ? (search.dir === "asc" ? "ascending" : "descending") : undefined} className={`whitespace-nowrap px-3 py-2 font-medium ${className ?? ""}`}>
      <button type="button" onClick={() => update({ sort: sortKey, dir: nextDir })}
        className="inline-flex items-center gap-1 uppercase tracking-wide hover:text-foreground">
        {label}
        {active ? (search.dir === "asc" ? <ArrowUp aria-hidden="true" className="h-3 w-3" /> : <ArrowDown aria-hidden="true" className="h-3 w-3" />) : <ArrowUpDown aria-hidden="true" className="h-3 w-3 opacity-40" />}
      </button>
    </th>
  );
}

const FILTER_ALL: Record<string, string> = { Status: 'All statuses', Category: 'All categories', Country: 'All countries', Product: 'All products', Handler: 'All handlers' };
function Filter({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: Record<string, string> }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className="w-auto min-w-32"><SelectValue placeholder={label} /></SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{FILTER_ALL[label] ?? `Any ${label.toLowerCase()}`}</SelectItem>
        {Object.entries(options).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}


/** The queue search waits until typing pauses (350 ms) before it filters, so each letter doesn't reload the list.
 *  Enter searches straight away; Clear all and saved views still reset the box. */
function QueueSearchBox({ value, onSearch }: { value: string; onSearch: (q: string) => void }) {
  const [text, setText] = useState(value);
  const latest = useRef(onSearch);
  latest.current = onSearch;
  // What we last sent: when the URL catches up with it, keep what the person has typed since.
  const sent = useRef(value);
  const send = (q: string) => { sent.current = q; latest.current(q); };
  useEffect(() => { if (value !== sent.current) { sent.current = value; setText(value); } }, [value]);
  useEffect(() => {
    if (text === sent.current) return;
    const t = setTimeout(() => send(text), 350);
    return () => clearTimeout(t);
  }, [text]);
  return <Input className="pl-8" aria-label="Search the queue" placeholder="Reference, name or customer ID" value={text}
    onChange={(e) => setText(e.target.value)}
    onKeyDown={(e) => { if (e.key === 'Enter' && text !== sent.current) send(text); }} />;
}
