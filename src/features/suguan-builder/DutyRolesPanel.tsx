import { useMemo } from 'react'
import { BadgeCheck, UserCheck } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { cn } from '@/lib/utils'
import { useSettingsStore } from '@/store/settingsStore'
import { memberRankIds } from '@/lib/memberRanks'
import {
  OIC_2_DUTY_ROLE_ID,
  OIC_DUTY_ROLE_ID,
  PM_DUTY_ROLE_ID,
  resolveOicDutyRole,
} from '@/core/constants/dutyRoles'
import type { Member } from '@/core/types/member'
import type { SuguanDutyRole } from '@/core/types/suguan'
import { VoiceBadge } from '@/components/StatusBadges'
import { getVoiceName } from '@/core/constants/voicePositions'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  OrganistaAssignments,
  type OrganistaAssignmentsConfig,
} from './OrganistaAssignments'

interface DutyRolesPanelProps {
  dutyRoles: SuguanDutyRole[]
  onDutyRolesChange: (dutyRoles: SuguanDutyRole[]) => void
  /** Required: printed on the right side of the signature block. */
  destinadoName: string
  onDestinadoChange: (name: string) => void
  members: Member[]
  /**
   * PNK only: the AWS Master List member pool for the administrative
   * Pangulong Mang-aawit and OIC pickers. When present, both dropdowns list
   * active members from this pool instead of the PNK roster `members`.
   */
  officerMembers?: Member[]
  title?: string
  scrollClassName?: string
  /** Hide the built-in header, for callers that render their own toggle above it. */
  hideHeader?: boolean
  /**
   * The schedule section being edited. The OIC is set per schedule, so this
   * scopes the picker; Destinado stays one value for the whole Suguan.
   */
  scheduleId?: string
  /** The schedule's label, shown on the OIC field so the scope is visible. */
  scheduleLabel?: string
  /**
   * Lays the four fields out in two columns. The panel usually lives in a
   * narrow third column, where stacking them is right; the Extra Occasion
   * makers show it across a full-width page, where full-width inputs stacked
   * on top of each other are just noise.
   */
  wide?: boolean
  /**
   * Drop the panel's own card chrome, for a host that already draws the border
   * around it (the Extra Occasion Special Duties disclosure section).
   */
  flat?: boolean
  /**
   * When present, the schedule-based Organista picker renders inside this panel.
   * Only the Extra Occasion makers pass it: their sheet prints organista rows,
   * while the standard Choir Suguan sheet has no organista slot.
   */
  organista?: OrganistaAssignmentsConfig
}

const CLEAR_VALUE = '__clear__'

/**
 * Special Duties. The panel is deliberately a fixed set of fields — Destinado,
 * the Organista section when the sheet prints one, and OIC — rather than one
 * picker per configured ranking. Pangulong Mang-aawit and Kalihim are read from
 * the Master List, and Mang-aawit is the plain-singer default, so none of them
 * belong on this panel.
 */
export function DutyRolesPanel({
  dutyRoles,
  onDutyRolesChange,
  destinadoName,
  onDestinadoChange,
  members,
  officerMembers,
  title = 'Special Duties',
  scrollClassName = 'h-[460px]',
  hideHeader = false,
  scheduleId,
  scheduleLabel,
  wide = false,
  flat = false,
  organista,
}: DutyRolesPanelProps) {
  const allDutyRoles = useSettingsStore((s) => s.allDutyRoles)
  const allVoices = useSettingsStore((s) => s.allVoices)
  const voices = allVoices()
  const destinadoId = 'suguan-destinado-name'

  const allRoles = allDutyRoles()
  const oicRole = resolveOicDutyRole(allRoles)

  const officerPool = officerMembers ?? members
  const activeMembers = useMemo(
    () =>
      officerPool
        .filter((m) => m.isActive)
        .sort((a, b) =>
          `${a.lastName} ${a.firstName}`.localeCompare(
            `${b.lastName} ${b.firstName}`,
            undefined,
            { sensitivity: 'base' },
          ),
        ),
    [officerPool],
  )

  // Only members the Master List marks with the OIC rank can be picked,
  // mirroring how the Master List PDF groups its OIC section. The rank is
  // whichever configured duty role is named "OIC"; a legacy stored `oic`
  // position still counts when no such role is configured.
  const oicCandidates = useMemo(
    () =>
      officerMembers
        ? activeMembers
        : activeMembers.filter((m) =>
            oicRole
              ? memberRankIds(m, allRoles).includes(oicRole.id)
              : (m.positions ?? []).includes('oic'),
          ),
    [activeMembers, officerMembers, oicRole, allRoles],
  )

  // A member can hold the legacy `oic` position without any OIC duty role being
  // configured, so those members alone are enough to show the field. PNK always
  // shows it because the AWS Master List pool is handed in.
  const showOic =
    Boolean(officerMembers) || Boolean(oicRole) || oicCandidates.length > 0

  // The OIC belongs to one schedule. A record saved before that scoping keeps
  // its single unscoped entry, which reads as the OIC everywhere until it is
  // edited (setting one drops that legacy entry).
  const currentOicFor = (roleId: string) =>
    (scheduleId
      ? dutyRoles.find(
          (d) => d.dutyRoleId === roleId && d.scheduleId === scheduleId,
        )
      : undefined) ??
    dutyRoles.find((d) => d.dutyRoleId === roleId && !d.scheduleId)

  // Drops this schedule's slot (and the legacy unscoped one) while leaving the
  // other schedules' choices untouched.
  const withoutCurrentOic = (roleId: string, roles: SuguanDutyRole[]) =>
    roles.filter(
      (d) =>
        d.dutyRoleId !== roleId ||
        Boolean(d.scheduleId && d.scheduleId !== scheduleId),
    )

  const handleOicChange = (roleId: string, value: string) => {
    if (value === CLEAR_VALUE) {
      onDutyRolesChange(withoutCurrentOic(roleId, dutyRoles))
      return
    }
    const member = oicCandidates.find((m) => m.id === value)
    if (!member) return
    onDutyRolesChange([
      ...withoutCurrentOic(roleId, dutyRoles),
      {
        dutyRoleId: roleId,
        memberId: member.id,
        memberName: `${member.firstName} ${member.lastName}`,
        ...(scheduleId ? { scheduleId } : {}),
      },
    ])
  }

  // PNK prints two OIC signature cells, so its panel offers a second picker.
  const oicSlots = [
    { roleId: OIC_DUTY_ROLE_ID, label: oicRole?.name ?? 'OIC' },
    ...(officerMembers
      ? [{ roleId: OIC_2_DUTY_ROLE_ID, label: 'OIC 2' }]
      : []),
  ]

  // PNK only: the Pangulong Mang-aawit is a selectable dropdown drawn from the
  // AWS Master List pool, stored under the same duty-role key the sheet reads.
  const currentPm = dutyRoles.find((d) => d.dutyRoleId === PM_DUTY_ROLE_ID)
  const withoutPm = (roles: SuguanDutyRole[]) =>
    roles.filter((d) => d.dutyRoleId !== PM_DUTY_ROLE_ID)
  const handlePmChange = (value: string) => {
    if (value === CLEAR_VALUE) {
      onDutyRolesChange(withoutPm(dutyRoles))
      return
    }
    const member = activeMembers.find((m) => m.id === value)
    if (!member) return
    onDutyRolesChange([
      ...withoutPm(dutyRoles),
      {
        dutyRoleId: PM_DUTY_ROLE_ID,
        memberId: member.id,
        memberName: `${member.firstName} ${member.lastName}`,
      },
    ])
  }

  return (
    <section
      className={cn(
        'flex h-full min-w-0 flex-col overflow-hidden',
        !flat && 'rounded-2xl border border-border/70 bg-card xl:rounded-lg',
      )}
    >
      {!hideHeader && (
        <header className="flex items-start gap-2.5 border-b border-border/70 px-4 py-3">
          <BadgeCheck className="mt-0.5 size-4 shrink-0 text-brand-navy/70" />
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-foreground">{title}</h3>
            <p className="mt-0.5 text-xs leading-snug text-muted-foreground">
              Assign officers and special roles for this Suguan.
            </p>
          </div>
        </header>
      )}

      <ScrollArea className={scrollClassName}>
        <div
          className={cn(
            'p-3',
            wide
              ? 'grid gap-4 sm:grid-cols-2'
              : 'flex flex-col gap-3 xl:gap-4 xl:p-4',
          )}
        >
          {officerMembers && (
            <div className="grid gap-1.5 rounded-2xl border border-border/60 bg-card p-3 shadow-[0_1px_2px_rgba(16,42,67,0.04)] xl:rounded-lg xl:border-0 xl:bg-transparent xl:p-0 xl:shadow-none">
              <span className="text-[0.6875rem] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                Pangulong Mang-aawit
              </span>
              <Select
                value={currentPm?.memberId ?? ''}
                onValueChange={handlePmChange}
              >
                <SelectTrigger
                  className="h-9 w-full bg-background"
                  aria-label="Pangulong Mang-aawit"
                >
                  <SelectValue placeholder="Select AWS member…" />
                </SelectTrigger>
                <SelectContent>
                  {currentPm && (
                    <>
                      <SelectItem value={CLEAR_VALUE}>
                        Clear assignment
                      </SelectItem>
                      <SelectSeparator />
                    </>
                  )}
                  {activeMembers.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.firstName} {m.lastName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground">
                Options come from the AWS Master List.
              </p>
            </div>
          )}

          <div className="grid gap-1.5 rounded-2xl border border-border/60 bg-card p-3 shadow-[0_1px_2px_rgba(16,42,67,0.04)] xl:rounded-lg xl:border-0 xl:bg-transparent xl:p-0 xl:shadow-none">
            <label
              htmlFor={destinadoId}
              className="text-[0.6875rem] font-semibold uppercase tracking-[0.1em] text-muted-foreground"
            >
              Destinado{' '}
              <span className="text-red-600 dark:text-red-400">*</span>
            </label>
            <Input
              id={destinadoId}
              value={destinadoName}
              onChange={(e) => onDestinadoChange(e.target.value)}
              placeholder="Type the Destinado name…"
              className="h-9"
            />
            <p className="text-[11px] text-muted-foreground">
              Required. Printed on the right side of the signature block.
            </p>
          </div>

          {organista && (
            <div className="grid gap-2 rounded-2xl border border-border/60 bg-card p-3 shadow-[0_1px_2px_rgba(16,42,67,0.04)] xl:rounded-lg xl:border-0 xl:bg-transparent xl:p-0 xl:shadow-none">
              <OrganistaAssignments {...organista} />
            </div>
          )}

          {showOic &&
            oicSlots.map((slot) => {
              const current = currentOicFor(slot.roleId)
              const currentMember = current
                ? activeMembers.find((m) => m.id === current.memberId)
                : undefined
              return (
                <div
                  key={slot.roleId}
                  className="grid gap-1.5 rounded-2xl border border-border/60 bg-card p-3 shadow-[0_1px_2px_rgba(16,42,67,0.04)] xl:rounded-lg xl:border-0 xl:bg-transparent xl:p-0 xl:shadow-none"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[0.6875rem] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                      {slot.label}
                    </span>
                    <span className="min-w-0 truncate text-[0.625rem] font-medium tracking-wide text-muted-foreground/70">
                      {scheduleLabel ?? oicRole?.abbreviation ?? 'OIC'}
                    </span>
                  </div>

                  {oicCandidates.length === 0 && !current ? (
                    <div className="flex h-9 items-center rounded-lg border border-dashed border-border bg-muted/40 px-3 text-sm text-muted-foreground">
                      No members hold the OIC ranking
                    </div>
                  ) : (
                    <Select
                      value={current?.memberId ?? ''}
                      onValueChange={(value) =>
                        handleOicChange(slot.roleId, value)
                      }
                    >
                      <SelectTrigger
                        className="h-9 w-full bg-background"
                        aria-label={
                          scheduleLabel
                            ? `${slot.label} for ${scheduleLabel}`
                            : slot.label
                        }
                      >
                        <SelectValue placeholder="Select member…" />
                      </SelectTrigger>
                      <SelectContent>
                        {current && (
                          <>
                            <SelectItem value={CLEAR_VALUE}>
                              Clear assignment
                            </SelectItem>
                            <SelectSeparator />
                          </>
                        )}
                        {oicCandidates.map((m) => (
                          <SelectItem key={m.id} value={m.id}>
                            {m.firstName} {m.lastName}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}

                  {current && currentMember && (
                    <VoiceBadge
                      name={getVoiceName(currentMember.voicePosition, voices)}
                    />
                  )}

                  <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                    <UserCheck className="size-3 shrink-0" />
                    {officerMembers
                      ? 'Options come from the AWS Master List.'
                      : 'Only members marked with the OIC ranking on the Master List.'}
                  </p>
                </div>
              )
            })}
        </div>
      </ScrollArea>
    </section>
  )
}
