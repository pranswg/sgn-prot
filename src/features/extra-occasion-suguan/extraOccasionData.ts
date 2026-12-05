import type { Choir, Gender, Member } from '@/core/types/member'
import type {
  DutyRole,
  ExtraOccasionOrganistaAssignment,
  ExtraOccasionOrganistaRole,
  Suguan,
  ExtraOccasionSuguanConfig,
  SuguanScheduleSection,
} from '@/core/types/suguan'
import { memberIsOrganist } from '@/core/constants/memberMembership'
import { CHOIRS, CHOIR_LABELS, choirOf } from '@/lib/choirs'
import type { VoicePosition } from '@/core/types/suguan'

export type ExtraOrganistaRole = ExtraOccasionOrganistaRole
export type ExtraOrganistaAssignment = ExtraOccasionOrganistaAssignment

export interface ExtraOccasionRow {
  memberId: string
  name: string
  /** Carried so the shared sorter keeps the voice order inside a band. */
  voicePosition: string
}

/**
 * One gender band of a choir group. A combined occasion separates its names by
 * Men/Women rather than by voice position, so one choir prints as at most two
 * bands instead of one per voice.
 */
export interface ExtraOccasionGenderGroup {
  id: string
  label: string
  rows: ExtraOccasionRow[]
}

/**
 * One choir's slice of the schedule. `showHeading` is true only when the
 * occasion really pools both choirs, so a single-choir sheet keeps its old look
 * and never gains a choir band it did not have before.
 */
export interface ExtraOccasionChoirGroup {
  choir: Choir
  label: string
  showHeading: boolean
  groups: ExtraOccasionGenderGroup[]
}

export interface ExtraOccasionSection {
  id: string
  /**
   * The schedule label (service + time). Kept on the section so the record stays
   * readable, but the sheet no longer prints it: an occasion is named by its
   * own heading, not by a worship service.
   */
  label: string
  choirGroups: ExtraOccasionChoirGroup[]
  organistaRows: ExtraOccasionRow[]
}

/** The gender bands, women first, matching the rest of the app. */
const GENDER_GROUPS: { id: string; label: string; gender: Gender }[] = [
  { id: 'women', label: 'WOMEN', gender: 'female' },
  { id: 'men', label: 'MEN', gender: 'male' },
]

function compareName(left: Member, right: Member): number {
  return (
    left.lastName.localeCompare(right.lastName, undefined, {
      sensitivity: 'base',
    }) ||
    left.firstName.localeCompare(right.firstName, undefined, {
      sensitivity: 'base',
    })
  )
}

function memberName(member: Member): string {
  return `${member.lastName}, ${[
    member.firstName,
    member.middleName,
    member.suffix,
  ]
    .filter(Boolean)
    .join(' ')}`
}

export function buildExtraOccasionSections(
  suguan: Suguan,
  voices: VoicePosition[],
  members: Member[],
  organistaAssignments: Record<string, ExtraOrganistaAssignment[]>,
  dutyRoles: readonly DutyRole[] = [],
): ExtraOccasionSection[] {
  const memberById = new Map(members.map((member) => [member.id, member]))
  // The OIC is scoped to one schedule now; a pre-scoping record's single entry
  // (no scheduleId) still marks its holder on every section.
  const oicMemberIdFor = (scheduleId: string) =>
    suguan.dutyRoles.find(
      (role) => role.dutyRoleId === 'oic' && role.scheduleId === scheduleId,
    )?.memberId ??
    suguan.dutyRoles.find(
      (role) => role.dutyRoleId === 'oic' && !role.scheduleId,
    )?.memberId
  return suguan.schedules.map((schedule) => {
    const oicMemberId = oicMemberIdFor(schedule.id)
    const scheduleLabel = schedule.scheduleLabel.trim()
    const scheduleTime = schedule.scheduleTime.trim()
    const label =
      scheduleLabel &&
      scheduleTime &&
      !scheduleLabel.toLowerCase().includes(scheduleTime.toLowerCase())
        ? `${scheduleLabel} · ${scheduleTime}`
        : scheduleLabel || scheduleTime
    // Every assigned singer, tagged with the choir and gender band they print
    // under. A member missing from the roster (deleted since) falls back to the
    // voice's gender and the AWS choir, which is how a legacy row used to print.
    const rows = schedule.assignments.map((assignment) => {
      const member = memberById.get(assignment.memberId)
      const name = member
        ? memberName(member)
        : assignment.memberName.split(' ').reverse().join(', ')
      const voiceGender = voices.find(
        (voice) => voice.id === assignment.voicePosition,
      )?.gender
      const gender: Gender =
        member?.gender ??
        voiceGender ??
        (suguan.group === 'lalaki' ? 'male' : 'female')
      return {
        memberId: assignment.memberId,
        name: assignment.memberId === oicMemberId ? `${name} - OIC` : name,
        voicePosition: assignment.voicePosition,
        choir: member ? choirOf(member) : ('aws' as Choir),
        gender,
      }
    })

    const choirGroups = CHOIRS.map((choir) => ({
      choir,
      groups: GENDER_GROUPS.map((group) => ({
        id: group.id,
        label: group.label,
        rows: rows
          .filter((row) => row.choir === choir && row.gender === group.gender)
          .sort((left, right) =>
            left.name.localeCompare(right.name, undefined, {
              sensitivity: 'base',
            }),
          )
          .map(({ memberId, name, voicePosition }) => ({
            memberId,
            name,
            voicePosition,
          })),
      })).filter((group) => group.rows.length > 0),
    })).filter((group) => group.groups.length > 0)

    // Only a pooled occasion separates the choirs. One choir in play prints no
    // choir band at all, exactly like before.
    const showHeading = choirGroups.length > 1

    return {
      id: schedule.id,
      label,
      choirGroups: choirGroups.map((group) => ({
        ...group,
        label: `${CHOIR_LABELS[group.choir]} Choir`,
        showHeading,
      })),
      organistaRows: (organistaAssignments[schedule.id] ?? [])
        .map((assignment) => {
          const member = memberById.get(assignment.memberId)
          if (!member || !member.isActive || !memberIsOrganist(member, dutyRoles))
            return null
          return {
            memberId: member.id,
            member,
            name: `${memberName(member)} - ${
              assignment.role === 'organista'
                ? 'ORGANISTA'
                : 'RESERBANG ORGANISTA'
            }`,
          }
        })
        .filter(
          (
            row,
          ): row is {
            memberId: string
            member: Member
            name: string
          } => row !== null,
        )
        .sort((left, right) => compareName(left.member, right.member))
        .map(({ memberId, name }) => ({
          memberId,
          name,
          voicePosition: 'organista',
        })),
    }
  })
}

export function memberIsEligibleExtraOrganista(
  member: Member,
  dutyRoles: readonly DutyRole[] = [],
): boolean {
  return member.isActive && memberIsOrganist(member, dutyRoles)
}

/** The name typed into "Occasion name", trimmed, or `''` when it is blank. */
export function extraOccasionName(
  config: ExtraOccasionSuguanConfig | undefined,
): string {
  return config?.name?.trim() ?? ''
}

/**
 * What Suguan History calls a saved Extra Occasion: the name the user gave it,
 * or the generic label when they left the field blank. The record is stored
 * under that generic name, so without this an occasion the user called "Wedding"
 * would read back as "Extra Occasion Suguan".
 */
export function extraOccasionRecordLabel(suguan: Suguan): string {
  return extraOccasionName(suguan.extraOccasion) || 'Extra Occasion Suguan'
}

export function buildExtraOccasionSheetSuguan(
  suguan: Suguan,
  voices: VoicePosition[],
  members: Member[],
  config: ExtraOccasionSuguanConfig,
  dutyRoles: readonly DutyRole[] = [],
): Suguan {
  const sections = buildExtraOccasionSections(
    suguan,
    voices,
    members,
    config.organistaAssignments,
    dutyRoles,
  )
  const scheduleById = new Map(
    suguan.schedules.map((schedule) => [schedule.id, schedule]),
  )
  const schedules: SuguanScheduleSection[] = sections.flatMap((section) => {
    const source = scheduleById.get(section.id)
    if (!source) return []
    const blocks: SuguanScheduleSection[] = []
    let firstChoir = true
    for (const choir of section.choirGroups) {
      // A pooled occasion (AWS + PNK on one sheet) separates the choirs: each
      // gets its own band, and every choir after the first starts a fresh page
      // so the two are never mixed on one page.
      if (choir.showHeading) {
        blocks.push({
          ...source,
          id: `${section.id}-${choir.choir}-choir`,
          scheduleLabel: choir.label,
          headingType: 'schedule',
          pageBreakBefore: !firstChoir,
          assignments: [],
        })
      }
      firstChoir = false
      for (const group of choir.groups) {
        blocks.push({
          ...source,
          id: `${section.id}-${choir.choir}-${group.id}`,
          scheduleLabel: group.label,
          headingType: 'voice',
          pageBreakBefore: false,
          assignments: group.rows.map((row) => ({
            memberId: row.memberId,
            memberName: row.name,
            displayName: row.name,
            voicePosition: row.voicePosition,
            assignedAt: '',
          })),
        })
      }
    }
    // Nobody assigned: keep one quiet band so the printed form is not headless.
    if (blocks.length === 0) {
      blocks.push({
        ...source,
        id: `${section.id}-empty`,
        scheduleLabel: suguan.group === 'lalaki' ? 'MEN' : 'WOMEN',
        headingType: 'voice',
        pageBreakBefore: false,
        assignments: [],
      })
    }
    if (section.organistaRows.length > 0) {
      blocks.push({
        ...source,
        id: `${section.id}-organista`,
        scheduleLabel: 'ORGANISTA',
        headingType: 'voice',
        pageBreakBefore: false,
        assignments: section.organistaRows.map((row) => ({
          memberId: row.memberId,
          memberName: row.name,
          displayName: row.name,
          voicePosition: 'organista',
          assignedAt: '',
        })),
      })
    }
    return blocks
  })
  const events = [
    ...(config.pagsasanay.enabled
      ? [
          {
            id: 'extra-occasion-pagsasanay',
            type: 'pagsasanay' as const,
            date: config.pagsasanay.date,
            label: config.pagsasanay.label,
          },
        ]
      : []),
    ...(config.pagtupad.enabled
      ? [
          {
            id: 'extra-occasion-pagtupad',
            type: 'pagtupad' as const,
            date: config.pagtupad.date,
            label: config.pagtupad.label,
          },
        ]
      : []),
  ]
  return {
    ...suguan,
    extraOccasion: config,
    events,
    schedules,
    assignments: schedules.flatMap((schedule) => schedule.assignments),
    dutyRoles: suguan.dutyRoles.filter((role) => role.dutyRoleId !== 'oic'),
  }
}
