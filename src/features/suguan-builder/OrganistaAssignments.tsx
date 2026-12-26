import { useMemo } from 'react'
import { AlertTriangle } from 'lucide-react'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { memberIsOrganist } from '@/core/constants/memberMembership'
import { useSettingsStore } from '@/store/settingsStore'
import type { Member } from '@/core/types/member'
import type {
  ExtraOccasionOrganistaAssignment,
  ExtraOccasionOrganistaRole,
  SuguanScheduleSection,
} from '@/core/types/suguan'

const CLEAR_VALUE = '__clear__'

/** The two organist fields, in the order the sheet prints them. */
const ORGANISTA_FIELDS: { role: ExtraOccasionOrganistaRole; label: string }[] = [
  { role: 'organista', label: 'Organista' },
  { role: 'reserve', label: 'Reserbang Organista' },
]

export interface OrganistaAssignmentsConfig {
  /**
   * The sheet sections. An Extra Occasion renders exactly one; a monthly PNK
   * Suguan renders one page per detected schedule, so each section can carry
   * its own Organista and Reserbang Organista.
   */
  schedules: SuguanScheduleSection[]
  assignments: Record<string, ExtraOccasionOrganistaAssignment[]>
  members: Member[]
  /** False renders the panel read-only for an account without the permission. */
  canAssign: boolean
  /**
   * Members already booked in another Extra Occasion, marked behind their name
   * in the picker. Supplied by the assignment workspace, which owns the marks.
   */
  conflictIds?: Set<string>
  onChange: (next: Record<string, ExtraOccasionOrganistaAssignment[]>) => void
}

function compareOrganistas(a: Member, b: Member): number {
  return (
    a.lastName.localeCompare(b.lastName, undefined, { sensitivity: 'base' }) ||
    a.firstName.localeCompare(b.firstName, undefined, { sensitivity: 'base' })
  )
}

/**
 * The organist picker: one single-member field per role — Organista and
 * Reserbang Organista. It lives in the Special Duties panel for sheets that
 * print organista rows. The options are the existing active organist members
 * (the caller passes the AWS Master List pool for PNK), so no separate roster
 * is created.
 *
 * Each field replaces that role's row outright, so a schedule holds at most one
 * member per role. For a monthly PNK Suguan the fields repeat per detected
 * schedule so every page's ORGANIST section can name its own organist.
 */
export function OrganistaAssignments({
  schedules,
  assignments,
  members,
  canAssign,
  conflictIds,
  onChange,
}: OrganistaAssignmentsConfig) {
  const dutyRoles = useSettingsStore((state) => state.dutyRoles)

  const eligibleOrganistas = useMemo(
    () =>
      members
        .filter((member) => member.isActive && memberIsOrganist(member, dutyRoles))
        .sort(compareOrganistas),
    [members, dutyRoles],
  )

  if (schedules.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Add a service type and at least one Pagsasanay or Pagtupad date with
        assignments to assign Organista members.
      </p>
    )
  }

  if (!canAssign) {
    return (
      <p className="text-sm text-muted-foreground">
        Your role does not have permission to assign Organista members.
      </p>
    )
  }

  const renderScheduleFields = (schedule: SuguanScheduleSection) => {
    const rows = assignments[schedule.id] ?? []
    const assignedIds = new Set(rows.map((row) => row.memberId))
    const memberFor = (role: ExtraOccasionOrganistaRole) =>
      rows.find((row) => row.role === role)?.memberId ?? ''
    const setRole = (role: ExtraOccasionOrganistaRole, memberId: string) => {
      const rest = rows.filter((row) => row.role !== role)
      onChange({
        ...assignments,
        [schedule.id]: memberId ? [...rest, { memberId, role }] : rest,
      })
    }
    return (
      <div className="grid gap-3">
        {ORGANISTA_FIELDS.map(({ role, label }) => {
          const current = memberFor(role)
          return (
            <div key={role} className="grid gap-1.5">
              <span className="text-[0.6875rem] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                {label}
              </span>
              <Select
                value={current}
                onValueChange={(value) =>
                  setRole(role, value === CLEAR_VALUE ? '' : value)
                }
              >
                <SelectTrigger
                  className="h-9 w-full bg-background"
                  aria-label={
                    schedules.length > 1 ? `${label} — ${schedule.scheduleLabel}` : label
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
                  {eligibleOrganistas
                    .filter(
                      (member) =>
                        member.id === current || !assignedIds.has(member.id),
                    )
                    .map((member) => (
                      <SelectItem key={member.id} value={member.id}>
                        {member.lastName}, {member.firstName}
                        {conflictIds?.has(member.id) && (
                          <AlertTriangle
                            className="ml-1 inline size-3.5 align-[-0.125em] text-amber-500"
                            aria-label="Also assigned to another Extra Occasion Suguan"
                          />
                        )}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
          )
        })}
      </div>
    )
  }

  if (schedules.length === 1) {
    return <div className="flex flex-col gap-3">{renderScheduleFields(schedules[0])}</div>
  }

  return (
    <div className="flex flex-col gap-4">
      {schedules.map((schedule) => (
        <div key={schedule.id} className="flex flex-col gap-2">
          <p className="text-[0.6875rem] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
            {schedule.scheduleLabel}
            {schedule.scheduleDate ? ` · ${schedule.scheduleDate}` : ''}
          </p>
          {renderScheduleFields(schedule)}
        </div>
      ))}
    </div>
  )
}
