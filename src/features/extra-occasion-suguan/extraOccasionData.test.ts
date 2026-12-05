import assert from 'node:assert/strict'
import test from 'node:test'

import type { Member } from '@/core/types/member'
import type { Suguan } from '@/core/types/suguan'
import { computeSuguanLayout } from '@/lib/suguanExport'
import { DEFAULT_DOC_FORMAT, normalizeSuguan } from '@/lib/suguanUtils'
import {
  buildExtraOccasionSheetSuguan,
  buildExtraOccasionSections,
  extraOccasionRecordLabel,
  memberIsEligibleExtraOrganista,
} from './extraOccasionData.ts'

const makeMember = (
  id: string,
  firstName: string,
  lastName: string,
  overrides: Partial<Member> = {},
): Member => ({
  id,
  firstName,
  lastName,
  gender: 'female',
  voicePosition: 'soprano-1',
  membershipType: 'regular',
  isActive: true,
  dateAdded: '2026-01-01',
  positions: [],
  ...overrides,
})

const suguan: Suguan = {
  id: 'extra',
  date: '',
  time: '',
  serviceTypeId: '',
  group: 'babae',
  events: [],
  schedules: [
    {
      id: 'schedule-1',
      scheduleLabel: 'Friday 3:00 PM',
      scheduleDay: 'Friday',
      scheduleTime: '3:00 PM',
      assignments: [
        {
          memberId: 'member-b',
          memberName: 'Kimberly Andao',
          voicePosition: 'soprano-1',
          assignedAt: '',
        },
        {
          memberId: 'member-a',
          memberName: 'Sarah Bautista',
          voicePosition: 'soprano-1',
          assignedAt: '',
        },
      ],
    },
  ],
  voiceCapacities: {},
  assignments: [],
  dutyRoles: [],
  createdAt: '',
  updatedAt: '',
}

test('Extra Occasion rows band by choir and gender, sorted alphabetically', () => {
  const members = [
    makeMember('member-a', 'Sarah', 'Bautista'),
    makeMember('member-b', 'Kimberly', 'Andao'),
  ]

  const result = buildExtraOccasionSections(suguan, [
    { id: 'soprano-1', name: 'Soprano', shortName: 'S', gender: 'female' },
    { id: 'alto', name: 'Alto', shortName: 'A', gender: 'female' },
  ], members, {})

  assert.deepEqual(result[0].choirGroups, [
    {
      choir: 'aws',
      label: 'AWS Choir',
      // Only one choir is on the occasion, so no choir band is printed.
      showHeading: false,
      groups: [
        {
          id: 'women',
          label: 'WOMEN',
          rows: [
            {
              memberId: 'member-b',
              name: 'Andao, Kimberly',
              voicePosition: 'soprano-1',
            },
            {
              memberId: 'member-a',
              name: 'Bautista, Sarah',
              voicePosition: 'soprano-1',
            },
          ],
        },
      ],
    },
  ])
})

test('a combined occasion separates AWS and PNK into their own bands', () => {
  const members = [
    makeMember('aws-1', 'Sarah', 'Bautista'),
    makeMember('pnk-1', 'Lyka', 'Dizon', {
      choir: 'pnk',
      voicePosition: 'soprano-2',
    }),
    makeMember('aws-2', 'Ben', 'Cruz', { gender: 'male' }),
  ]
  const mixed: Suguan = {
    ...suguan,
    group: 'mixed',
    schedules: [
      {
        ...suguan.schedules[0],
        assignments: members.map((member) => ({
          memberId: member.id,
          memberName: `${member.firstName} ${member.lastName}`,
          voicePosition: member.voicePosition,
          assignedAt: '',
        })),
      },
    ],
  }

  const result = buildExtraOccasionSections(mixed, [
    { id: 'soprano-1', name: 'Soprano 1', shortName: 'S1', gender: 'female' },
    { id: 'soprano-2', name: 'Soprano 2', shortName: 'S2', gender: 'female' },
    { id: 'tenor', name: 'Tenor', shortName: 'T', gender: 'male' },
  ], members, {})

  // AWS first (CHOIRS order), each split into Men/Women bands.
  assert.deepEqual(
    result[0].choirGroups.map((group) => [
      group.choir,
      group.label,
      group.showHeading,
      group.groups.map((band) => [
        band.label,
        band.rows.map((row) => row.memberId),
      ]),
    ]),
    [
      [
        'aws',
        'AWS Choir',
        true,
        [
          ['WOMEN', ['aws-1']],
          ['MEN', ['aws-2']],
        ],
      ],
      ['pnk', 'PNK Choir', true, [['WOMEN', ['pnk-1']]]],
    ],
  )
})

test('Extra Occasion organista entries only include active organist-family members', () => {
  const organista = makeMember('organista', 'Kimberly', 'Andao', {
    membershipType: 'organista',
  })

  test('normalizing a saved Extra Occasion keeps custom settings and empty events', () => {
    const config = {
      localeName: 'Sta. Monica',
      pagsasanay: { enabled: true, label: 'Practice', date: '2026-02-10' },
      pagtupad: { enabled: false, label: 'Pagtupad', date: '' },
      showFooterSignatories: false,
      organistaAssignments: {
        'schedule-1': [{ memberId: 'organista', role: 'reserve' as const }],
      },
    }
    const result = normalizeSuguan(
      { ...suguan, date: '2026-02-10', extraOccasion: config },
      [{ id: 'soprano-1', gender: 'female' }],
    )

    assert.deepEqual(result.extraOccasion, config)
    assert.deepEqual(result.events, [])
  })
  const inactive = makeMember('inactive', 'Ana', 'Reyes', {
    membershipType: 'organista',
    isActive: false,
  })
  const ordinary = makeMember('ordinary', 'Ben', 'Cruz')

  assert.equal(memberIsEligibleExtraOrganista(organista), true)
  assert.equal(memberIsEligibleExtraOrganista(inactive), false)
  assert.equal(memberIsEligibleExtraOrganista(ordinary), false)
  assert.deepEqual(
    buildExtraOccasionSections(
      suguan,
      [],
      [organista, inactive, ordinary],
      { 'schedule-1': [{ memberId: organista.id, role: 'reserve' }] },
    )[0].organistaRows,
    [
      {
        memberId: 'organista',
        name: 'Andao, Kimberly - RESERBANG ORGANISTA',
        voicePosition: 'organista',
      },
    ],
  )
})

test('a member ranked as Organista is offered even with a regular membership', () => {
  // The reported case: a plain Mang-aawit the administrator ranked with the
  // configured Organista duty role. Detection has to read that rank, or the
  // picker and the printed organista row both miss her.
  const dutyRoles = [
    { id: 'zTudCx73-YMHh0PCdbjs2', name: 'Organista', abbreviation: 'ORG' },
  ]
  const ranked = makeMember('ranked', 'Marion', 'Quijano', {
    membershipType: 'regular',
    assignedDutyRoleIds: ['zTudCx73-YMHh0PCdbjs2'],
  })

  assert.equal(memberIsEligibleExtraOrganista(ranked, dutyRoles), true)
  assert.equal(memberIsEligibleExtraOrganista(ranked), false)
  assert.deepEqual(
    buildExtraOccasionSections(
      suguan,
      [],
      [ranked],
      { 'schedule-1': [{ memberId: ranked.id, role: 'organista' }] },
      dutyRoles,
    )[0].organistaRows,
    [{ memberId: 'ranked', name: 'Quijano, Marion - ORGANISTA', voicePosition: 'organista' }],
  )
})

test('Extra Occasion section label uses service type and time', () => {
  const members = [
    makeMember('member-b', 'Kimberly', 'Andao'),
    makeMember('member-a', 'Sarah', 'Bautista'),
  ]

  const withTime: Suguan = {
    ...suguan,
    schedules: [
      {
        ...suguan.schedules[0],
        scheduleLabel: 'Graduation Mass',
        scheduleTime: '10:00 AM',
      },
    ],
  }

  const result = buildExtraOccasionSections(withTime, [
    { id: 'soprano-1', name: 'Soprano', shortName: 'S', gender: 'female' },
  ], members, {})

  assert.equal(result[0].label, 'Graduation Mass · 10:00 AM')
})

test('Extra Occasion adapts custom events and voice sections to the shared sheet layout', () => {
  const members = [
    makeMember('member-a', 'Sarah', 'Bautista'),
    makeMember('member-b', 'Kimberly', 'Andao'),
  ]
  const source: Suguan = {
    ...suguan,
    schedules: [
      {
        ...suguan.schedules[0],
        assignments: [
          {
            memberId: 'member-b',
            memberName: 'Kimberly Andao',
            voicePosition: 'soprano-1',
            assignedAt: '',
          },
          {
            memberId: 'member-a',
            memberName: 'Sarah Bautista',
            voicePosition: 'alto',
            assignedAt: '',
          },
        ],
      },
    ],
  }
  const config = {
    localeName: 'Sta. Monica',
    pagsasanay: { enabled: true, label: 'Practice', date: '2026-10-11' },
    pagtupad: { enabled: false, label: 'Special service', date: '' },
    showFooterSignatories: false,
    organistaAssignments: {},
  }
  const adapted = buildExtraOccasionSheetSuguan(
    source,
    [
      { id: 'soprano-1', name: 'Soprano', shortName: 'S', gender: 'female' },
      { id: 'alto', name: 'Alto', shortName: 'A', gender: 'female' },
    ],
    members,
    config,
  )
  const layout = computeSuguanLayout(adapted, members, DEFAULT_DOC_FORMAT)

  assert.deepEqual(
    adapted.schedules.map((schedule) => [schedule.scheduleLabel, schedule.headingType]),
    // No service band: an occasion is named by its own heading. One choir
    // prints a single Men/Women band instead of one per voice.
    [['WOMEN', 'voice']],
  )
  assert.deepEqual(
    layout.events.map((event) => [event.label, event.date]),
    [['Practice', '2026-10-11']],
  )
  assert.deepEqual(
    layout.sections.map((section) => section.rows.map((row) => row.name)),
    [['Andao, Kimberly', 'Bautista, Sarah']],
  )
  assert.equal(
    layout.pages.flat().some((block) => block.kind === 'sig-name'),
    false,
  )
})

test('a combined occasion prints each choir on its own page', () => {
  const members = [
    makeMember('aws-1', 'Sarah', 'Bautista'),
    makeMember('pnk-1', 'Lyka', 'Dizon', { choir: 'pnk' }),
  ]
  const source: Suguan = {
    ...suguan,
    schedules: [
      {
        ...suguan.schedules[0],
        assignments: members.map((member) => ({
          memberId: member.id,
          memberName: `${member.firstName} ${member.lastName}`,
          voicePosition: member.voicePosition,
          assignedAt: '',
        })),
      },
    ],
  }
  const config = {
    localeName: 'Sta. Monica',
    pagsasanay: { enabled: false, label: 'Pagsasanay', date: '' },
    pagtupad: { enabled: true, label: 'Pagtupad', date: '2026-10-12' },
    showFooterSignatories: false,
    organistaAssignments: {},
  }
  const adapted = buildExtraOccasionSheetSuguan(
    source,
    [{ id: 'soprano-1', name: 'Soprano', shortName: 'S', gender: 'female' }],
    members,
    config,
  )

  assert.deepEqual(
    adapted.schedules.map((schedule) => [
      schedule.scheduleLabel,
      schedule.headingType,
      schedule.pageBreakBefore === true,
    ]),
    [
      ['AWS Choir', 'schedule', false],
      ['WOMEN', 'voice', false],
      ['PNK Choir', 'schedule', true],
      ['WOMEN', 'voice', false],
    ],
  )

  const layout = computeSuguanLayout(adapted, members, DEFAULT_DOC_FORMAT)
  const pageLabels = layout.pages.map((page) =>
    page
      .filter(
        (block): block is { kind: 'section-label'; sectionIndex: number } =>
          block.kind === 'section-label',
      )
      .map((block) => layout.sections[block.sectionIndex].label),
  )
  assert.deepEqual(pageLabels, [
    ['AWS Choir', 'WOMEN'],
    ['PNK Choir', 'WOMEN'],
  ])
})

test('extraOccasionRecordLabel reads back the Occasion name the user typed', () => {
  const config = {
    localeName: 'Sta. Monica',
    pagsasanay: { enabled: true, label: 'Practice', date: '2026-10-11' },
    pagtupad: { enabled: false, label: 'Pagtupad', date: '' },
    showFooterSignatories: false,
    organistaAssignments: {},
  }

  assert.equal(
    extraOccasionRecordLabel({
      ...suguan,
      extraOccasion: { ...config, name: '  Wedding  ' },
    }),
    'Wedding',
  )
})

test('extraOccasionRecordLabel falls back to the generic name when blank', () => {
  const config = {
    localeName: 'Sta. Monica',
    pagsasanay: { enabled: true, label: 'Practice', date: '2026-10-11' },
    pagtupad: { enabled: false, label: 'Pagtupad', date: '' },
    showFooterSignatories: false,
    organistaAssignments: {},
  }
  // A blank name, and a record that never had one, both read as the label the
  // History page used before the name was stored at all.
  assert.equal(
    extraOccasionRecordLabel({ ...suguan, extraOccasion: config }),
    'Extra Occasion Suguan',
  )
  assert.equal(
    extraOccasionRecordLabel({
      ...suguan,
      extraOccasion: { ...config, name: '   ' },
    }),
    'Extra Occasion Suguan',
  )
})
