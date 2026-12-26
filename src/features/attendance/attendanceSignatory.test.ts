import assert from 'node:assert/strict'
import test from 'node:test'
import type { Member } from '@/core/types/member'
import type { DutyRole } from '@/core/types/suguan'
import {
  attendancePangulongMembers,
  attendancePangulongName,
  attendanceSignatoryMembers,
  detectedAttendancePangulongName,
} from './attendanceSignatory.ts'

const PM_ROLE_ID = 'Ccuo8FLgJo4lgfK19ildr'

const ROLES: DutyRole[] = [
  { id: PM_ROLE_ID, name: 'Pangulong Mang-aawit', abbreviation: 'PM' },
  { id: 'mang-aawit', name: 'Mang-aawit', abbreviation: 'MA' },
]

function member(options: Partial<Member> = {}): Member {
  return {
    id: 'm',
    firstName: 'Juan',
    middleName: 'Reyes',
    lastName: 'Dela Cruz',
    suffix: '',
    gender: 'male',
    voicePosition: 'tenor',
    membershipType: 'regular',
    isActive: true,
    dateAdded: '2026-01-01',
    positions: [],
    ...options,
  }
}

test('attendance signatories come from the AWS Master List only', () => {
  const awsPm = member({
    id: 'aws-pm',
    assignedDutyRoleIds: [PM_ROLE_ID],
  })
  const pnkPm = member({
    id: 'pnk-pm',
    choir: 'pnk',
    assignedDutyRoleIds: [PM_ROLE_ID],
  })
  const awsMember = member({ id: 'aws-member', choir: 'aws' })

  const pool = attendanceSignatoryMembers([awsPm, pnkPm, awsMember])
  assert.deepEqual(
    pool.map((entry) => entry.id),
    ['aws-pm', 'aws-member'],
  )
})

test('a PNK attendance sheet detects the active AWS Pangulong Mang-aawit', () => {
  const awsPm = member({
    id: 'aws-pm',
    choir: 'aws',
    assignedDutyRoleIds: [PM_ROLE_ID],
  })
  const pnkPm = member({
    id: 'pnk-pm',
    choir: 'pnk',
    assignedDutyRoleIds: [PM_ROLE_ID],
  })
  const inactivePm = member({
    id: 'inactive-pm',
    choir: 'aws',
    isActive: false,
    assignedDutyRoleIds: [PM_ROLE_ID],
  })

  const pool = attendanceSignatoryMembers([pnkPm, inactivePm, awsPm])
  const candidates = attendancePangulongMembers(pool, ROLES)
  assert.deepEqual(
    candidates.map((entry) => entry.id),
    ['aws-pm'],
  )
  assert.equal(attendancePangulongName(candidates[0]), 'Juan Reyes Dela Cruz')
  assert.equal(
    detectedAttendancePangulongName(pool, ROLES),
    'Juan Reyes Dela Cruz',
  )
})

test('detection stays blank when no AWS Pangulong Mang-aawit is active', () => {
  const pnkPm = member({
    id: 'pnk-pm',
    choir: 'pnk',
    positions: ['pangulong-mang-aawit'],
  })
  assert.equal(
    detectedAttendancePangulongName(
      attendanceSignatoryMembers([pnkPm]),
      ROLES,
    ),
    '',
  )
})
