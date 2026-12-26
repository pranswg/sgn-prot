import { useId, useMemo, useState, type DragEvent, type HTMLAttributes, type ReactNode } from 'react'
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BadgeCheck,
  CalendarClock,
  Check,
  ChevronDown,
  Eraser,
  GripVertical,
  MoreVertical,
  Pencil,
  Plus,
  Save,
  Search,
  Trash2,
  UserRoundCheck,
  Users,
  UsersRound,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { VoiceBadge } from '@/components/StatusBadges'
import { DisclosureSection } from '@/components/DisclosureSection'
import { getVoiceName } from '@/core/constants/voicePositions'
import { useSuguanStore } from '@/store/suguanStore'
import { useSettingsStore } from '@/store/settingsStore'
import { useAssignmentPresetStore } from '@/store/assignmentPresetStore'
import { buildMemberReferences, memberInitials } from '@/lib/memberDirectory'
import { CHOIR_LABELS, choirOf, choirsPresent, pnkVoiceOptions } from '@/lib/choirs'
import { membersBookedAtSameInstant } from './doubleBooking'
import {
  isPnkSuguan,
  MAX_WRITE_IN_ROWS,
  normalizeWriteInRows,
} from '@/lib/suguanUtils'
import { cn } from '@/lib/utils'
import type { Choir, Member } from '@/core/types/member'
import type { SuguanAssignment, SuguanScheduleSection } from '@/core/types/suguan'
import { MemberSelector } from './MemberSelector'
import { DutyRolesPanel } from './DutyRolesPanel'
import type { OrganistaAssignmentsConfig } from './OrganistaAssignments'
import { groupGendersFor, type SuguanDraft } from './builderState'
import { usePermissions } from '@/hooks/usePermissions'

interface AssignmentWorkspaceProps {
  draft: SuguanDraft
  patch: (p: Partial<SuguanDraft>) => void
  /**
   * The roster the Available Members list draws from.
   *
   * A single-choir screen (the Choir Suguan builder) passes AWS only. The Extra
   * Occasion makers pool BOTH choirs, so one occasion sheet can print AWS and
   * PNK singers together; the workspace then shows a choir filter over the
   * list, defaulting to AWS, and hides it again whenever the pool holds one
   * choir.
   */
  members: Member[]
  /**
   * PNK only: the AWS Master List member pool for the Pangulong Mang-aawit and
   * OIC pickers. The roster stays the sealed PNK `members` list.
   */
  officerMembers?: Member[]
  /**
   * The choir this builder serves. The PNK Choir Suguan prints Girls and Boys
   * side by side, so its pool keeps both genders and offers only the PNK
   * voices. Absent means AWS.
   */
  choir?: Choir
  /** Id of the Suguan being edited, excluded from double-booking checks. */
  editingId?: string | null
  /**
   * Extra member ids to flag as conflicting, on top of the same-timestamp
   * double-booking check. Used by the Multiple Extra Occasion planner.
   */
  conflictIds?: Set<string>
  /** Called with the ids newly added to the roster, in one assignment edit. */
  onMembersAdded?: (memberIds: string[]) => void
  /**
   * When present, the Organista picker renders inside the Special Duties panel.
   * Only the Extra Occasion makers pass it, since only their sheet carries
   * organista rows.
   */
  organista?: OrganistaAssignmentsConfig
  /**
   * `builder` (the default) is the Choir Suguan wizard's step: the schedule
   * tabs switch between sections, Special Duties is the third of three
   * columns, and presets get their own card above them.
   *
   * `occasion` is the Extra Occasion makers, which render one sheet section on
   * a full-width page. There is nothing to switch between and no room to
   * crowd, so the picker drops to two panels under a single header row and
   * Special Duties folds away underneath.
   */
  layout?: 'builder' | 'occasion'
}

type DragPayload =
  | { kind: 'available'; memberId: string }
  | { kind: 'assigned'; memberId: string; voicePosition: string }

const DRAG_TYPE = 'application/x-suguan-assignment'

/** Stable empty set, so the occasion layout does not rebuild `bookedIds`. */
const EMPTY_IDS: Set<string> = new Set()

/** Alphabetical by last name, then first name. */
function compareMembers(a: Member, b: Member): number {
  return (
    a.lastName.localeCompare(b.lastName, undefined, { sensitivity: 'base' }) ||
    a.firstName.localeCompare(b.firstName, undefined, { sensitivity: 'base' })
  )
}

/** Alphabetical using the live member record, falling back to the stored name. */
function assignmentSortKey(
  a: SuguanAssignment,
  memberNames: Map<string, string>,
): string {
  const live = memberNames.get(a.memberId)
  if (live) return live
  return a.memberName.split(' ').reverse().join(' ')
}

/** Order-insensitive roster identity, for "does this differ from the preset?". */
function assignmentSetKey(assignments: readonly SuguanAssignment[]): string {
  return assignments
    .map((a) => `${a.memberId}|${a.voicePosition}`)
    .sort()
    .join('\n')
}

const OCCASION_ROW = 'group flex min-h-[52px] items-center gap-2.5 border-b border-border/60 px-3 py-2 last:border-b-0 transition-colors hover:bg-muted/50 xl:min-h-[49px] xl:px-3.5'
const OCCASION_CONFLICT_ROW = 'bg-amber-50 hover:bg-amber-100/60 dark:bg-amber-950/30 dark:hover:bg-amber-950/50'

function PanelShell({
  icon,
  title,
  count,
  meta,
  headerExtra,
  toolbar,
  body,
  bodyClassName,
  scrollClassName,
  dropProps,
  occasion = false,
}: {
  icon: ReactNode
  title: string
  count?: number
  meta?: string
  headerExtra?: ReactNode
  toolbar?: ReactNode
  body: ReactNode
  bodyClassName?: string
  scrollClassName: string
  dropProps?: HTMLAttributes<HTMLDivElement>
  occasion?: boolean
}) {
  return (
    <section className={cn(
      'flex h-full min-w-0 flex-col overflow-hidden border bg-card',
      occasion ? 'rounded-xl border-border' : 'rounded-2xl border-border/70 xl:rounded-lg',
    )}>
      <header className={cn(
        'flex items-center gap-2.5 border-b border-border/70',
        occasion ? 'px-3.5 py-2.5' : 'px-4 py-3',
      )}>
        {!occasion && <span className="text-brand-navy/60">{icon}</span>}
        <h3 className={cn('font-semibold text-foreground', occasion ? 'text-[0.8125rem]' : 'text-sm')}>{title}</h3>
        {count !== undefined && (
          <span className={cn(
            'rounded-full bg-muted px-1.5 py-0.5 text-[0.6875rem] font-semibold tabular-nums text-muted-foreground',
            occasion && !headerExtra && 'ml-auto',
          )}>
            {count}
          </span>
        )}
        {meta && (
          <span className={cn('truncate text-[11px] text-muted-foreground', occasion && 'sr-only')}>
            {meta}
          </span>
        )}
        {headerExtra && (
          <span className="ml-auto flex shrink-0 items-center gap-1">
            {headerExtra}
          </span>
        )}
      </header>
      {toolbar && <div className="border-b border-border/70 p-3">{toolbar}</div>}
      {/* The drop target is the whole scroll viewport, not just the rows. The
          pointer can be anywhere over the container when content is short. */}
      <div className={cn('min-h-0 flex-1', scrollClassName)} {...dropProps}>
        <ScrollArea className="size-full">
          <div className={cn('flex flex-col', !occasion && 'gap-1.5 p-3', bodyClassName)}>
            {body}
          </div>
        </ScrollArea>
      </div>
    </section>
  )
}

function EmptyState({ children, occasion = false }: { children: ReactNode; occasion?: boolean }) {
  return (
    <div className={cn(
      'flex flex-col items-center gap-1 px-4 py-8 text-center',
      !occasion && 'rounded-lg border border-dashed border-border',
    )}>
      <p className={cn('font-medium text-muted-foreground', occasion ? 'text-xs' : 'text-sm')}>{children}</p>
    </div>
  )
}

/**
 * The blank-row opt-in: unchecked by default, so a roster prints no empty rows
 * until the officer asks for them. Checking restores the last count (2 the first
 * time) and enables the number field.
 */
function BlankRowsControl({
  draft,
  patch,
}: {
  draft: SuguanDraft
  patch: (p: Partial<SuguanDraft>) => void
}) {
  const id = useId()
  const rows = draft.writeInRows
  const enabled = rows > 0
  return (
    <div className="flex items-start justify-between gap-3 rounded-xl border border-border/60 bg-muted/30 p-3">
      <div className="flex min-w-0 items-start gap-2.5">
        <Checkbox
          id={id}
          checked={enabled}
          onCheckedChange={(checked) =>
            patch({ writeInRows: checked === true ? (rows > 0 ? rows : 2) : 0 })
          }
          className="mt-0.5"
        />
        <div className="min-w-0">
          <label
            htmlFor={id}
            className="block cursor-pointer text-sm font-medium text-foreground"
          >
            Blank rows for additional members
          </label>
          <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
            Printed under every schedule for names added on paper.
          </p>
        </div>
      </div>
      <div className="flex w-[5.5rem] shrink-0 flex-col items-end gap-1">
        <Input
          type="number"
          inputMode="numeric"
          min={1}
          max={MAX_WRITE_IN_ROWS}
          value={enabled ? rows : ''}
          onChange={(e) =>
            patch({ writeInRows: normalizeWriteInRows(e.target.value) })
          }
          disabled={!enabled}
          aria-label="Blank rows per schedule"
          className="h-8 w-16 text-center tabular-nums"
        />
        <span className="text-[10px] text-muted-foreground">per schedule</span>
      </div>
    </div>
  )
}

export function AssignmentWorkspace({
  draft,
  patch,
  members,
  officerMembers,
  choir = 'aws',
  editingId,
  conflictIds,
  onMembersAdded,
  organista,
  layout = 'builder',
}: AssignmentWorkspaceProps) {
  const isOccasion = layout === 'occasion'
  const isPnk = choir === 'pnk'
  const { can } = usePermissions()
  const canAssignMembers = can('assign-members')
  const allVoices = useSettingsStore((s) => s.allVoices)
  const voices = allVoices()
  const presets = useAssignmentPresetStore((s) => s.presets)
  const savePreset = useAssignmentPresetStore((s) => s.savePreset)
  const updatePreset = useAssignmentPresetStore((s) => s.updatePreset)
  const deletePreset = useAssignmentPresetStore((s) => s.deletePreset)
  const allSuguan = useSuguanStore((s) => s.suguan)

  const sections: SuguanScheduleSection[] = draft.schedules

  const [activeId, setActiveId] = useState<string>('')
  const section = sections.find((s) => s.id === activeId) ?? sections[0] ?? null

  const [query, setQuery] = useState('')
  const [voiceFilter, setVoiceFilter] = useState('all')
  /**
   * Which choir the Available Members list offers. Only the Extra Occasion
   * makers hand over both pools, so this filter is hidden everywhere else and
   * an AWS-only roster behaves exactly as before.
   */
  const [choirFilter, setChoirFilter] = useState<Choir>('aws')
  const [presetId, setPresetId] = useState('')
  const [saveOpen, setSaveOpen] = useState(false)
  const [saveMode, setSaveMode] = useState<'new' | 'update'>('new')
  const [presetName, setPresetName] = useState('')
  const [presetNameError, setPresetNameError] = useState('')
  const [replaceTarget, setReplaceTarget] = useState<SuguanAssignment | null>(null)
  const [drag, setDrag] = useState<DragPayload | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [openVoices, setOpenVoices] = useState<Record<string, boolean>>({})
  // Default alphabetical, per the previous request. Manual mode hands ordering
  // back to the officer via drag and the move up/down controls.
  const [orderMode, setOrderMode] = useState<'alpha' | 'manual'>('alpha')
  /** Mobile only: the special duties panel starts collapsed under its dropdown. */
  const [dutiesOpen, setDutiesOpen] = useState(false)

  // The collapsed toggle's badge: selected duty roles plus any Organista
  // assignments, so the Extra Occasion makers show the picker's content too.
  const specialDutiesCount =
    draft.dutyRoles.length +
    (organista
      ? Object.values(organista.assignments).reduce(
          (total, rows) => total + rows.length,
          0,
        )
      : 0)

  const setAssignments = (next: SuguanAssignment[]) => {
    if (onMembersAdded) {
      const before = new Set((section?.assignments ?? []).map((a) => a.memberId))
      const added = [
        ...new Set(
          next.map((a) => a.memberId).filter((id) => !before.has(id)),
        ),
      ]
      if (added.length > 0) onMembersAdded(added)
    }
    const schedules = draft.schedules.map((s) =>
      s.id === section?.id ? { ...s, assignments: next } : s,
    )
    patch({
      schedules,
      assignments: schedules.flatMap((s) => s.assignments),
    })
  }

  // PNK prints every singer on one Girls/Boys sheet, so the pool keeps both
  // genders and the voice chips narrow to the PNK voices.
  const groupGenders = useMemo<('female' | 'male')[]>(
    () => (isPnk ? ['female', 'male'] : groupGendersFor(draft.group)),
    [isPnk, draft.group],
  )
  const choirVoices = useMemo(() => {
    const byGender = voices.filter((v) => groupGenders.includes(v.gender))
    return isPnk ? pnkVoiceOptions(byGender) : byGender
  }, [voices, groupGenders, isPnk])
  /**
   * The choirs actually in the pool. Two or more means the officer can switch
   * choirs; one means there is nothing to switch to, so no control is drawn.
   */
  const poolChoirs = useMemo(() => choirsPresent(members), [members])
  const mixesChoirs = poolChoirs.length > 1
  /**
   * The voice chips for the chosen choir. PNK sings three voices, so offering
   * the AWS tenors and basses beside them would only ever list nobody.
   */
  const voiceChoices = useMemo(
    () =>
      mixesChoirs && choirFilter === 'pnk'
        ? pnkVoiceOptions(choirVoices)
        : choirVoices,
    [choirVoices, choirFilter, mixesChoirs],
  )
  const assignments = useMemo<SuguanAssignment[]>(
    () => section?.assignments ?? [],
    [section],
  )
  const assignedIds = useMemo(
    () => new Set(assignments.map((a) => a.memberId)),
    [assignments],
  )

  const memberRefs = useMemo(() => buildMemberReferences(members), [members])
  const memberById = useMemo(
    () => new Map(members.map((m) => [m.id, m])),
    [members],
  )

  // The two choirs are sealed: a PNK booking never marks an AWS member and the
  // other way around.
  const choirRecords = useMemo(
    () =>
      isPnk
        ? allSuguan.filter((item) => isPnkSuguan(item))
        : allSuguan.filter((item) => !isPnkSuguan(item)),
    [allSuguan, isPnk],
  )

  const doubleBooked = useMemo(
    () =>
      // An occasion's conflicts come from the Extra Occasion conflict engine
      // and arrive as `conflictIds`, so the occasion layout never runs the
      // worship-service scan.
      isOccasion
        ? EMPTY_IDS
        : membersBookedAtSameInstant(choirRecords, {
            date: draft.date,
            time: draft.time,
            editingId,
          }),
    [choirRecords, draft.date, draft.time, editingId, isOccasion],
  )

  // Same-timestamp clashes plus any externally-supplied conflicts (the Extra
  // Occasion makers pass the members booked on another live occasion).
  const bookedIds = useMemo(() => {
    if (!conflictIds || conflictIds.size === 0) return doubleBooked
    const merged = new Set(doubleBooked)
    for (const id of conflictIds) merged.add(id)
    return merged
  }, [doubleBooked, conflictIds])

  const conflictLabel = isOccasion
    ? 'Also assigned to another Extra Occasion Suguan'
    : 'Already assigned to another Suguan on this date'

  const available = useMemo(() => {
    const q = query.trim().toLowerCase()
    return members
      .filter((m) => m.isActive)
      // A single-choir pool is left alone; a pooled Extra Occasion roster is
      // narrowed to the choir the filter names.
      .filter((m) => !mixesChoirs || choirOf(m) === choirFilter)
      .filter((m) => groupGenders.includes(m.gender))
      .filter((m) => !assignedIds.has(m.id))
      .filter((m) => voiceFilter === 'all' || m.voicePosition === voiceFilter)
      .filter((m) =>
        q
          ? `${m.firstName} ${m.lastName} ${getVoiceName(m.voicePosition, voices)}`
              .toLowerCase()
              .includes(q)
          : true,
      )
      .sort(compareMembers)
  }, [
    members,
    groupGenders,
    assignedIds,
    voiceFilter,
    query,
    voices,
    mixesChoirs,
    choirFilter,
  ])

  const assignedByVoice = useMemo(() => {
    const memberNames = new Map(
      members.map((m) => [m.id, `${m.lastName} ${m.firstName}`]),
    )
    const byName = (a: SuguanAssignment, b: SuguanAssignment) =>
      assignmentSortKey(a, memberNames).localeCompare(
        assignmentSortKey(b, memberNames),
        undefined,
        { sensitivity: 'base' },
      )
    const order = orderMode === 'alpha' ? byName : () => 0
    const groups = choirVoices.map((v) => ({
      voice: v,
      items: assignments.filter((a) => a.voicePosition === v.id).sort(order),
    }))
    const orphans = assignments
      .filter((a) => !choirVoices.some((v) => v.id === a.voicePosition))
      .sort(order)
    return { groups, orphans }
  }, [assignments, choirVoices, members, orderMode])

  const addMember = (member: Member) => {
    setAssignments([
      ...assignments,
      {
        memberId: member.id,
        memberName: `${member.firstName} ${member.lastName}`,
        voicePosition: member.voicePosition,
        assignedAt: new Date().toISOString(),
      },
    ])
  }

  const removeMember = (target: SuguanAssignment) => {
    setAssignments(
      assignments.filter(
        (a) => !(a.memberId === target.memberId && a.voicePosition === target.voicePosition),
      ),
    )
  }

  const moveMember = (target: SuguanAssignment, dir: -1 | 1) => {
    const idx = assignments.findIndex(
      (a) => a.memberId === target.memberId && a.voicePosition === target.voicePosition,
    )
    if (idx < 0) return
    let swap = -1
    for (let j = idx + dir; j >= 0 && j < assignments.length; j += dir) {
      if (assignments[j].voicePosition === target.voicePosition) {
        swap = j
        break
      }
    }
    if (swap < 0) return
    const list = [...assignments]
    ;[list[idx], list[swap]] = [list[swap], list[idx]]
    setAssignments(list)
  }

  const indexOfAssignment = (a: SuguanAssignment) =>
    assignments.findIndex(
      (x) => x.memberId === a.memberId && x.voicePosition === a.voicePosition,
    )

  const lastIndexInVoice = (voicePosition: string) => {
    for (let j = assignments.length - 1; j >= 0; j--) {
      if (assignments[j].voicePosition === voicePosition) return j
    }
    return -1
  }

  const handleDrop = (e: DragEvent, target?: SuguanAssignment) => {
    e.preventDefault()
    e.stopPropagation()
    const payload = drag ?? readDragPayload(e)
    setDrag(null)
    if (!payload) return
    const list = [...assignments]

    if (payload.kind === 'available') {
      const member = members.find((m) => m.id === payload.memberId)
      if (!member) return
      // In manual mode a drop on a row inserts right after that row, but only
      // when the row belongs to the same voice group. Otherwise append.
      let at = list.length
      if (isManual && target && target.voicePosition === member.voicePosition) {
        at = indexOfAssignment(target) + 1
      }
      list.splice(Math.max(0, Math.min(at, list.length)), 0, {
        memberId: member.id,
        memberName: `${member.firstName} ${member.lastName}`,
        voicePosition: member.voicePosition,
        assignedAt: new Date().toISOString(),
      })
      setAssignments(list)
      return
    }

    const from = list.findIndex(
      (a) =>
        a.memberId === payload.memberId && a.voicePosition === payload.voicePosition,
    )
    if (from < 0) return
    const [item] = list.splice(from, 1)
    // Reordering is only meaningful inside a single voice group.
    if (isManual && target && target.voicePosition === item.voicePosition) {
      const at = indexOfAssignment(target)
      list.splice(from < at ? at + 1 : at, 0, item)
    } else {
      list.splice(from, 0, item)
    }
    setAssignments(list)
  }

  const selectSection = (id: string) => {
    setActiveId(id)
    // A preset is only meaningful for the schedule it was loaded into, so
    // switching schedules must clear the choice, letting the same preset be
    // picked again for the next schedule.
    setPresetId('')
  }

  const loadedPreset = presets.find((p) => p.id === presetId)
  const presetChanged = Boolean(
    loadedPreset &&
      assignmentSetKey(loadedPreset.assignments) !== assignmentSetKey(assignments),
  )

  const openSaveDialog = (mode: 'new' | 'update') => {
    setSaveMode(mode)
    setPresetName(mode === 'update' ? (loadedPreset?.name ?? '') : '')
    setPresetNameError('')
    setSaveOpen(true)
  }

  const loadPreset = (id: string) => {
    const preset = presets.find((p) => p.id === id)
    if (!preset || !section) return
    const now = new Date().toISOString()
    setAssignments(
      preset.assignments.map((a) => ({
        memberId: a.memberId,
        memberName: a.memberName,
        voicePosition: a.voicePosition,
        assignedAt: now,
      })),
    )
    setPresetId(id)
    toast.success(`Preset "${preset.name}" loaded into ${section.scheduleLabel}.`)
  }

  const handleSavePreset = () => {
    const name = presetName.trim()
    if (!name) {
      setPresetNameError('Give the preset a name first.')
      return
    }
    if (assignments.length === 0) {
      toast.error('Add at least one member before saving a preset.')
      return
    }
    const updating = saveMode === 'update' && loadedPreset
    const clash = presets.find(
      (p) =>
        p.name.trim().toLowerCase() === name.toLowerCase() &&
        !(updating && p.id === loadedPreset?.id),
    )
    if (clash) {
      setPresetNameError(
        updating
          ? `"${clash.name}" is already used by another preset. Pick a different name.`
          : `"${clash.name}" already exists. Load it and choose Update to change it.`,
      )
      return
    }
    if (saveMode === 'update' && loadedPreset) {
      updatePreset(loadedPreset.id, name, assignments, draft.dutyRoles)
      toast.success(`Assignment preset "${name}" updated.`)
    } else {
      const created = savePreset(name, assignments, draft.dutyRoles)
      setPresetId(created.id)
      toast.success(`Assignment preset "${name}" saved.`)
    }
    setSaveOpen(false)
    setPresetName('')
    setPresetNameError('')
  }

  /** Empties the active section's roster, whichever layout asked for it. */
  const clearRoster = (message: string) => {
    setAssignments([])
    setPresetId('')
    toast.info(message)
  }

  const replaceCandidates = useMemo(() => {
    if (!replaceTarget) return []
    return members
      .filter((m) => m.isActive)
      .filter((m) => groupGenders.includes(m.gender))
      .filter((m) => m.gender === (voices.find((v) => v.id === replaceTarget.voicePosition)?.gender ?? m.gender))
      .filter(
        (m) =>
          m.id === replaceTarget.memberId ||
          !assignments.some((a) => a.memberId === m.id),
      )
  }, [replaceTarget, members, groupGenders, voices, assignments])

  const isManual = orderMode === 'manual'

  const isVoiceOpen = (key: string) => openVoices[key] ?? false
  const toggleVoice = (key: string) =>
    setOpenVoices((prev) => ({ ...prev, [key]: !(prev[key] ?? true) }))

  /** The Add members window always opens with a fresh choir and voice filter. */
  const openAddMembers = () => {
    setChoirFilter('aws')
    setVoiceFilter('all')
    setQuery('')
    setAddOpen(true)
  }

  const renderPresetCard = (className?: string) => (
    <div
      className={cn(
        'flex flex-col gap-3 rounded-2xl border border-border/70 bg-card p-3.5 shadow-[0_1px_2px_rgba(16,42,67,0.04)] xl:rounded-lg',
        className,
      )}
    >
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-col gap-1.5">
          <span className="flex items-center justify-between gap-2">
            <span className="text-[0.6875rem] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
              Load preset
            </span>
            {loadedPreset && presetChanged && (
              <span className="inline-flex items-center gap-1 text-[0.6875rem] font-medium text-amber-700 dark:text-amber-400">
                <span aria-hidden className="size-1.5 rounded-full bg-amber-500" />
                Changed
              </span>
            )}
          </span>
          <div className="flex items-center gap-2">
            <Select
              value={presetId}
              onValueChange={loadPreset}
              disabled={presets.length === 0}
            >
              <SelectTrigger size="sm" className="h-9 flex-1 bg-background">
                <SelectValue
                  placeholder={
                    presets.length === 0
                      ? 'No presets saved yet'
                      : 'Choose a preset group'
                  }
                />
              </SelectTrigger>
              <SelectContent>
                {presets.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name} ({p.assignments.length} members)
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {presetId && (
              <Button
                variant="ghost"
                size="icon-sm"
                className="shrink-0"
                title="Delete preset"
                onClick={() => {
                  deletePreset(presetId)
                  setPresetId('')
                }}
              >
                <X className="size-4" />
              </Button>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-2 border-t border-border/60 pt-2.5">
        {loadedPreset ? (
          <>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="min-w-0 flex-1"
                title={`Overwrite "${loadedPreset.name}" with this schedule's roster`}
                onClick={() => openSaveDialog('update')}
                disabled={assignments.length === 0}
              >
                <Save className="size-4 shrink-0" />
                <span className="truncate">Update preset</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="min-w-0 flex-1"
                onClick={() => openSaveDialog('new')}
                disabled={assignments.length === 0}
              >
                <Plus className="size-4 shrink-0" />
                <span className="truncate">Save as new preset</span>
              </Button>
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="w-full text-muted-foreground hover:text-destructive"
              onClick={() => {
                setAssignments([])
                setPresetId('')
                toast.info('Roster cleared for this schedule.')
              }}
              disabled={assignments.length === 0}
            >
              <Eraser className="size-4" />
              Clear
            </Button>
          </>
        ) : (
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="flex-1 sm:flex-none"
              onClick={() => openSaveDialog('new')}
            >
              <Save className="size-4" />
              Save as preset
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="flex-1 text-muted-foreground hover:text-destructive sm:flex-none"
              onClick={() => {
                setAssignments([])
                setPresetId('')
                toast.info('Roster cleared for this schedule.')
              }}
              disabled={assignments.length === 0}
            >
              <Eraser className="size-4" />
              Clear
            </Button>
          </div>
        )}
      </div>
    </div>
  )

  const visibleVoiceGroups = assignedByVoice.groups.filter(
    (g) => g.items.length > 0,
  )

  /**
   * The occasion layout's preset control: one button where the builder's card
   * has a labelled select, a save button and a delete button. It offers the
   * same three actions — load, save, and delete the loaded one — so no
   * capability is lost by hiding the card.
   */
  const presetMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="h-8 rounded-lg bg-card text-xs dark:bg-card">
          Presets
          <ChevronDown className="size-3.5 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        {loadedPreset && (
          <DropdownMenuItem
            disabled={assignments.length === 0}
            onSelect={() => openSaveDialog('update')}
          >
            <Save className="size-4" />
            <span className="truncate">Update “{loadedPreset.name}”</span>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          disabled={assignments.length === 0}
          onSelect={() => openSaveDialog('new')}
        >
          <Save className="size-4" />
          {loadedPreset ? 'Save as new preset' : 'Save roster as preset'}
        </DropdownMenuItem>
        {presets.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Load a preset</DropdownMenuLabel>
            {presets.map((preset) => (
              <DropdownMenuItem
                key={preset.id}
                onSelect={() => loadPreset(preset.id)}
              >
                <Check
                  className={cn(
                    'size-4',
                    presetId === preset.id
                      ? 'text-brand-navy'
                      : 'opacity-0',
                  )}
                  aria-hidden="true"
                />
                <span className="truncate">{preset.name}</span>
                <span className="ml-auto shrink-0 text-xs tabular-nums text-muted-foreground">
                  {preset.assignments.length}
                </span>
              </DropdownMenuItem>
            ))}
            {presetId && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  onSelect={() => {
                    deletePreset(presetId)
                    setPresetId('')
                    toast.info('Preset deleted.')
                  }}
                >
                  <Trash2 className="size-4" />
                  Delete preset
                </DropdownMenuItem>
              </>
            )}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )

  /** Presets + Clear, shared by the occasion layout's two breakpoints. */
  const presetActions = (iconOnlyClear: boolean) => (
    <span className="flex shrink-0 items-center gap-1">
      {presetMenu}
      <Button
        variant="ghost"
        size={iconOnlyClear ? 'icon-sm' : 'sm'}
        className="h-8 text-xs text-muted-foreground hover:text-destructive"
        disabled={assignments.length === 0}
        title="Remove every member from this occasion"
        aria-label="Clear the roster"
        onClick={() => clearRoster('Roster cleared for this occasion.')}
      >
        <Eraser className="size-4" />
        {!iconOnlyClear && 'Clear'}
      </Button>
    </span>
  )

  /**
   * The folded Special Duties header. Destinado is required before the sheet
   * can be saved or exported, so the occasion layout says whether it is still
   * missing — otherwise folding the panel would hide the one field that blocks
   * a save.
   */
  const dutiesSubtitle = draft.destinadoName.trim() ? (
    `Destinado: ${draft.destinadoName.trim()}`
  ) : isOccasion ? (
    <span className="font-medium text-amber-600 dark:text-amber-400">
      Destinado required
    </span>
  ) : (
    'Officers and special roles'
  )

  /**
   * Special Duties as one card: the row and the panel it reveals share a
   * border, so opening it extends the row rather than stacking a second box
   * beneath it. The panel starts collapsed so the roster stays on screen, and
   * Destinado is required before the sheet can be saved or exported, so the
   * occasion layout's row says whether it is still missing — otherwise folding
   * the panel would hide the one field that blocks a save.
   */
  const specialDutiesSection = (wide: boolean) => (
    <DisclosureSection
      open={dutiesOpen}
      onToggle={() => setDutiesOpen((open) => !open)}
      icon={BadgeCheck}
      title="Special duties"
      summary={dutiesSubtitle}
      trailing={
        (isOccasion || specialDutiesCount > 0) && (
          <span
            className={cn(
              'shrink-0 rounded-full px-1.5 py-0.5 text-[0.625rem] font-semibold tabular-nums',
              isOccasion ? 'bg-muted text-muted-foreground' : 'bg-brand-navy-soft text-brand-navy',
            )}
            aria-label={isOccasion ? `${specialDutiesCount} assigned duties` : undefined}
          >
            {specialDutiesCount}
          </span>
        )
      }
      className={isOccasion ? 'occasion-disclosure' : 'rounded-2xl xl:rounded-lg'}
    >
      <DutyRolesPanel
        flat
        hideHeader
        wide={wide}
        scrollClassName="h-auto"
        dutyRoles={draft.dutyRoles}
        onDutyRolesChange={(dutyRoles) => patch({ dutyRoles })}
        destinadoName={draft.destinadoName}
        onDestinadoChange={(destinadoName) => patch({ destinadoName })}
        members={members}
        officerMembers={officerMembers}
        scheduleId={section?.id}
        scheduleLabel={section?.scheduleLabel}
        organista={
          organista ? { ...organista, conflictIds: bookedIds } : undefined
        }
      />
    </DisclosureSection>
  )

  const renderMobileGroup = (
    key: string,
    label: string,
    items: SuguanAssignment[],
  ) => {
    const open = isVoiceOpen(key)
    return (
      <div
        key={key}
        className={isOccasion ? 'overflow-hidden' : 'overflow-hidden rounded-xl border border-border/60 bg-background'}
      >
        <button
          type="button"
          aria-expanded={open}
          onClick={() => toggleVoice(key)}
          className={cn(
            'flex w-full items-center gap-2 px-3 text-left',
            isOccasion ? 'border-y border-border/60 bg-muted/50 py-2 dark:bg-background/40' : 'py-2.5',
          )}
        >
          <ChevronDown
            className={cn(
              'size-4 shrink-0 text-muted-foreground transition-transform duration-200',
              isOccasion ? !open && '-rotate-90' : open && 'rotate-180',
            )}
          />
          <span className={cn('truncate font-semibold', isOccasion ? 'text-xs text-muted-foreground' : 'text-sm text-foreground')}>
            {label}
          </span>
          <span className={cn(
            'rounded-full px-1.5 py-0.5 text-[0.625rem] font-semibold tabular-nums',
            isOccasion ? 'ml-auto bg-card text-muted-foreground' : 'bg-brand-navy-soft text-brand-navy',
          )}>
            {items.length}
          </span>
        </button>
        {open && (
          <div className={cn('flex max-h-[45vh] flex-col overflow-y-auto', !isOccasion && 'gap-2 px-2.5 pb-2.5')}>
            {items.map((a) => {
              const member = memberById.get(a.memberId)
              const idx = indexOfAssignment(a)
              return (
                <div
                  key={`${a.memberId}-${a.voicePosition}`}
                  className={cn(
                    isOccasion ? OCCASION_ROW : 'flex items-center gap-2.5 rounded-xl border border-border/60 bg-card px-3 py-2.5',
                    isOccasion && bookedIds.has(a.memberId) && OCCASION_CONFLICT_ROW,
                  )}
                >
                  <MemberAvatar
                    member={member}
                    name={a.memberName}
                    occasion={isOccasion}
                    className={isOccasion ? 'size-8' : 'size-9'}
                  />
                  <div className="min-w-0 flex-1">
                    <p className={cn('truncate font-semibold text-foreground', isOccasion ? 'text-xs' : 'text-sm')}>
                      {a.memberName}
                    </p>
                    <p className={cn(
                      'truncate text-muted-foreground',
                      isOccasion ? 'mt-0.5 text-[0.6875rem]' : 'font-mono text-[0.625rem] tracking-tight',
                    )}>
                      {memberRefs.get(a.memberId) ?? '—'}
                      {isOccasion && ` · ${getVoiceName(a.voicePosition, voices)}`}
                    </p>
                  </div>
                  {bookedIds.has(a.memberId) && (
                    <AlertTriangle
                      className="size-3.5 shrink-0 text-amber-500"
                      aria-label={conflictLabel}
                    />
                  )}
                  {!isOccasion && <VoiceBadge name={getVoiceName(a.voicePosition, voices)} />}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="size-8 shrink-0 text-muted-foreground"
                        aria-label={`Actions for ${a.memberName}`}
                      >
                        <MoreVertical className="size-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        disabled={!isManual || idx === 0}
                        onSelect={() => moveMember(a, -1)}
                      >
                        <ArrowUp className="size-4" />
                        Move up
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        disabled={
                          !isManual || idx === lastIndexInVoice(a.voicePosition)
                        }
                        onSelect={() => moveMember(a, 1)}
                      >
                        <ArrowDown className="size-4" />
                        Move down
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => setReplaceTarget(a)}>
                        <Pencil className="size-4" />
                        Edit
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        className="text-destructive focus:text-destructive"
                        onSelect={() => removeMember(a)}
                      >
                        <Trash2 className="size-4" />
                        Remove
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              )
            })}
          </div>
        )}
      </div>
    )
  }

  const renderDesktopGroup = (
    key: string,
    label: string,
    items: SuguanAssignment[],
  ) => {
    const open = isVoiceOpen(key)
    return (
      <div
        key={key}
        className={isOccasion ? 'overflow-hidden' : 'overflow-hidden rounded-lg border border-border/60 bg-background'}
      >
        <button
          type="button"
          aria-expanded={open}
          onClick={() => toggleVoice(key)}
          className={cn(
            'flex w-full items-center gap-2 py-2 text-left',
            isOccasion ? 'border-y border-border/60 bg-muted/50 px-3.5 dark:bg-background/40' : 'px-3',
          )}
        >
          <ChevronDown
            className={cn(
              'size-4 shrink-0 text-muted-foreground transition-transform duration-200',
              isOccasion ? !open && '-rotate-90' : open && 'rotate-180',
            )}
          />
          <span className={cn(
            'font-semibold',
            isOccasion ? 'text-[0.6875rem] text-muted-foreground' : 'text-[0.625rem] uppercase tracking-[0.12em] text-foreground',
          )}>
            {label}
          </span>
          <span className={cn(
            'rounded-full px-1.5 py-0.5 text-[0.625rem] font-semibold tabular-nums',
            isOccasion ? 'ml-auto bg-card text-muted-foreground' : 'bg-brand-navy-soft text-brand-navy',
          )}>
            {items.length}
          </span>
        </button>
        {open && (
          <div className={cn('flex flex-col', !isOccasion && 'gap-1.5 border-t border-border/60 p-1.5')}>
            {items.map((a) => (
              <AssignmentRow
                key={`${a.memberId}-${a.voicePosition}`}
                occasion={isOccasion}
                assignment={a}
                member={memberById.get(a.memberId)}
                reference={memberRefs.get(a.memberId)}
                voices={voices}
                conflicting={bookedIds.has(a.memberId)}
                conflictLabel={conflictLabel}
                reorderable={isManual}
                first={indexOfAssignment(a) === 0}
                last={indexOfAssignment(a) === lastIndexInVoice(a.voicePosition)}
                onDragStart={() =>
                  setDrag({
                    kind: 'assigned',
                    memberId: a.memberId,
                    voicePosition: a.voicePosition,
                  })
                }
                onDragEnd={() => setDrag(null)}
                onDrop={(e) => handleDrop(e, a)}
                onMove={moveMember}
                onRemove={removeMember}
                onReplace={setReplaceTarget}
              />
            ))}
          </div>
        )}
      </div>
    )
  }

  if (!canAssignMembers) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-card p-6 text-center">
        <p className="font-medium">Assignment editing is restricted</p>
        <p className="mt-1 text-sm text-muted-foreground">
          This role can work with Suguan details but does not have permission to
          assign members or manage duty roles.
        </p>
      </div>
    )
  }

  return (
    <>
      {/* Mobile app layout */}
      <div className="flex flex-col gap-3 xl:hidden">
        {/* Header / schedule context */}
        <div
          className={cn(
            isOccasion
              ? 'occasion-roster-head'
              : 'rounded-2xl border border-border/70 bg-card p-4 shadow-[0_1px_2px_rgba(16,42,67,0.04)]',
          )}
        >
          {isOccasion ? (
            <>
              {/* No count pill here: the Assigned Members card just below
                  already carries it, and the title would truncate with it. */}
              <h2 className="min-w-0 truncate">Choir assignments</h2>
              {presetActions(true)}
            </>
          ) : (
            <>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-base font-semibold tracking-tight text-foreground">
                    Assignments
                  </h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Assign members and duty roles
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-brand-navy-soft px-2.5 py-1 text-xs font-semibold tabular-nums text-brand-navy">
                  {assignments.length} assigned
                </span>
              </div>

              {sections.length === 0 ? (
                <p className="mt-3 rounded-xl border border-dashed border-border px-3 py-2.5 text-center text-xs text-muted-foreground">
                  No schedules yet — add one in the Schedules step.
                </p>
              ) : sections.length === 1 ? (
                <div className="mt-3 flex items-center gap-2 rounded-xl bg-brand-navy px-3.5 py-3 text-sm font-semibold uppercase tracking-wide text-white">
                  <CalendarClock className="size-4 shrink-0 text-white/70" />
                  <span className="truncate">{sections[0].scheduleLabel}</span>
                </div>
              ) : (
                <Select value={section?.id ?? ''} onValueChange={selectSection}>
                  <SelectTrigger className="mt-3 h-12 w-full gap-2 border-0 bg-brand-navy px-3.5 text-sm font-semibold uppercase tracking-wide text-white shadow-none hover:bg-brand-navy/90 focus-visible:ring-2 focus-visible:ring-brand-navy/40 [&_svg]:text-white/70">
                    <SelectValue placeholder="Choose schedule" />
                  </SelectTrigger>
                  <SelectContent>
                    {sections.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.scheduleLabel} ({s.assignments.length})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}

              {renderPresetCard(
                'mt-3 border-0 bg-transparent p-0 shadow-none xl:rounded-none',
              )}
            </>
          )}
        </div>

        {/* Blank write-in rows live with the roster they extend, in the spot
            the voice-count chips used to occupy. */}
        {!isOccasion && <BlankRowsControl draft={draft} patch={patch} />}

        {/* Assigned members — main area */}
        <div className="rounded-2xl border border-border/70 bg-card shadow-[0_1px_2px_rgba(16,42,67,0.04)]">
          <div className="flex items-center justify-between gap-2 border-b border-border/70 px-4 py-3">
            <div className="flex min-w-0 items-center gap-2">
              <h3 className="truncate text-sm font-semibold text-foreground">
                Assigned Members
              </h3>
              <span className="rounded-full bg-muted px-1.5 py-0.5 text-[0.6875rem] font-semibold tabular-nums text-muted-foreground">
                {assignments.length}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-0.5 rounded-lg bg-muted p-0.5">
              <button
                type="button"
                onClick={() => setOrderMode('alpha')}
                className={cn(
                  'rounded-md px-2 py-0.5 text-[0.6875rem] font-medium transition-colors',
                  !isManual
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                A–Z
              </button>
              <button
                type="button"
                onClick={() => setOrderMode('manual')}
                className={cn(
                  'rounded-md px-2 py-0.5 text-[0.6875rem] font-medium transition-colors',
                  isManual
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                Manual
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-2.5 p-3">
            {assignments.length === 0 && (
              <EmptyState>
                No members assigned yet. Tap Add Members to start.
              </EmptyState>
            )}

            {visibleVoiceGroups.map((g) =>
              renderMobileGroup(g.voice.id, g.voice.name, g.items),
            )}
            {assignedByVoice.orphans.length > 0 &&
              renderMobileGroup(
                'orphans',
                'Other',
                assignedByVoice.orphans,
              )}

            <Button
              variant={isOccasion ? 'outline' : 'default'}
              className={cn(
                'mt-1 h-11 w-full rounded-lg',
                isOccasion
                  ? 'border-primary/40 text-primary hover:bg-accent'
                  : 'shadow-[0_4px_14px_rgba(37,99,235,0.3)]',
              )}
              onClick={openAddMembers}
            >
              <Plus className="size-4.5" />
              Add Members
            </Button>
          </div>
        </div>

        {/* Special duties — collapsed behind a dropdown so the roster stays on screen */}
        {specialDutiesSection(false)}
      </div>

      {/* Desktop layout — the builder's three-column step, or the Extra
          Occasion makers' two-panel page. The schedule header card, the tabs,
          and the preset card belong to the builder, which has several
          sections to move between; an occasion has exactly one. */}
      <div className="hidden flex-col gap-4 xl:flex">
        {isOccasion ? (
          <div className="occasion-roster-head">
            <div className="flex min-w-0 items-baseline gap-2">
              <h2>Choir assignments</h2>
              <span className="occasion-roster-count">
                {assignments.length} assigned
              </span>
            </div>
            {presetActions(false)}
          </div>
        ) : (
        <section className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-border/70 bg-card">
          <header className="flex items-center gap-2.5 border-b border-border/70 px-4 py-3">
            <span className="text-brand-navy/60">
              <UserRoundCheck className="size-4" />
            </span>
            <h3 className="text-sm font-semibold text-foreground">
              Assign Members
            </h3>
            <span className="rounded-full bg-brand-navy-soft px-1.5 py-0.5 text-[0.6875rem] font-semibold tabular-nums text-brand-navy">
              {assignments.length} assigned
            </span>
            <span className="ml-auto truncate text-[11px] text-muted-foreground">
              {section
                ? [section.scheduleDay, section.scheduleTime]
                    .filter(Boolean)
                    .join(' · ')
                : ''}
            </span>
          </header>

          {!isOccasion &&
            (sections.length === 0 ? (
              <p className="px-4 py-3 text-xs text-muted-foreground">
                No schedules yet — add one in the Schedules panel.
              </p>
            ) : (
              <Tabs
                value={section?.id ?? ''}
                onValueChange={selectSection}
                className="min-w-0 px-3 py-2.5"
              >
                <TabsList className="h-auto w-full justify-start gap-1.5 overflow-x-auto rounded-lg bg-muted p-1">
                  {sections.map((s) => (
                    <TabsTrigger
                      key={s.id}
                      value={s.id}
                      className="gap-2 whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground data-[state=active]:bg-brand-navy data-[state=active]:text-white"
                    >
                      {s.scheduleLabel}
                      <span className="rounded-full bg-current/15 px-1.5 py-0.5 text-[0.625rem] font-semibold tabular-nums">
                        {s.assignments.length}
                      </span>
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
            ))}

          {renderPresetCard(
            'rounded-none border-x-0 border-b-0 border-t border-border/60 bg-transparent shadow-none',
          )}
        </section>
        )}

      {/* Available | Assigned | Special duties */}
      <div
        className={cn(
          'grid min-w-0 items-stretch gap-4',
          isOccasion ? 'grid-cols-2' : 'grid-cols-3',
        )}
      >
      <div className={cn('min-h-0', isOccasion ? 'h-[480px]' : 'h-[560px]')}>
      <PanelShell
        icon={<Users className="size-4" />}
        title="Available Members"
        count={available.length}
        scrollClassName="h-full"
        toolbar={
          <div className="flex flex-col gap-2">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search members…"
                className={cn(
                  'bg-background pl-9',
                  isOccasion ? 'h-8 text-xs' : 'h-9',
                )}
              />
            </div>
            {/* Choir filter — only drawn when the pool really holds both
                choirs, which today means an Extra Occasion that combines AWS
                and PNK. AWS stays the default, so an existing occasion never
                grows PNK names by itself. */}
            {mixesChoirs && (
              <div
                role="group"
                aria-label="Filter the available members by choir"
                className="flex flex-wrap items-center gap-1.5"
              >
                <span className="text-[0.625rem] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                  Choir
                </span>
                {poolChoirs.map((choir) => (
                  <button
                    key={choir}
                    type="button"
                    aria-pressed={choirFilter === choir}
                    onClick={() => {
                      setChoirFilter(choir)
                      setVoiceFilter('all')
                    }}
                    className={cn(
                      'border px-2.5 py-1 font-semibold transition-colors',
                      isOccasion
                        ? 'rounded-md text-[11px]'
                        : 'rounded-full text-[0.6875rem] font-medium',
                      choirFilter === choir
                        ? isOccasion
                          ? 'border-primary/30 bg-accent text-accent-foreground'
                          : 'border-transparent bg-brand-navy text-white'
                        : 'border-border/60 bg-background text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {CHOIR_LABELS[choir]}
                  </button>
                ))}
              </div>
            )}
            <div className="flex flex-wrap gap-1.5">
              {[{ id: 'all', name: 'All' }, ...voiceChoices].map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setVoiceFilter(v.id)}
                  className={cn(
                    'border px-2.5 py-1 font-semibold transition-colors',
                    isOccasion
                      ? 'rounded-md text-[11px]'
                      : 'rounded-full text-[0.6875rem] font-medium',
                    voiceFilter === v.id
                      ? isOccasion
                        ? 'border-primary/30 bg-accent text-accent-foreground'
                        : 'border-transparent bg-brand-navy text-white'
                      : 'border-border/60 bg-background text-muted-foreground hover:text-foreground',
                  )}
                >
                  {v.name}
                </button>
              ))}
            </div>
          </div>
        }
        body={
          sections.length === 0 ? (
            <EmptyState>Add a schedule first to assign members.</EmptyState>
          ) : available.length === 0 ? (
            <EmptyState>No members available for this schedule.</EmptyState>
          ) : (
            available.map((m) => (
                <div
                  key={m.id}
                  draggable
                  onDragStart={(e) => {
                    const payload: DragPayload = { kind: 'available', memberId: m.id }
                    e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(payload))
                    e.dataTransfer.effectAllowed = 'copy'
                    setDrag(payload)
                  }}
                  onDragEnd={() => setDrag(null)}
                  onDoubleClick={() => addMember(m)}
                  className={cn(
                    'group flex cursor-grab items-center gap-2.5 transition-colors active:cursor-grabbing',
                    isOccasion
                      ? 'min-h-[49px] border-b border-border/50 px-3 py-2 last:border-b-0 hover:bg-muted/50'
                      : 'rounded-2xl border border-border/60 bg-card px-3 py-2.5 shadow-[0_1px_2px_rgba(16,42,67,0.04)] hover:border-brand-teal/40 hover:bg-brand-teal-soft/40 xl:gap-2.5 xl:rounded-lg xl:bg-background xl:px-2.5 xl:py-2 xl:shadow-none',
                  )}
                >
                  <GripVertical
                    className={cn(
                      'size-3.5 shrink-0 text-muted-foreground/40',
                      !isOccasion && 'hidden xl:block',
                    )}
                  />
                  <MemberAvatar
                    member={m}
                    occasion={isOccasion}
                    className={isOccasion ? 'size-7' : 'size-9 xl:size-7'}
                  />
                  <span className="min-w-0 flex-1">
                    <span
                      className={cn(
                        'block truncate font-semibold',
                        isOccasion ? 'text-[12px]' : 'text-sm',
                      )}
                    >
                      {isOccasion
                        ? `${m.lastName}, ${m.firstName}`
                        : `${m.firstName} ${m.lastName}`}
                    </span>
                    <span
                      className={cn(
                        'block truncate',
                        isOccasion
                          ? 'mt-0.5 text-[10.5px] text-muted-foreground'
                          : 'font-mono text-[0.625rem] tracking-tight text-muted-foreground',
                      )}
                    >
                      {memberRefs.get(m.id) ?? '—'}
                      {isOccasion &&
                        ` · ${getVoiceName(m.voicePosition, voices)}`}
                    </span>
                    {!isOccasion && (
                      <span className="mt-1.5 flex items-center gap-1.5 xl:hidden">
                        {bookedIds.has(m.id) && (
                          <AlertTriangle
                            className="size-3.5 text-amber-500"
                            aria-label={conflictLabel}
                          />
                        )}
                        <VoiceBadge
                          name={getVoiceName(m.voicePosition, voices)}
                        />
                      </span>
                    )}
                  </span>
                  {isOccasion ? (
                    bookedIds.has(m.id) && (
                      <AlertTriangle
                        className="size-3.5 shrink-0 text-amber-500"
                        aria-label={conflictLabel}
                      />
                    )
                  ) : (
                    <span className="hidden shrink-0 items-center gap-1.5 xl:flex">
                      {bookedIds.has(m.id) && (
                        <AlertTriangle
                          className="size-3.5 text-amber-500"
                          aria-label={conflictLabel}
                        />
                      )}
                      <VoiceBadge
                        name={getVoiceName(m.voicePosition, voices)}
                      />
                    </span>
                  )}
                  <Button
                    variant={isOccasion ? 'outline' : 'ghost'}
                    size="icon-sm"
                    className={
                      isOccasion
                        ? 'size-7 shrink-0 rounded-md border-border bg-card text-muted-foreground hover:text-foreground'
                        : 'size-8 shrink-0 rounded-full border border-border/60 text-brand-navy/70 hover:border-brand-teal hover:bg-brand-teal-soft hover:text-brand-teal xl:size-7 xl:border-0'
                    }
                    onClick={() => addMember(m)}
                    title="Add to roster"
                  >
                    <Plus className="size-4" />
                  </Button>
                </div>
            ))
          )
        }
      />
      </div>

      <div className={cn('min-h-0', isOccasion ? 'h-[480px]' : 'h-[560px]')}>
      <PanelShell
        icon={<UsersRound className="size-4" />}
        title="Assigned"
        count={assignments.length}
        meta={isManual ? 'Drag to reorder' : 'Sorted A–Z'}
        scrollClassName="h-full"
        headerExtra={
            <div className="flex items-center gap-0.5 rounded-lg bg-muted p-0.5">
              <button
                type="button"
                onClick={() => setOrderMode('alpha')}
                className={cn(
                  'rounded-md px-2 py-0.5 text-[0.6875rem] font-medium transition-colors',
                  !isManual
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                A–Z
              </button>
              <button
                type="button"
                onClick={() => setOrderMode('manual')}
                className={cn(
                  'rounded-md px-2 py-0.5 text-[0.6875rem] font-medium transition-colors',
                  isManual
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                Manual
              </button>
            </div>
          }
          toolbar={
            !isOccasion ? (
              <BlankRowsControl draft={draft} patch={patch} />
            ) : undefined
          }
          dropProps={{
            onDragOver: (e: DragEvent) => {
              e.preventDefault()
              e.dataTransfer.dropEffect = isManual ? 'move' : 'copy'
            },
            onDrop: (e: DragEvent) => handleDrop(e),
          }}
        body={
          <>
            {assignments.length === 0 && (
              <EmptyState>
                No members assigned yet. Add members from the Available Members
                panel.
              </EmptyState>
            )}
            {visibleVoiceGroups.map((g) =>
              renderDesktopGroup(g.voice.id, g.voice.name, g.items),
            )}
            {assignedByVoice.orphans.length > 0 &&
              renderDesktopGroup(
                'orphans',
                'Other',
                assignedByVoice.orphans,
              )}
          </>
        }
      />
      </div>

      {!isOccasion && (
        <div className="h-[560px] min-h-0">
          <DutyRolesPanel
            dutyRoles={draft.dutyRoles}
            onDutyRolesChange={(dutyRoles) => patch({ dutyRoles })}
            destinadoName={draft.destinadoName}
            onDestinadoChange={(destinadoName) => patch({ destinadoName })}
            members={members}
            officerMembers={officerMembers}
            scheduleId={section?.id}
            scheduleLabel={section?.scheduleLabel}
            scrollClassName="h-full flex-1 min-h-0"
            organista={
              organista ? { ...organista, conflictIds: bookedIds } : undefined
            }
          />
        </div>
      )}
      </div>

      {/* An occasion has one sheet section and no column to spare, so its
          Special Duties fold away under the roster instead of standing
          beside it. */}
      {isOccasion && specialDutiesSection(true)}
    </div>

      <Dialog
        open={!!replaceTarget}
        onOpenChange={(o) => !o && setReplaceTarget(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Replace member</DialogTitle>
          </DialogHeader>
          {replaceTarget && (
            <MemberSelector
              candidates={replaceCandidates}
              excludedIds={[]}
              conflictIds={bookedIds}
              singleSelect
              onSelect={(picked) => {
                const member = picked[0]
                if (member) {
                  setAssignments(
                    assignments.map((a) =>
                      a.memberId === replaceTarget.memberId &&
                      a.voicePosition === replaceTarget.voicePosition
                        ? {
                            ...a,
                            memberId: member.id,
                            memberName: `${member.firstName} ${member.lastName}`,
                            voicePosition: member.voicePosition,
                          }
                        : a,
                    ),
                  )
                }
                setReplaceTarget(null)
              }}
              onClose={() => setReplaceTarget(null)}
              addLabel="Replace"
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={saveOpen}
        onOpenChange={(open) => {
          setSaveOpen(open)
          if (!open) setPresetNameError('')
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {saveMode === 'update'
                ? 'Update assignment preset'
                : 'Save assignment preset'}
            </DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="preset-name">Preset name</Label>
              <Input
                id="preset-name"
                value={presetName}
                onChange={(e) => {
                  setPresetName(e.target.value)
                  setPresetNameError('')
                }}
                placeholder="e.g. Sunday 10:00 AM Group"
                aria-invalid={presetNameError ? true : undefined}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSavePreset()
                }}
              />
              {presetNameError && (
                <p className="text-xs text-destructive">{presetNameError}</p>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              {saveMode === 'update' && loadedPreset
                ? `${loadedPreset.assignments.length} → ${assignments.length} members · ${draft.dutyRoles.length} duty roles. This overwrites "${loadedPreset.name}" wherever it is used.`
                : `${assignments.length} members and ${draft.dutyRoles.length} duty roles will be stored.`}
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSaveOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSavePreset}>
              <Save className="size-4" />
              {saveMode === 'update' ? 'Update preset' : 'Save preset'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add members — a floating window on phones rather than a bottom sheet.
          A short result list left the sheet hugging the screen's bottom edge,
          where the mobile nav bar crowded the last rows; a centred window of a
          fixed height is always fully visible. */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="flex h-[32rem] max-h-[85dvh] flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="gap-1 border-b border-border/70 px-4 pb-3 pt-4 pr-12">
            <DialogTitle className="text-base font-semibold text-foreground">
              Add members
            </DialogTitle>
            <DialogDescription className="text-xs">
              Search the roster, then tap + to add a member.
            </DialogDescription>
          </DialogHeader>

          <div className="flex shrink-0 flex-col gap-2 px-4 py-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search members…"
                className="h-10 bg-card pl-9"
              />
            </div>
            {mixesChoirs && (
              <Select
                value={choirFilter}
                onValueChange={(value) => {
                  setChoirFilter(value as Choir)
                  setVoiceFilter('all')
                }}
              >
                <SelectTrigger
                  size="sm"
                  className="h-10 w-full bg-card"
                  aria-label="Filter by choir"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {poolChoirs.map((choir) => (
                    <SelectItem key={choir} value={choir}>
                      {CHOIR_LABELS[choir]} Choir
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <Select value={voiceFilter} onValueChange={setVoiceFilter}>
              <SelectTrigger size="sm" className="h-10 w-full bg-card">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All voices</SelectItem>
                {voiceChoices.map((v) => (
                  <SelectItem key={v.id} value={v.id}>
                    {v.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">
            <div className="flex flex-col gap-2">
              {available.length === 0 && (
                <p className="py-10 text-center text-sm text-muted-foreground">
                  No members match.
                </p>
              )}
              {available.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center gap-3 rounded-xl border border-border/60 bg-card px-3 py-2.5"
                >
                  <MemberAvatar member={m} className="size-9" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-foreground">
                      {m.firstName} {m.lastName}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {getVoiceName(m.voicePosition, voices)}
                    </p>
                  </div>
                  {bookedIds.has(m.id) && (
                    <AlertTriangle
                      className="size-4 shrink-0 text-amber-500"
                      aria-label={conflictLabel}
                    />
                  )}
                  <Button
                    variant="outline"
                    size="icon-sm"
                    className="size-9 shrink-0 rounded-full border-brand-navy/30 text-brand-navy hover:border-brand-teal hover:bg-brand-teal-soft hover:text-brand-teal"
                    onClick={() => addMember(m)}
                    aria-label={`Add ${m.firstName} ${m.lastName}`}
                  >
                    <Plus className="size-4" />
                  </Button>
                </div>
              ))}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}

function MemberAvatar({
  member,
  name,
  className,
  occasion = false,
}: {
  member?: Member
  name?: string
  className?: string
  /** The Extra Occasion layout uses the prototype's flat light-blue avatar. */
  occasion?: boolean
}) {
  const initials = member
    ? memberInitials(member, 'first-name')
    : (name ?? '')
        .split(' ')
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p.charAt(0))
        .join('')
        .toUpperCase()

  return (
    <span
      aria-hidden
      className={cn(
        'flex size-7 shrink-0 select-none items-center justify-center rounded-full text-[0.625rem] font-semibold tracking-tight',
        occasion
          ? 'bg-accent text-accent-foreground'
          : 'bg-brand-navy-soft text-brand-navy ring-1 ring-inset ring-brand-navy/10',
        className,
      )}
    >
      {initials || '—'}
    </span>
  )
}

function AssignmentRow({
  assignment,
  member,
  reference,
  voices,
  conflicting,
  conflictLabel,
  reorderable,
  first,
  last,
  occasion = false,
  onDragStart,
  onDragEnd,
  onDrop,
  onMove,
  onRemove,
  onReplace,
}: {
  assignment: SuguanAssignment
  member?: Member
  reference?: string
  voices: { id: string; name: string; shortName: string; gender: 'male' | 'female' }[]
  conflicting: boolean
  /** Why the member is flagged, for the warning's accessible name. */
  conflictLabel: string
  reorderable: boolean
  first: boolean
  last: boolean
  /** The Extra Occasion layout: a flat roster row, not a builder card. */
  occasion?: boolean
  onDragStart: () => void
  onDragEnd: () => void
  onDrop: (e: DragEvent) => void
  onMove: (a: SuguanAssignment, dir: -1 | 1) => void
  onRemove: (a: SuguanAssignment) => void
  onReplace: (a: SuguanAssignment) => void
}) {
  const dragHandlers = {
    draggable: reorderable,
    onDragStart: (e: DragEvent) => {
      const payload: DragPayload = {
        kind: 'assigned' as const,
        memberId: assignment.memberId,
        voicePosition: assignment.voicePosition,
      }
      e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(payload))
      e.dataTransfer.effectAllowed = 'move' as const
      onDragStart()
    },
    onDragEnd,
    onDragOver: (e: DragEvent) => {
      e.preventDefault()
      e.dataTransfer.dropEffect = reorderable ? 'move' : 'copy'
    },
    onDrop,
  }

  /**
   * The Extra Occasion roster row: name and reference on one line pair, the
   * four row actions always visible, and no voice badge — the voice already
   * appears in the reference line.
   */
  if (occasion) {
    const displayName = member
      ? `${member.lastName}, ${member.firstName}`
      : assignment.memberName
    return (
      <div
        {...dragHandlers}
        className={cn(
          'group flex min-h-[48px] items-center gap-2.5 border-b border-border/50 px-3.5 py-2 transition-colors last:border-b-0 hover:bg-muted/50',
          conflicting &&
            'bg-amber-50 hover:bg-amber-100/60 dark:bg-amber-950/30 dark:hover:bg-amber-950/50',
          reorderable && 'cursor-grab active:cursor-grabbing',
        )}
      >
        {reorderable && (
          <GripVertical className="size-3.5 shrink-0 text-muted-foreground/40" />
        )}
        <MemberAvatar
          member={member}
          name={assignment.memberName}
          occasion
          className="size-7"
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12px] font-semibold">
            {displayName}
          </span>
          <span className="mt-0.5 block truncate text-[10.5px] text-muted-foreground">
            {reference ?? '—'} ·{' '}
            {getVoiceName(assignment.voicePosition, voices)}
          </span>
        </span>
        {conflicting && (
          <AlertTriangle
            className="size-3.5 shrink-0 text-amber-500"
            aria-label={conflictLabel}
          />
        )}
        <span className="flex shrink-0 items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-7 text-muted-foreground"
            title="Move up"
            disabled={!reorderable || first}
            onClick={() => onMove(assignment, -1)}
          >
            <ArrowUp className="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-7 text-muted-foreground"
            title="Move down"
            disabled={!reorderable || last}
            onClick={() => onMove(assignment, 1)}
          >
            <ArrowDown className="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-7 text-muted-foreground"
            title="Edit"
            onClick={() => onReplace(assignment)}
          >
            <Pencil className="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-7 text-muted-foreground hover:text-destructive"
            title="Remove"
            onClick={() => onRemove(assignment)}
          >
            <Trash2 className="size-3.5" />
          </Button>
        </span>
      </div>
    )
  }

  return (
    <div
      draggable={reorderable}
      onDragStart={(e) => {
        const payload: DragPayload = {
          kind: 'assigned',
          memberId: assignment.memberId,
          voicePosition: assignment.voicePosition,
        }
        e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(payload))
        e.dataTransfer.effectAllowed = 'move'
        onDragStart()
      }}
      onDragEnd={onDragEnd}
      onDragOver={(e) => {
        e.preventDefault()
        e.dataTransfer.dropEffect = reorderable ? 'move' : 'copy'
      }}
      onDrop={onDrop}
      className={cn(
        'group flex items-center gap-2.5 rounded-2xl border border-border/60 bg-card px-3 py-2.5 shadow-[0_1px_2px_rgba(16,42,67,0.04)] transition-colors hover:border-brand-teal/40 hover:bg-brand-teal-soft/30 xl:gap-2 xl:rounded-lg xl:bg-background xl:px-2 xl:py-1.5 xl:shadow-none',
        reorderable && 'cursor-grab active:cursor-grabbing',
      )}
    >
      <GripVertical
        className={cn(
          'hidden size-3.5 shrink-0 transition-colors xl:block',
          reorderable
            ? 'text-muted-foreground/40 group-hover:text-muted-foreground'
            : 'text-muted-foreground/20',
        )}
      />
      <MemberAvatar
        member={member}
        name={assignment.memberName}
        className="size-9 xl:size-7"
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">
          {assignment.memberName}
        </span>
        {reference && (
          <span className="block font-mono text-[0.625rem] tracking-tight text-muted-foreground">
            {reference}
          </span>
        )}
        <span className="mt-1.5 flex items-center gap-1.5 xl:hidden">
          {conflicting && (
            <AlertTriangle
              className="size-3.5 shrink-0 text-amber-500"
              aria-label={conflictLabel}
            />
          )}
          <VoiceBadge name={getVoiceName(assignment.voicePosition, voices)} />
        </span>
      </span>
      <span className="hidden shrink-0 items-center gap-1.5 xl:flex">
        {conflicting && (
          <AlertTriangle
            className="size-3.5 shrink-0 text-amber-500"
            aria-label={conflictLabel}
          />
        )}
        <VoiceBadge name={getVoiceName(assignment.voicePosition, voices)} />
      </span>
      <span className="flex shrink-0 items-center gap-0.5 opacity-100 transition-opacity focus-within:opacity-100 xl:opacity-0 xl:group-hover:opacity-100">
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-7 xl:size-6"
          title="Move up"
          disabled={!reorderable || first}
          onClick={() => onMove(assignment, -1)}
        >
          <ArrowUp className="size-3.5 xl:size-3" />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-7 xl:size-6"
          title="Move down"
          disabled={!reorderable || last}
          onClick={() => onMove(assignment, 1)}
        >
          <ArrowDown className="size-3.5 xl:size-3" />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-7 xl:size-6"
          title="Edit"
          onClick={() => onReplace(assignment)}
        >
          <Pencil className="size-3.5 xl:size-3" />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-7 xl:size-6 hover:text-destructive"
          title="Remove"
          onClick={() => onRemove(assignment)}
        >
          <Trash2 className="size-3.5 xl:size-3" />
        </Button>
      </span>
    </div>
  )
}

function readDragPayload(e: DragEvent): DragPayload | null {
  const raw = e.dataTransfer.getData(DRAG_TYPE)
  if (!raw) return null
  try {
    return JSON.parse(raw) as DragPayload
  } catch {
    return null
  }
}
