import { useMemo, useState } from 'react'
import {
  CalendarDays,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react'
import { ExportMenu } from '@/components/ExportMenu'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useAttendanceStore, type AttendanceSheet } from '@/store/attendanceStore'
import { useSettingsStore } from '@/store/settingsStore'
import {
  dayOfMonthKey,
  daysBetween,
  formatDateKey,
  formatPHTDateTime,
  formatWeekday,
  monthShortKey,
  toDateKeyFromInstant,
  todayPHT,
} from '@/lib/phDate'
import type { Choir, Member, Trainee } from '@/core/types/member'
import { CHOIR_LABELS, membersOf, traineesOf } from '@/lib/choirs'
import { useExportPreview } from '@/hooks/useExportPreview'
import { exportAttendancePdf } from './attendancePdf'
import { exportAttendanceWord } from './attendanceWord'
import type { AttendanceSheetOptions } from './attendancePdf'
import { attendanceExportDocumentName } from '@/lib/exportNaming'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { PageSizeControl, Paginator } from '@/components/Paginator'
import {
  paginate,
  DEFAULT_MEMBER_PAGE_SIZE,
  MEMBER_PAGE_SIZES,
  type MemberPageSize,
} from '@/lib/memberDirectory'
import {
  attendancePersonKey,
  computeSheetProgress,
  percentOf,
  sheetRoster,
  type SheetProgress,
  type SheetState,
} from './attendanceProgress'

interface AttendanceHistoryProps {
  choir: Choir
  members: Member[]
  trainees: Trainee[]
  /** Signatory detected from the AWS Master List for sheets saved before it existed. */
  fallbackPangulongName?: string
  canEditMembers: boolean
  onOpen: (id: string) => void
  onCreate?: () => void
  /** Reopens the sheet's settings window. Absent when the caller cannot edit. */
  onEdit?: (id: string) => void
}

type LibraryFilter = 'all' | 'needs-marking' | 'exported'

interface LibraryRow {
  sheet: AttendanceSheet
  progress: SheetProgress
  rosterSize: number
}

const STATUS_META: Record<
  SheetState,
  {
    label: string
    variant: 'secondary' | 'warning' | 'success'
    dotClassName: string
  }
> = {
  'not-started': {
    label: 'Not marked',
    variant: 'secondary',
    dotClassName: 'bg-muted-foreground/50',
  },
  'in-progress': {
    label: 'Needs marking',
    variant: 'warning',
    dotClassName: 'bg-amber-500',
  },
  complete: {
    label: 'Complete',
    variant: 'success',
    dotClassName: 'bg-emerald-500',
  },
}

/** `Nov 9`, the compact label used in headers and chips. */
function dayLabel(date: string): string {
  return `${monthShortKey(date)} ${dayOfMonthKey(date)}`
}

/** `Sun, Nov 9`, matching the library's date column. */
function shortDate(date: string): string {
  return `${formatWeekday(date).slice(0, 3)}, ${dayLabel(date)}`
}

function ProgressBar({ percent, state }: { percent: number; state: SheetState }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
      <div
        className={cn(
          'h-full rounded-full transition-[width]',
          state === 'complete' && 'bg-emerald-500',
          state === 'in-progress' && 'bg-amber-500',
          state === 'not-started' && 'bg-slate-300',
        )}
        style={{ width: `${percent}%` }}
      />
    </div>
  )
}

export function AttendanceHistory({
  choir,
  members,
  trainees,
  fallbackPangulongName = '',
  canEditMembers,
  onOpen,
  onCreate,
  onEdit,
}: AttendanceHistoryProps) {
  const sheets = useAttendanceStore((s) => s.sheets)
  const voices = useSettingsStore((s) => s.voices)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<LibraryFilter>('all')
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] =
    useState<MemberPageSize>(DEFAULT_MEMBER_PAGE_SIZE)
  const { exportPreview, requestExport } = useExportPreview()

  const choirSheets = useMemo(
    () =>
      sheets
        .filter((sheet) => sheet.choir === choir)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [sheets, choir],
  )

  const roster = useMemo(
    () => membersOf(members, choir).filter((member) => member.isActive),
    [members, choir],
  )
  const activeTrainees = traineesOf(trainees, choir).filter(
    (trainee) => trainee.status === 'active',
  )

  const rows = useMemo<LibraryRow[]>(
    () =>
      choirSheets.map((sheet) => ({
        sheet,
        progress: computeSheetProgress(sheet, roster),
        rosterSize: sheetRoster(sheet, roster).length,
      })),
    [choirSheets, roster],
  )

  const needsMarking = rows.filter((row) => row.progress.state !== 'complete')
  const exportedCount = rows.filter((row) => row.sheet.lastExportedAt).length

  const recentSessions = choirSheets.filter((sheet) => {
    const age = daysBetween(toDateKeyFromInstant(new Date(sheet.createdAt)), todayPHT())
    return age >= 0 && age <= 30
  }).length

  const nextNeedsMarking = needsMarking[0]
  const nextNeedsMarkingDetail = nextNeedsMarking
    ? `${dayLabel(nextNeedsMarking.sheet.dates[0] ?? '')} · ${nextNeedsMarking.progress.marked} of ${nextNeedsMarking.progress.total} marks`
    : 'Everything on record is fully marked'

  const voiceStats = useMemo(() => {
    const stats = new Map<string, { name: string; marked: number; total: number }>()
    for (const { sheet } of rows) {
      if (!sheet.groupByVoice) continue
      for (const voiceId of sheet.voiceIds) {
        const sectionMembers = roster.filter(
          (member) => member.voicePosition === voiceId,
        )
        if (sectionMembers.length === 0) continue
        const entry = stats.get(voiceId) ?? {
          name: voices.find((voice) => voice.id === voiceId)?.name ?? voiceId,
          marked: 0,
          total: 0,
        }
        entry.total += sectionMembers.length * sheet.dates.length
        entry.marked += sectionMembers.reduce(
          (sum, member) =>
            sum +
            (sheet.present[attendancePersonKey(member.id)] ?? []).filter((date) =>
              sheet.dates.includes(date),
            ).length,
          0,
        )
        stats.set(voiceId, entry)
      }
    }
    let best: { name: string; percent: number } | null = null
    for (const entry of stats.values()) {
      if (entry.total === 0) continue
      const percent = percentOf(entry.marked, entry.total)
      if (!best || percent > best.percent) best = { name: entry.name, percent }
    }
    return best
  }, [rows, roster, voices])

  const filteredRows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return rows.filter((row) => {
      if (filter === 'needs-marking' && row.progress.state === 'complete') {
        return false
      }
      if (filter === 'exported' && !row.sheet.lastExportedAt) return false
      if (!needle) return true
      const haystack = [
        row.sheet.title,
        CHOIR_LABELS[row.sheet.choir],
        ...row.sheet.dates.map((date) => `${formatDateKey(date)} ${shortDate(date)}`),
        ...row.sheet.voiceIds.map(
          (id) => voices.find((voice) => voice.id === id)?.name ?? id,
        ),
      ]
        .join(' ')
        .toLowerCase()
      return haystack.includes(needle)
    })
  }, [rows, query, filter, voices])

  // Same paginator the Master List uses, so paging reads the same everywhere.
  // `paginate` clamps the page, so a filter that shrinks the list under the
  // user lands on the last valid page instead of a blank one.
  const paginatedRows = useMemo(
    () => paginate(filteredRows, page, pageSize),
    [filteredRows, page, pageSize],
  )

  const handleExportFromHistory = (
    sheet: AttendanceSheet,
    format: 'pdf' | 'word',
  ) => {
    const fileName = attendanceExportDocumentName(sheet.title, choir)
    requestExport({
      filename: fileName,
      confirmLabel: `Export ${format === 'pdf' ? 'PDF' : 'Word'}`,
      onConfirm: () => {
        void (async () => {
          try {
            const options: AttendanceSheetOptions = {
              ...sheet,
              members: roster,
              trainees: activeTrainees,
              voices,
              selectedVoiceIds: sheet.voiceIds,
              pangulongName:
                sheet.pangulongName.trim() || fallbackPangulongName,
              filename: fileName,
              choir,
            }
            if (format === 'pdf') {
              await exportAttendancePdf(options)
            } else {
              await exportAttendanceWord(options)
            }
            useAttendanceStore.getState().markExported(sheet.id)
            toast.success(
              `Attendance sheet exported as ${format === 'pdf' ? 'PDF' : 'Word'}.`,
            )
          } catch (error) {
            console.error(error)
            toast.error(
              error instanceof Error
                ? `Attendance sheet ${format === 'pdf' ? 'PDF' : 'Word'} export failed: ${error.message}`
                : `Could not export the attendance sheet as ${format === 'pdf' ? 'PDF' : 'Word'}.`,
            )
          }
        })()
      },
    })
  }

  const handleDelete = () => {
    if (!deleteTarget) return
    useAttendanceStore.getState().deleteSheet(deleteTarget)
    setDeleteTarget(null)
    toast.success('Attendance sheet deleted.')
  }

  const deleteTitle =
    choirSheets.find((sheet) => sheet.id === deleteTarget)?.title ?? 'this sheet'

  if (choirSheets.length === 0) {
    return (
      <section className="flex flex-col gap-4">
        <div className="card flex flex-col items-center gap-3 px-6 py-16 text-center">
          <span className="grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary">
            <CalendarDays className="size-6" />
          </span>
          <div>
            <h2 className="text-base font-semibold tracking-tight">
              No attendance sessions yet
            </h2>
            <p className="mt-1 max-w-sm text-sm text-muted-foreground">
              Create a session for the dates you meet, then mark the roster. Every
              session keeps its own progress, so you can see which one still needs
              you.
            </p>
          </div>
          {onCreate && (
            <Button onClick={onCreate}>
              <Plus className="size-4" /> New session
            </Button>
          )}
        </div>
      </section>
    )
  }

  const filters: { key: LibraryFilter; label: string; count: number }[] = [
    { key: 'all', label: 'All', count: rows.length },
    { key: 'needs-marking', label: 'Needs marking', count: needsMarking.length },
    { key: 'exported', label: 'Exported', count: exportedCount },
  ]

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">
            Attendance library
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {rows.length} session{rows.length === 1 ? '' : 's'} for{' '}
            {CHOIR_LABELS[choir]} · newest first
          </p>
        </div>
        {onCreate && (
          <Button onClick={onCreate}>
            <Plus className="size-4" /> New session
          </Button>
        )}
      </div>

      {/* Summary strip: session count, what still needs marking, and the
          most consistent voice. No overall-attendance figure. */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-xl border border-border/70 bg-card px-4 py-3.5">
        <div className="md:hidden">
          <p className="text-base font-semibold leading-tight tabular-nums">
            {rows.length} sessions
          </p>
          <p className="text-[11px] text-muted-foreground">
            {recentSessions} in the last 30 days
          </p>
        </div>

        <span className="ml-auto inline-flex items-center rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-semibold text-amber-700 md:hidden">
          {needsMarking.length} need marking
        </span>

        <div className="w-full text-[11px] text-muted-foreground md:hidden">
          {voiceStats
            ? `${voiceStats.name} most consistent · ${voiceStats.percent}% average`
            : 'No voice-split sessions yet'}
        </div>
        <div className="hidden md:block">
          <p className="text-sm font-semibold tabular-nums">
            {rows.length} sessions
          </p>
          <p className="text-xs text-muted-foreground">
            {recentSessions} in the last 30 days
          </p>
        </div>
        <div className="hidden h-9 w-px bg-border/70 md:block" />
        <div className="hidden md:block">
          <p className="text-sm font-semibold text-amber-700">
            {needsMarking.length} need{needsMarking.length === 1 ? 's' : ''}{' '}
            marking
          </p>
          <p className="text-xs text-muted-foreground">
            {nextNeedsMarkingDetail}
          </p>
        </div>
        <div className="hidden h-9 w-px bg-border/70 md:block" />
        <div className="hidden md:block">
          <p className="text-sm">
            <span className="font-semibold">
              {voiceStats?.name ?? '—'}
            </span>{' '}
            <span className="text-muted-foreground">most consistent voice</span>
          </p>
          <p className="text-xs text-muted-foreground">
            {voiceStats
              ? `${voiceStats.percent}% average across sessions`
              : 'No voice-split sessions yet'}
          </p>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-border/70 bg-card shadow-[0_2px_8px_rgba(15,23,42,0.05)]">
        <div className="flex flex-col gap-2 border-b border-border/70 p-3 sm:flex-row sm:items-center">
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setPage(1)
              }}
              placeholder="Search sessions, dates, voices…"
              aria-label="Search attendance sessions"
              className="h-9 pl-8 text-sm"
            />
          </div>
          <div className="flex w-fit rounded-lg bg-muted p-0.5">
            {filters.map((entry) => (
              <button
                key={entry.key}
                type="button"
                aria-pressed={filter === entry.key}
                onClick={() => {
                  setFilter(entry.key)
                  setPage(1)
                }}
                className={cn(
                  'rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors',
                  filter === entry.key
                    ? 'bg-card text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {entry.label}
                <span className="ml-1.5 text-[10px] tabular-nums text-muted-foreground">
                  {entry.count}
                </span>
              </button>
            ))}
          </div>
        </div>

        {filteredRows.length === 0 ? (
          <p className="px-4 py-12 text-center text-sm text-muted-foreground">
            No sessions match this search.
          </p>
        ) : (
          <ul className="divide-y divide-border/70">
            {paginatedRows.items.map((row) => (
              <SheetRow
                key={row.sheet.id}
                row={row}
                canEditMembers={canEditMembers}
                onOpen={onOpen}
                onExport={handleExportFromHistory}
                onDelete={setDeleteTarget}
                onEdit={onEdit}
              />
            ))}
          </ul>
        )}

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border/70 px-4 py-2">
          <span className="hidden text-xs text-muted-foreground xl:inline">
            Select a row to open
          </span>
          <PageSizeControl
            value={pageSize}
            sizes={MEMBER_PAGE_SIZES}
            ariaLabel="Sessions per page"
            onChange={(size) => {
              setPageSize(size)
              setPage(1)
            }}
          />
          <Paginator
            label="sessions"
            page={paginatedRows}
            onPageChange={setPage}
            className="ml-auto border-t-0 px-0 py-0"
          />
        </div>
      </div>

      {deleteTarget && (
        <AlertDialog
          open
          onOpenChange={(open) => {
            if (!open) setDeleteTarget(null)
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete attendance sheet?</AlertDialogTitle>
              <AlertDialogDescription>
                Permanently delete “{deleteTitle}”? Its attendance marks are
                removed and cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-white"
                onClick={handleDelete}
              >
                Delete
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}

      {exportPreview}
    </section>
  )
}

function SheetRow({
  row,
  canEditMembers,
  onOpen,
  onExport,
  onDelete,
  onEdit,
}: {
  row: LibraryRow
  canEditMembers: boolean
  onOpen: (id: string) => void
  onExport: (sheet: AttendanceSheet, format: 'pdf' | 'word') => void
  onDelete: (id: string) => void
  onEdit?: (id: string) => void
}) {
  const { sheet, progress, rosterSize } = row
  const status = STATUS_META[progress.state]
  const firstDate = sheet.dates[0] ?? ''
  const lastDate = sheet.dates[sheet.dates.length - 1] ?? ''
  const dateRange =
    sheet.dates.length > 1 && lastDate !== firstDate
      ? `${shortDate(firstDate)} – ${shortDate(lastDate)}`
      : shortDate(firstDate)
  const scope = sheet.groupByVoice
    ? `${sheet.voiceIds.length} voice${sheet.voiceIds.length === 1 ? '' : 's'}`
    : 'All voices'
  const exportedLabel = sheet.lastExportedAt
    ? formatPHTDateTime(new Date(sheet.lastExportedAt), {
        month: 'short',
        day: 'numeric',
      })
    : null
  const marksLabel =
    progress.state === 'complete' && exportedLabel
      ? `exported ${exportedLabel}`
      : `${progress.marked} / ${progress.total} marks`

  return (
    <li
      onClick={() => onOpen(sheet.id)}
      className="grid cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-x-3 px-4 py-3.5 transition-colors hover:bg-muted/30 md:grid-cols-[auto_minmax(0,1fr)_11rem_auto_auto] md:gap-4"
    >
      <span
        className={cn(
          'grid size-9 place-items-center rounded-lg',
          progress.state === 'complete'
            ? 'bg-primary/10 text-primary'
            : 'bg-amber-50 text-amber-600',
        )}
      >
        <CalendarDays className="size-4" />
      </span>

      <div className="min-w-0">
        <button
          type="button"
          onClick={() => onOpen(sheet.id)}
          className="block max-w-full truncate text-left text-sm font-semibold tracking-tight underline-offset-4 hover:text-primary hover:underline"
        >
          {sheet.title}
        </button>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">
          {dateRange} · {sheet.dates.length}{' '}
          {sheet.dates.length === 1 ? 'date' : 'dates'} · {rosterSize} members
          {' · '}
          {scope}
        </p>
      </div>

      <div className="hidden md:block">
        <ProgressBar percent={progress.percent} state={progress.state} />
        <div className="mt-1.5 flex items-baseline justify-between gap-2 text-xs">
          <span className="font-semibold tabular-nums text-foreground">
            {rosterSize === 0
              ? 'No active members'
              : `${progress.percent}% marked`}
          </span>
          <span className="tabular-nums text-muted-foreground">
            {marksLabel}
          </span>
        </div>
      </div>

      <div className="text-right md:hidden">
        <p className="text-base font-bold leading-tight tabular-nums">
          {progress.percent}%
        </p>
        <p
          className={cn(
            'text-[11px] font-semibold',
            progress.state === 'complete'
              ? 'text-emerald-700'
              : 'text-amber-700',
          )}
        >
          ● {status.label}
        </p>
      </div>

      <Badge
        variant={status.variant}
        className="hidden gap-1.5 md:inline-flex"
      >
        <span className={cn('size-1.5 rounded-full', status.dotClassName)} />
        {status.label}
      </Badge>

      <div
        className="justify-self-end"
        onClick={(event) => event.stopPropagation()}
      >
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="More actions">
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            {canEditMembers && onEdit && (
              <>
                <DropdownMenuItem onClick={() => onEdit(sheet.id)}>
                  <Pencil className="mr-2 size-4" />
                  Edit sheet
                </DropdownMenuItem>
                <DropdownMenuSeparator />
              </>
            )}
            <ExportMenu
              variant="items"
              options={[
                { id: 'pdf', label: 'Export PDF', format: 'pdf' },
                { id: 'word', label: 'Export Word', format: 'word' },
              ]}
              onExport={(option) =>
                onExport(sheet, option.format as 'pdf' | 'word')
              }
            />
            {canEditMembers && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => onDelete(sheet.id)}
                  className="text-destructive"
                >
                  <Trash2 className="mr-2 size-4" />
                  Delete
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </li>
  )
}
