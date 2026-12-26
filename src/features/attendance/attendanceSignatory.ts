import type { Member } from '@/core/types/member'
import type { DutyRole } from '@/core/types/suguan'
import { membersOf } from '@/lib/choirs'
import { belongsInMasterList } from '@/lib/memberHistory'
import { activePangulongMembers } from '@/lib/memberRanks'

/**
 * Attendance sheets sign with the active Pangulong Mang-aawit from the AWS
 * Master List. PNK has no rank sections of its own, so its attendance sheets
 * read the signatory from the AWS list too instead of looking in PNK.
 */
export function attendanceSignatoryMembers(
  allMembers: readonly Member[],
): Member[] {
  return membersOf(allMembers, 'aws').filter(belongsInMasterList)
}

/** `Juan Dela Cruz` — the display form an attendance sheet stores. */
export function attendancePangulongName(member: Member): string {
  return [member.firstName, member.middleName, member.lastName, member.suffix]
    .filter(Boolean)
    .join(' ')
}

/** Sorted Pangulong Mang-aawit candidates for the attendance signatory picker. */
export function attendancePangulongMembers(
  signatoryMembers: readonly Member[],
  dutyRoles: readonly DutyRole[],
): Member[] {
  return activePangulongMembers(signatoryMembers, dutyRoles).sort(
    (left, right) =>
      `${left.firstName} ${left.lastName}`.localeCompare(
        `${right.firstName} ${right.lastName}`,
      ),
  )
}

/**
 * The signatory an attendance sheet can fill in without asking: the single
 * active Pangulong Mang-aawit in the AWS Master List, or blank when there is
 * none or more than one.
 */
export function detectedAttendancePangulongName(
  signatoryMembers: readonly Member[],
  dutyRoles: readonly DutyRole[],
): string {
  const candidates = attendancePangulongMembers(signatoryMembers, dutyRoles)
  return candidates.length === 1 ? attendancePangulongName(candidates[0]) : ''
}
