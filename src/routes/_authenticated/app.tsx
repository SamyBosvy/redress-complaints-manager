import { useShortcutLabel } from '@/lib/device';
import { initialsOf } from '@/lib/avatar';
import { IdleSession } from '@/components/idle-session';
import { useQuery } from '@tanstack/react-query';
import { membersQuery } from '@/lib/complaints';
import { unreadMentionsQuery } from '@/lib/mentions-query';
import { Suspense } from 'react';
import { SetupProgress } from '@/components/setup-progress';
import { setupRole } from '@/lib/onboarding';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { TableSkeleton } from '@/components/table-skeleton';
import { DemoBanner } from '@/components/demo-banner';
import { getDensityPreference, setDensityPreference, type DensityPreference } from '@/lib/density';
import { WorkspaceCommand } from '@/components/workspace-command';
import { createFileRoute, Link, Outlet, redirect, useNavigate, useRouter, useRouterState } from "@tanstack/react-router";
import {useQueryClient} from '@tanstack/react-query';
import {useEffect, useRef, useState} from 'react';
import {toast} from 'sonner';
import { CalendarDays, BarChart3, CheckCheck, FilePlus, FileText, History, Inbox, LogOut, Globe, ShieldCheck, Settings, UserRound, Menu, ChevronsUpDown, ScanText, Scale, Search as SearchIcon, PanelLeftClose, PanelLeftOpen, Wrench, Bot, Target } from "lucide-react";
import { setFirmTimeZone } from "@/lib/dates";
import { membershipQuery, useMembership, ROLE_LABELS, selectOrganisation } from "@/lib/org";
import {clearAndSignOut} from '@/lib/sign-out';
import {securityDestination} from '@/lib/workspace-access';
import { appNavigation } from '@/lib/app-navigation';
import { applyTheme, getThemePreference, setThemePreference, watchSystemTheme, type ThemePreference } from '@/lib/theme';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem } from '@/components/ui/dropdown-menu';
import { Logo } from "@/components/logo";
import { InstallAppButton } from "@/components/install-app";
import { NotificationBell } from "@/components/notification-bell";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/app")({
  staticData: { sitemap: false },
  beforeLoad: async ({ context }) => {
    const m = await context.queryClient.ensureQueryData(membershipQuery);
    setFirmTimeZone(m?.org?.time_zone);
    const destination = securityDestination(m);
    if (destination) throw redirect({to: destination});
    if (!m?.org || !m.org.setup_complete) throw redirect({ to: "/setup" });
  },
  head: () => ({ meta: [{ title: "Workspace — Redress" }, { name: "description", content: "Manage your firm’s customer complaints." }, { property: "og:title", content: "Workspace — Redress" }, { property: "og:description", content: "Manage your firm’s customer complaints." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  pendingComponent: () => <TableSkeleton />,
  component: AppLayout,
});

function AppLayout() {
  const shortcut = useShortcutLabel();
  const m = useMembership();
  setFirmTimeZone(m?.org?.time_zone);
  const mentions = useQuery(unreadMentionsQuery(m?.org?.id ?? '', m?.user.id ?? ''));
  const navigate = useNavigate();
  const router = useRouter();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [theme, setTheme] = useState<ThemePreference>('system');
  const [density, setDensity] = useState<DensityPreference>('comfortable');
  // Laptop screens: the sidebar can shrink to icons (remembered on this device).
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => { try { setCollapsed(window.localStorage.getItem('redress-sidebar') === 'collapsed'); } catch { /* default open */ } }, []);
  const toggleSidebar = () => setCollapsed(c => { try { window.localStorage.setItem('redress-sidebar', c ? 'open' : 'collapsed'); } catch { /* session only */ } return !c; });
  useEffect(() => {
    setDensity(getDensityPreference());
    setTheme(getThemePreference());
    return watchSystemTheme(() => { if (getThemePreference() === 'system') applyTheme('system'); });
  }, []);
  const organisations = m?.organisations.filter(x=>x.active) ?? [];
  const changeTheme = (value: ThemePreference) => { setTheme(value); setThemePreference(value); };
  const changeDensity = (value: DensityPreference) => { setDensity(value); setDensityPreference(value); };
  async function signOut() {
    setBusy(true);
    try {await clearAndSignOut(qc); await navigate({to:'/auth',search:{},replace:true});}
    catch {toast.error('Could not sign out. Please try again.');}
    finally {setBusy(false);}
  }
  async function switchOrganisation(id:string) {
    if(busy || id === m?.org?.id)return;
    setBusy(true);
    try {
      await qc.cancelQueries();
      qc.clear();
      selectOrganisation(id);
      await router.invalidate();
      await navigate({to:'/app',replace:true});
      setMenuOpen(false);
    } catch {toast.error('Could not switch organisation. Please try again.');}
    finally {setBusy(false);}
  }

  // On short windows the nav list scrolls: keep the current page's link in view.
  const pathname = useRouterState({ select: s => s.location.pathname });
  const navScroll = useRef<HTMLDivElement>(null);
  useEffect(() => { navScroll.current?.querySelector('[data-status="active"]')?.scrollIntoView({ block: 'nearest' }); }, [pathname, m?.role]);

  const icons = { day: CalendarDays, queue: Inbox, workload: BarChart3, triage: ScanText, new: FilePlus, qa: CheckCheck, reports: BarChart3, remediation: Wrench, rootcause: Target, ai: Bot, ombudsman: Scale, audit: History, templates: FileText, forms: Globe, privacy: ShieldCheck, settings: Settings };
  // Profile name first (Account edits it; demo accounts only have it there), then sign-up metadata, then email.
  const members = useQuery({ ...membersQuery(m?.org?.id ?? ''), enabled: !!m?.org?.id });
  const profileName = members.data?.find(x => x.user_id === m?.user.id)?.name;
  const fullName = m?.user.user_metadata?.['full_name'];
  const displayName = profileName && profileName !== 'Unknown' ? profileName
    : typeof fullName === 'string' && fullName.trim() ? fullName.trim() : m?.user.email ?? 'Account';
  const initials = initialsOf(displayName);
  const groupedNav = (
    <nav aria-label="Workspace navigation" className="space-y-3 px-3 py-2">
      {appNavigation(m?.role).map(group => (
        <div key={group.label}>
          <p className="px-3 pb-1 text-xs font-semibold text-sidebar-foreground group-data-[collapsed=true]/sidebar:sr-only">{group.label}</p>
          {group.links.map(link => {
            const Icon = icons[link.icon];
            return <Link key={link.to} to={link.to} activeOptions={{ exact: link.to === '/app' }} title={collapsed ? link.label : undefined}
              onClick={() => setMenuOpen(false)}
              className="flex min-h-9 items-center gap-2 rounded-md px-3 py-1.5 text-sm group-data-[collapsed=true]/sidebar:justify-center group-data-[collapsed=true]/sidebar:px-0 hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring data-[status=active]:bg-sidebar-accent data-[status=active]:text-sidebar-accent-foreground">
              <Icon aria-hidden="true" className="h-4 w-4 shrink-0" /><span className="truncate group-data-[collapsed=true]/sidebar:sr-only">{link.label}</span>{link.to === '/app/my-day' && Boolean(mentions.data) && <span aria-label={`${mentions.data} unread mentions`} className="ml-auto rounded bg-sidebar-accent px-1.5 text-xs tabular group-data-[collapsed=true]/sidebar:hidden">{mentions.data}</span>}
            </Link>;
          })}
        </div>
      ))}
    </nav>
  );
  const userMenu = (
    <div className="shrink-0 border-t border-sidebar-border p-2 group-data-[collapsed=true]/sidebar:px-2">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" aria-label="Open user menu" className="h-auto min-h-11 w-full justify-start px-2 group-data-[collapsed=true]/sidebar:justify-center group-data-[collapsed=true]/sidebar:px-0 text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-sidebar-ring">
            <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sidebar-accent text-xs font-semibold text-sidebar-accent-foreground">{initials}</span>
            <span className="min-w-0 flex-1 text-left group-data-[collapsed=true]/sidebar:sr-only"><span className="block truncate text-sm">{displayName}</span><span className="block truncate text-xs font-normal">{m?.role ? ROLE_LABELS[m.role] : ''}</span></span>
            <ChevronsUpDown aria-hidden="true" className="h-4 w-4 shrink-0 group-data-[collapsed=true]/sidebar:hidden" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" side="top" className="w-64 max-w-[calc(100vw-2rem)]">
          <DropdownMenuLabel className="truncate">{m?.user.email}</DropdownMenuLabel>
          {organisations.length > 1 && <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Organisation</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={m?.access?.org_id ?? ''} onValueChange={id => { void switchOrganisation(id); }}>
              {organisations.map(org => <DropdownMenuRadioItem key={org.org_id} value={org.org_id} disabled={busy} className="min-h-11"><span className="min-w-0 break-words">{org.legal_name}</span></DropdownMenuRadioItem>)}
            </DropdownMenuRadioGroup>
          </>}
          <DropdownMenuSeparator />
          <DropdownMenuLabel>Theme</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={theme} onValueChange={v => { if (v === 'light' || v === 'dark' || v === 'system') changeTheme(v); }}>
            <DropdownMenuRadioItem value="light" className="min-h-11">Light</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="dark" className="min-h-11">Dark</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="system" className="min-h-11">System</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuLabel>Density</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={density} onValueChange={v => { if (v === 'comfortable' || v === 'compact') changeDensity(v); }}>
            <DropdownMenuRadioItem value="comfortable" className="min-h-11">Comfortable</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="compact" className="min-h-11">Compact</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild className="min-h-11"><Link to="/account" onClick={() => setMenuOpen(false)}><UserRound aria-hidden="true" />Account</Link></DropdownMenuItem>
          {setupRole(m?.role)&&<DropdownMenuItem className="min-h-11" onSelect={()=>{setMenuOpen(false);setSetupOpen(true);}}><CheckCheck aria-hidden="true"/>Setup progress</DropdownMenuItem>}
          <DropdownMenuItem className="min-h-11" disabled={busy} onSelect={() => { void signOut(); }}><LogOut aria-hidden="true" />Sign out</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );

  return (
    <div className="flex min-h-screen min-w-0 flex-col md:flex-row">
      <aside data-collapsed={collapsed} className="group/sidebar sticky top-0 hidden h-screen w-56 shrink-0 flex-col overflow-hidden bg-sidebar text-sidebar-foreground data-[collapsed=true]:w-16 md:flex print:hidden">
        <div className="flex shrink-0 items-start justify-between gap-1 px-4 pb-2 pt-3 group-data-[collapsed=true]/sidebar:flex-col group-data-[collapsed=true]/sidebar:items-center group-data-[collapsed=true]/sidebar:px-2">
          <div className="min-w-0">{collapsed ? <Scale aria-label="Redress" className="h-5 w-5 text-primary" /> : <><Logo className="text-sidebar-accent-foreground" /><p className="mt-0.5 truncate text-xs">{m?.org?.legal_name}</p></>}</div>
          <span className="text-sidebar-foreground [&_button]:hover:bg-sidebar-accent [&_button]:hover:text-sidebar-accent-foreground"><NotificationBell /></span>
        </div>
        <Button variant="outline" className="mx-3 shrink-0 justify-between border-sidebar-border bg-sidebar text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground group-data-[collapsed=true]/sidebar:mx-2 group-data-[collapsed=true]/sidebar:justify-center group-data-[collapsed=true]/sidebar:px-0" onClick={() => setCommandOpen(true)} aria-label="Search commands and complaints" title={collapsed ? 'Search' : undefined}>{collapsed ? <SearchIcon aria-hidden="true" className="h-4 w-4" /> : <>Search… {shortcut && <kbd className="keyboard-hint text-xs">{shortcut}</kbd>}</>}</Button>
        <div ref={navScroll} className="sidebar-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">{groupedNav}</div>
        <div className="shrink-0 px-3 pb-1 group-data-[collapsed=true]/sidebar:px-2">
          {!collapsed && <InstallAppButton variant="ghost" className="min-h-9 w-full justify-start text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground" />}
          <Button variant="ghost" className="min-h-9 w-full justify-start gap-2 text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground group-data-[collapsed=true]/sidebar:justify-center group-data-[collapsed=true]/sidebar:px-0" onClick={toggleSidebar} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!collapsed} title={collapsed ? 'Expand sidebar' : undefined}>{collapsed ? <PanelLeftOpen aria-hidden="true" className="h-4 w-4" /> : <><PanelLeftClose aria-hidden="true" className="h-4 w-4" />Collapse</>}</Button>
        </div>
        {userMenu}
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex min-w-0 items-center justify-between gap-2 border-b px-4 py-2 md:hidden print:hidden">
          <Logo />
          <div className="flex shrink-0 items-center gap-1">
            <Button variant="ghost" size="sm" className="gap-1.5 px-2 text-xs" onClick={() => setCommandOpen(true)} aria-label="Search commands and complaints"><SearchIcon aria-hidden="true" className="h-4 w-4" />Search</Button>
            <NotificationBell />
            <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
              <SheetTrigger asChild><Button variant="ghost" size="icon" aria-label="Open navigation menu"><Menu aria-hidden="true" className="h-5 w-5" /></Button></SheetTrigger>
              <SheetContent side="left" aria-describedby={undefined} className="flex w-72 max-w-[calc(100vw-1rem)] flex-col gap-0 overflow-y-auto bg-sidebar p-0 text-sidebar-foreground [&>button]:focus:ring-sidebar-ring">
                <SheetTitle className="px-5 pb-1 pt-5 text-left text-sidebar-accent-foreground">Redress</SheetTitle>
                <p className="truncate px-5 pb-2 pr-12 text-xs">{m?.org?.legal_name}</p>
                {groupedNav}
                <InstallAppButton variant="ghost" className="mx-3 mt-auto min-h-11 justify-start text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground" />
                {userMenu}
              </SheetContent>
            </Sheet>
          </div>
        </header>
        <DemoBanner user={m?.user.id} role={m?.role} orgId={m?.org?.id} />
        <main id="main-content" tabIndex={-1} className="min-w-0 flex-1 p-4 md:px-6 md:py-5 xl:px-8 xl:py-6 print:p-0"><Suspense fallback={<TableSkeleton />}><Outlet /></Suspense></main>
      </div>
      {m?.user&&<IdleSession user={m.user.id}/>}
      <WorkspaceCommand role={m?.role} orgId={m?.org?.id ?? ''} userId={m?.user.id ?? ''} theme={theme} changeTheme={changeTheme} density={density} changeDensity={changeDensity} open={commandOpen} setOpen={setCommandOpen} />
      <Dialog open={setupOpen} onOpenChange={setSetupOpen}><DialogContent aria-describedby={undefined} className="max-h-[90dvh] overflow-y-auto"><DialogTitle>Setup progress</DialogTitle>{setupOpen&&<div onClick={e=>{if((e.target as HTMLElement).closest('a'))setSetupOpen(false);}}><SetupProgress force /></div>}</DialogContent></Dialog>
    </div>
  );
}
