import { useEffect, useState } from 'react'
import {
  ChevronRight,
  LogOut,
  Menu,
  Music4,
  ShieldCheck,
  Settings2,
} from 'lucide-react'
import { Separator } from '@/components/ui/separator'
import { Button } from '@/components/ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { AppSidebar } from '@/components/AppSidebar'
import { useNavStore, type Page } from '@/store/navStore'
import { useAuthStore } from '@/store/authStore'
import { useAdminStore } from '@/store/adminStore'
import { canAccessPage } from '@/lib/rbac'
import { useSidebarStore } from '@/store/sidebarStore'
import { DashboardPage } from '@/features/dashboard/DashboardPage'
import { MasterListPage } from '@/features/master-list/MasterListPage'
import { AttendancePage } from '@/features/attendance/AttendancePage'
import { MembersHistoryPage } from '@/features/members-history/MembersHistoryPage'
import { TraineePage } from '@/features/trainees/TraineePage'
import { KoroMakerPage } from '@/features/koro-maker/KoroMakerPage'
import { OrganistaSuguanMakerPage } from '@/features/organista-suguan-maker/OrganistaSuguanMakerPage'
import { SuguanBuilderPage } from '@/features/suguan-builder/SuguanBuilderPage'
import { ExtraOccasionSuguanPage } from '@/features/extra-occasion-suguan/ExtraOccasionSuguanPage'
import { SuguanHistoryPage } from '@/features/suguan-history/SuguanHistoryPage'
import { SuguanDetailPage } from '@/features/suguan-history/SuguanDetailPage'
import { SettingsPage } from '@/features/settings/SettingsPage'
import { AdministrationPage } from '@/features/settings/AdministrationPage'
import { formatPHTDateTime } from '@/lib/phDate'
import { initialsFor } from '@/lib/credentials'

function CurrentPage() {
  const page = useNavStore((s) => s.page)
  const navigate = useNavStore((s) => s.navigate)
  const signOut = useAuthStore((s) => s.signOut)
  const accounts = useAuthStore((s) => s.accounts)
  const currentAccountId = useAuthStore((s) => s.currentAccountId)
  const account = accounts.find((item) => item.id === currentAccountId)
  const rolePermissions = useAdminStore((s) => s.rolePermissions)

  if (
    !account ||
    (account.status ?? 'active') !== 'active' ||
    !canAccessPage(page, account, rolePermissions)
  ) {
    return (
      <div className="mx-auto flex min-h-64 max-w-lg flex-col items-center justify-center gap-3 rounded-xl border bg-card p-6 text-center">
        <ShieldCheck className="size-9 text-brand-navy" />
        <h1 className="text-lg font-semibold">Access restricted</h1>
        <p className="text-sm text-muted-foreground">
          Your account does not have permission to open this section. Contact an
          administrator if you need access.
        </p>
        <div className="flex gap-2">
          {canAccessPage('dashboard', account, rolePermissions) && (
            <Button variant="outline" onClick={() => navigate('dashboard')}>
              Go to Dashboard
            </Button>
          )}
          <Button onClick={signOut}>Sign out</Button>
        </div>
      </div>
    )
  }

  switch (page) {
    case 'master-list':
      return <MasterListPage choir="aws" />
    case 'pnk-master-list':
      return <MasterListPage choir="pnk" />
    case 'attendance':
      return <AttendancePage choir="aws" />
    case 'pnk-attendance':
      return <AttendancePage choir="pnk" />
    case 'members-history':
      return <MembersHistoryPage choir="aws" />
    case 'pnk-members-history':
      return <MembersHistoryPage choir="pnk" />
    case 'trainees':
      return <TraineePage choir="aws" />
    case 'pnk-trainees':
      return <TraineePage choir="pnk" />
    case 'koro-maker':
      return <KoroMakerPage />
    case 'organista-suguan-maker':
      return <OrganistaSuguanMakerPage />
    case 'suguan-builder':
      return <SuguanBuilderPage choir="aws" />
    case 'pnk-suguan-builder':
      return <SuguanBuilderPage choir="pnk" />
    case 'extra-occasion-suguan':
      return <ExtraOccasionSuguanPage />
    case 'suguan-history':
      return <SuguanHistoryPage choir="aws" />
    case 'pnk-suguan-history':
      return <SuguanHistoryPage choir="pnk" />
    case 'suguan-detail':
      return <SuguanDetailPage />
    case 'settings':
      return <SettingsPage />
    case 'administration':
      return <AdministrationPage />
    case 'dashboard':
    default:
      return <DashboardPage />
  }
}

const PAGE_META: Record<
  Page,
  { group: string; groupTarget: Page; title: string; subtitle: string }
> = {
  dashboard: {
    group: 'Overview',
    groupTarget: 'dashboard',
    title: 'Dashboard',
    subtitle: 'Choir overview, upcoming Suguan, and quick actions.',
  },
  'attendance': {
    group: 'AWS Choir',
    groupTarget: 'master-list',
    title: 'AWS Attendance',
    subtitle:
      'Mark each worship session and print the signed attendance sheet.',
  },
  'master-list': {
    group: 'AWS Choir',
    groupTarget: 'master-list',
    title: 'AWS Master List',
    subtitle:
      'Manage Adult Worship Service members, voice assignments, and choir positions.',
  },
  'pnk-attendance': {
    group: 'PNK Choir',
    groupTarget: 'pnk-master-list',
    title: 'PNK Attendance',
    subtitle:
      'Mark each PNK session and print the signed attendance sheet.',
  },
  'pnk-master-list': {
    group: 'PNK Choir',
    groupTarget: 'pnk-master-list',
    title: 'PNK Master List',
    subtitle:
      'Manage Pagsamba ng Kabataan members, voice assignments, and choir positions.',
  },
  'members-history': {
    group: 'AWS Choir',
    groupTarget: 'master-list',
    title: 'AWS Members History',
    subtitle:
      'Track AWS membership changes: transfer-in dates, transfers, returns, and gaps.',
  },
  'pnk-members-history': {
    group: 'PNK Choir',
    groupTarget: 'pnk-master-list',
    title: 'PNK Members History',
    subtitle:
      'Track PNK membership changes: transfer-in dates, transfers, returns, and gaps.',
  },
  trainees: {
    group: 'AWS Choir',
    groupTarget: 'trainees',
    title: 'AWS Nagsasanay (Trainees)',
    subtitle: 'Track AWS choir trainees and promote them into the AWS Master List.',
  },
  'pnk-trainees': {
    group: 'PNK Choir',
    groupTarget: 'pnk-trainees',
    title: 'PNK Nagsasanay (Trainees)',
    subtitle: 'Track PNK trainees and promote them into the PNK Master List.',
  },
  'koro-maker': {
    group: 'Overview',
    groupTarget: 'dashboard',
    title: 'Koro Maker',
    subtitle: 'Arrange choir members and voice parts for special occasions.',
  },
  'organista-suguan-maker': {
    group: 'AWS Suguan',
    groupTarget: 'suguan-builder',
    title: 'Organist Suguan',
    subtitle: 'Create a printable organist sign-up sheet from a church service schedule.',
  },
  'suguan-builder': {
    group: 'AWS Suguan',
    groupTarget: 'suguan-builder',
    title: 'AWS Choir Suguan',
    subtitle: 'Build worship service schedules, assignments, and duty roles.',
  },
  'extra-occasion-suguan': {
    group: 'AWS Suguan',
    groupTarget: 'suguan-builder',
    title: 'Extra Occasion Suguan',
    subtitle: 'Create a choir sign-up sheet with the dates and labels you choose.',
  },
  'suguan-history': {
    group: 'AWS Suguan',
    groupTarget: 'suguan-builder',
    title: 'AWS Suguan History',
    subtitle: 'Review, print, and export past Suguan documents.',
  },
  'suguan-detail': {
    group: 'AWS Suguan',
    groupTarget: 'suguan-builder',
    title: 'Suguan Detail',
    subtitle: 'Review a saved Suguan schedule and its assignments.',
  },
  'pnk-suguan-builder': {
    group: 'PNK Suguan',
    groupTarget: 'pnk-suguan-builder',
    title: 'PNK Choir Suguan',
    subtitle: 'Build PNK worship service schedules, assignments, and duty roles.',
  },
  'pnk-suguan-history': {
    group: 'PNK Suguan',
    groupTarget: 'pnk-suguan-builder',
    title: 'PNK Suguan History',
    subtitle: 'Review, print, and export past PNK Suguan documents.',
  },
  settings: {
    group: 'System',
    groupTarget: 'dashboard',
    title: 'Settings',
    subtitle:
      'Configure voices, choir positions, duty roles, and service types.',
  },
  administration: {
    group: 'System',
    groupTarget: 'dashboard',
    title: 'Administration',
    subtitle:
      'Manage accounts, roles, permissions, and security activity.',
  },
}

function Breadcrumb() {
  const page = useNavStore((s) => s.page)
  const navigate = useNavStore((s) => s.navigate)
  const meta = PAGE_META[page]

  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex min-w-0 items-center gap-1 text-[0.8125rem] leading-tight">
        <li className="hidden sm:block">
          <button
            type="button"
            onClick={() => navigate(meta.groupTarget)}
            className="text-muted-foreground transition-colors hover:text-foreground"
          >
            {meta.group}
          </button>
        </li>
        <li aria-hidden className="hidden text-muted-foreground/50 sm:block">
          <ChevronRight className="size-3.5" />
        </li>
        <li className="truncate font-semibold tracking-tight text-foreground">
          {meta.title}
        </li>
      </ol>
      {/* Settings and Administration print this exact sentence as their page-header
          subtitle, so the breadcrumb copy is dropped there rather than showing it
          twice. */}
      {page !== 'settings' && page !== 'administration' && (
        <p className="hidden truncate text-[0.6875rem] text-muted-foreground md:block">
          {meta.subtitle}
        </p>
      )}
    </nav>
  )
}

/** The header prints seconds, so it has to tick once a second to look live. */
function useNow(intervalMs = 1_000) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), intervalMs)
    return () => window.clearInterval(id)
  }, [intervalMs])
  return now
}

function CurrentDateTime() {
  const now = useNow()
  return (
    <div className="hidden flex-col items-end leading-tight sm:flex">
      <span className="text-xs font-medium text-foreground/80">
        {formatPHTDateTime(now, {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        })}
      </span>
      <span className="text-[0.6875rem] tabular-nums text-muted-foreground">
        {formatPHTDateTime(now, {
          hour: 'numeric',
          minute: '2-digit',
          second: '2-digit',
        })}
        PHT
      </span>
    </div>
  )
}

export function Layout() {
  const navigate = useNavStore((s) => s.navigate)
  const page = useNavStore((s) => s.page)
  const meta = PAGE_META[page]
  const signOut = useAuthStore((s) => s.signOut)
  // Read the id so this only re-renders when the signed-in account changes,
  // not on every unrelated store write.
  const currentAccountId = useAuthStore((s) => s.currentAccountId)
  const account = useAuthStore((s) =>
    s.accounts.find((a) => a.id === currentAccountId),
  )
  const setMobileDrawerOpen = useSidebarStore((s) => s.setMobileDrawerOpen)

  return (
    // Plain flex row with no gutter. The sidebar is full-bleed and the content
    // sits flush beside it, so the app reads as one continuous surface rather
    // than a small panel floating in space. The sidebar is in normal flow, so
    // its width animation pushes the content instead of covering it. No
    // overlay on desktop.
    <div className="flex min-h-svh w-full">
      <AppSidebar />
      {/*
        The content area is a full page: no rounding, no border, no shadow, and
        no margin. `min-h-0` rather than `min-h-svh` because the wrapper is
        already `min-h-svh`; a second one here would be taller than the space it
        sits in and force a spurious scrollbar on short pages.
      */}
      <main className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        {/*
          The Master List, Members History, Trainees, Settings, and Suguan
          Detail render their own screen header and stick to the top on their
          own, so the global bar is hidden there rather than stacking two
          titles on one screen. The global bar matches the Master List header's
          light theming (`bg-background`, foreground text) so every mobile
          header is uniform.
        */}
        {page !== 'master-list' &&
          page !== 'pnk-master-list' &&
          page !== 'attendance' &&
          page !== 'pnk-attendance' &&
          page !== 'members-history' &&
          page !== 'pnk-members-history' &&
          page !== 'trainees' &&
          page !== 'pnk-trainees' &&
          page !== 'settings' &&
          page !== 'suguan-detail' && (
          <div className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-3 border-b border-border/70 bg-background px-3 md:hidden">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Open navigation"
              onClick={() => setMobileDrawerOpen(true)}
            >
              <Menu className="size-4" />
            </Button>
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <Music4 className="size-4 shrink-0 text-brand-navy" />
              <div className="min-w-0 leading-tight">
                <p className="truncate text-sm font-semibold tracking-tight text-foreground">
                  {meta.title}
                </p>
                <p className="truncate text-[0.625rem] text-muted-foreground">
                  {meta.group} · INC Choir
                </p>
              </div>
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={`Signed in as ${account?.fullName ?? 'unknown'}`}
                  className="pressable flex size-9 items-center justify-center rounded-full bg-brand-navy text-[0.6875rem] font-semibold tracking-tight text-white ring-1 ring-inset ring-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset motion-reduce:transform-none"
                >
                  {account ? initialsFor(account.fullName) : '?'}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel className="grid gap-0.5">
                  <span className="truncate text-sm font-medium">
                    {account?.fullName}
                  </span>
                  <span className="truncate text-xs font-normal text-muted-foreground">
                    @{account?.username}
                  </span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => signOut()}>
                  <LogOut className="size-4" />
                  Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}

        <header className="sticky top-0 z-20 hidden h-14 shrink-0 items-center gap-3 border-b border-border/70 bg-background/85 px-4 backdrop-blur-sm md:flex md:px-6">
          <Breadcrumb />
          <div className="ml-auto flex items-center gap-3">
            <CurrentDateTime />
            <Separator orientation="vertical" className="hidden h-4 sm:block" />
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Open settings"
                  onClick={() => navigate('settings')}
                >
                  <Settings2 className="size-4 text-muted-foreground" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Settings</TooltipContent>
            </Tooltip>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={`Signed in as ${account?.fullName ?? 'unknown'}`}
                  className="pressable flex size-8 items-center justify-center rounded-full bg-brand-navy text-[0.6875rem] font-semibold tracking-tight text-white ring-1 ring-inset ring-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset motion-reduce:transform-none"
                >
                  {account ? initialsFor(account.fullName) : '?'}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel className="grid gap-0.5">
                  <span className="truncate text-sm font-medium">
                    {account?.fullName}
                  </span>
                  <span className="truncate text-xs font-normal text-muted-foreground">
                    @{account?.username}
                  </span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => signOut()}>
                  <LogOut className="size-4" />
                  Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        <div className="flex min-w-0 flex-1 flex-col gap-5 p-4 pt-5 pb-24 md:p-6 md:pt-6 md:pb-6">
          {/* Keyed by page so every navigation mounts a fresh surface, giving
              the fade-and-rise transition something to run instead of a sudden
              swap. Respects reduced motion. */}
          <div
            key={page}
            className="flex w-full min-w-0 flex-1 flex-col animate-in fade-in slide-in-from-bottom-1 duration-200 ease-out motion-reduce:animate-none"
          >
            <CurrentPage />
          </div>
        </div>
      </main>
    </div>
  )
}
