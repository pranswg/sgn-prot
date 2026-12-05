import assert from 'node:assert/strict'
import test from 'node:test'
import type { Member, Trainee } from '@/core/types/member'
import type { VoicePosition } from '@/core/types/suguan'
import { DEFAULT_DOC_FORMAT } from '@/lib/suguanUtils.ts'
import {
  attendanceNameFontSize,
  buildAttendanceSheetRows,
  buildAttendanceSheetSections,
  fitAttendanceRowHeights,
  formatAttendanceDateSummary,
  paginateAttendanceSheetRows,
} from './attendanceSheet.ts'

const voices: VoicePosition[] = [
  { id: 'soprano', name: 'Soprano', shortName: 'S', gender: 'female' },
  { id: 'tenor', name: 'Tenor', shortName: 'T', gender: 'male' },
]

function member(
  id: string,
  firstName: string,
  lastName: string,
  gender: Member['gender'],
  voicePosition: string,
): Member {
  return {
    id,
    firstName,
    lastName,
    gender,
    voicePosition,
    membershipType: 'regular',
    isActive: true,
    dateAdded: '2026-01-01',
    positions: [],
  }
}

function trainee(
  id: string,
  firstName: string,
  lastName: string,
  gender: Trainee['gender'],
  status: Trainee['status'] = 'active',
): Trainee {
  return {
    id,
    firstName,
    lastName,
    gender,
    voicePosition: '',
    status,
    dateAdded: '2026-01-01',
  }
}

const members = [
  member('m1', 'Zoe', 'Zulu', 'female', 'soprano'),
  member('m2', 'Amy', 'Alpha', 'female', 'soprano'),
  member('m3', 'Ben', 'Bravo', 'male', 'tenor'),
  member('m4', 'Ian', 'Indigo', 'male', 'not-configured'),
]

test('voice mode includes only selected configured voice sections and members', () => {
  const rows = buildAttendanceSheetRows(members, voices, ['soprano'])
  assert.deepEqual(
    rows.map((row) =>
      row.kind === 'section'
        ? `section:${row.label}`
        : row.kind === 'member'
          ? `member:${row.member.id}`
          : row.kind === 'trainee'
            ? `trainee:${row.name}`
            : row.kind,
    ),
    [
      'section:Soprano',
      'member:m2',
      'member:m1',
    ],
  )
  assert.deepEqual(
    rows
      .filter((row) => row.kind === 'member')
      .map((row) => row.number),
    [1, 2],
  )
})

test('AWS full-roster mode separates women and men into distinct sheets', () => {
  const rows = buildAttendanceSheetRows(members, voices, null)
  assert.deepEqual(
    rows.map((row) =>
      row.kind === 'section'
        ? `section:${row.label}`
        : row.kind === 'member'
          ? `member:${row.member.id}`
          : row.kind,
    ),
    [
      'section:Women',
      'member:m2',
      'member:m1',
      'page-break',
      'section:Men',
      'member:m3',
      'member:m4',
    ],
  )
})

test('AWS full-roster mode places selected trainees with their gender', () => {
  const rows = buildAttendanceSheetRows(
    members,
    voices,
    null,
    [
      trainee('t-f', 'Faye', 'Foxtrot', 'female'),
      trainee('t-m', 'Mia', 'Mike', 'male'),
      trainee('t-inactive', 'Inactive', 'Trainee', 'female', 'inactive'),
    ],
    true,
    true,
  )

  assert.deepEqual(
    rows.map((row) =>
      row.kind === 'section'
        ? `section:${row.label}`
        : row.kind === 'member'
          ? `member:${row.member.id}`
          : row.kind === 'trainee'
            ? `trainee:${row.name}`
            : row.kind,
    ),
    [
      'section:Women',
      'member:m2',
      'member:m1',
      'section:Nagsasanay Women',
      'trainee:Faye Foxtrot',
      'page-break',
      'section:Men',
      'member:m3',
      'member:m4',
      'section:Nagsasanay Men',
      'trainee:Mia Mike',
    ],
  )
})

test('attendance pagination keeps forced gender sheets separate', () => {
  const rows = buildAttendanceSheetRows(members, voices, null)
  const pages = paginateAttendanceSheetRows(rows, 500, 500)

  assert.equal(pages.length, 2)
  assert.deepEqual(
    pages.map((page) =>
      page.filter((row) => row.kind === 'section').map((row) => row.label),
    ),
    [['Women'], ['Men']],
  )
  assert.ok(pages[0].every((row) => row.kind !== 'member' || row.member.gender === 'female'))
  assert.ok(pages[1].every((row) => row.kind !== 'member' || row.member.gender === 'male'))
})

test('PNK attendance groups members and selected trainees under Babae and Lalaki', () => {
  const rows = buildAttendanceSheetRows(
    [
      member('pnk-f', 'Ana', 'Zulu', 'female', 'soprano-2'),
      member('pnk-m', 'Ben', 'Bravo', 'male', 'soprano-2'),
      member('pnk-f2', 'Amy', 'Alpha', 'female', 'soprano-2'),
    ],
    voices,
    [],
    [
      trainee('trainee-f', 'Alma', 'Cruz', 'female'),
      trainee('trainee-m', 'Mario', 'Alpha', 'male'),
    ],
    true,
    true,
    false,
    'pnk',
  )

  assert.deepEqual(
    rows.map((row) =>
      row.kind === 'section'
        ? `section:${row.label}`
        : row.kind === 'page-break'
          ? row.kind
          : `${row.kind}:${row.name}`,
    ),
    [
      'section:Babae',
      'member:Amy Alpha',
      'trainee:Alma Cruz',
      'member:Ana Zulu',
      'section:Lalaki',
      'trainee:Mario Alpha',
      'member:Ben Bravo',
    ],
  )
})

test('inactive members are excluded from voice sections and the all-members list', () => {
  const roster = [
    ...members,
    { ...member('m5', 'Inactive', 'Singer', 'female', 'soprano'), isActive: false },
    { ...member('m6', 'Inactive', 'Tenor', 'male', 'tenor'), isActive: false },
  ]
  for (const selectedVoices of [['soprano', 'tenor'], null] as const) {
    const rows = buildAttendanceSheetRows(roster, voices, selectedVoices)
    const listedMemberIds = rows.flatMap((row) =>
      row.kind === 'member' ? [row.member.id] : [],
    )
    assert.deepEqual(listedMemberIds.includes('m5'), false)
    assert.deepEqual(listedMemberIds.includes('m6'), false)
  }
})

test('trainee gender options create only the selected Nagsasanay sections', () => {
  const trainees = [
    trainee('t1', 'Mia', 'Zulu', 'female'),
    trainee('t2', 'Ana', 'Alpha', 'female'),
    trainee('t3', 'Ben', 'Bravo', 'male'),
    trainee('t4', 'Inactive', 'Member', 'male', 'inactive'),
  ]
  const rows = buildAttendanceSheetRows(
    [],
    voices,
    [],
    trainees,
    true,
    false,
  )

  assert.deepEqual(
    rows.map((row) =>
      row.kind === 'section'
        ? `section:${row.label}`
        : row.kind === 'trainee'
          ? `trainee:${row.name}`
          : row.kind === 'member'
            ? `member:${row.member.id}`
            : row.kind,
    ),
    ['section:Nagsasanay Men', 'trainee:Ben Bravo'],
  )
})

test('both trainee gender options keep male and female rosters separate', () => {
  const trainees = [
    trainee('t1', 'Mia', 'Zulu', 'female'),
    trainee('t2', 'Ben', 'Bravo', 'male'),
  ]
  const rows = buildAttendanceSheetRows(
    [],
    voices,
    [],
    trainees,
    true,
    true,
  )
  assert.deepEqual(
    rows
      .filter((row) => row.kind === 'section')
      .map((row) => row.label),
    ['Nagsasanay Men', 'Nagsasanay Women'],
  )
})

test('attendance names default to given-name-first and support surname-first format', () => {
  const singer = {
    ...member('m1', 'Ana', 'Cruz', 'female', 'soprano'),
    middleName: 'Maria',
    suffix: 'Jr.',
  }
  const traineeSinger = trainee('t1', 'Ben', 'Santos', 'male')
  const firstNameFirst = buildAttendanceSheetRows(
    [singer],
    voices,
    null,
    [traineeSinger],
    true,
    false,
  )
  const lastNameFirst = buildAttendanceSheetRows(
    [singer],
    voices,
    null,
    [traineeSinger],
    true,
    false,
    true,
  )

  assert.equal(
    firstNameFirst.find((row) => row.kind === 'member')?.name,
    'Ana Maria Cruz Jr.',
  )
  assert.equal(
    firstNameFirst.find((row) => row.kind === 'trainee')?.name,
    'Ben Santos',
  )
  assert.equal(
    lastNameFirst.find((row) => row.kind === 'member')?.name,
    'Cruz, Ana Maria Jr.',
  )
  assert.equal(
    lastNameFirst.find((row) => row.kind === 'trainee')?.name,
    'Santos, Ben',
  )
})

test('uses regular-page space and reserves signatory room only on the final page', () => {
  const sopranoVoices = [
    ...voices,
    { id: 'soprano-2', name: 'Soprano 2', shortName: 'S2', gender: 'female' as const },
  ]
  const roster = [
    ...Array.from({ length: 9 }, (_, index) =>
      member(`s1-${index}`, `Singer${index}`, `One${index}`, 'female', 'soprano'),
    ),
    ...Array.from({ length: 27 }, (_, index) =>
      member(
        `s2-${index}`,
        `Singer${index}`,
        `Two${index}`,
        'female',
        'soprano-2',
      ),
    ),
  ]
  const attendanceRows = buildAttendanceSheetRows(
    roster,
    sopranoVoices,
    ['soprano', 'soprano-2'],
  )
  attendanceRows.push(
    { kind: 'section', label: 'Nagsasanay Women' },
    ...Array.from({ length: 5 }, (_, index) => ({
      kind: 'trainee' as const,
      name: `Trainee${index}`,
      number: 37 + index,
    })),
  )
  const pages = paginateAttendanceSheetRows(
    attendanceRows,
    649,
    586,
  )

  assert.equal(pages.length, 2)
  assert.ok(
    pages[1].reduce(
      (height, row) => height + (row.kind === 'section' ? 22 : 26),
      0,
    ) <= 586,
  )
})

test('a shorter first page reserves room for the title block', () => {
  const rows = Array.from({ length: 7 }, (_, index) => ({
    kind: 'member' as const,
    member: member(`m${index}`, `Singer${index}`, 'Zeta', 'female', 'soprano'),
    name: `Singer${index} Zeta`,
    number: index + 1,
  }))
  const pages = paginateAttendanceSheetRows(rows, 80, 80, 26, 22, {
    height: 60,
    finalHeight: 60,
  })

  assert.deepEqual(
    pages.map((page) => page.length),
    [2, 3, 2],
  )
})

test('a single-page sheet uses the first page final height', () => {
  const rows = Array.from({ length: 3 }, (_, index) => ({
    kind: 'member' as const,
    member: member(`m${index}`, `Singer${index}`, 'Zeta', 'female', 'soprano'),
    name: `Singer${index} Zeta`,
    number: index + 1,
  }))
  const pages = paginateAttendanceSheetRows(rows, 500, 500, 26, 22, {
    height: 70,
    finalHeight: 90,
  })

  assert.equal(pages.length, 1)
  assert.equal(pages[0].length, 3)
})

test('formats attendance dates in a single summary line', () => {
  assert.equal(
    formatAttendanceDateSummary(['2026-10-17']),
    'October 17, 2026',
  )
  // A straight run collapses into one range.
  assert.equal(
    formatAttendanceDateSummary([
      '2026-12-09',
      '2026-12-06',
      '2026-12-07',
      '2026-12-08',
      '2026-12-10',
      '2026-12-11',
    ]),
    'December 6-11, 2026',
  )
  // Separate stretches keep their own ranges, and the last one takes the "and".
  assert.equal(
    formatAttendanceDateSummary([
      '2026-12-12',
      '2026-12-06',
      '2026-12-07',
      '2026-12-08',
      '2026-12-09',
      '2026-12-13',
    ]),
    'December 6-9, and 12-13, 2026',
  )
  assert.equal(
    formatAttendanceDateSummary([
      '2026-10-20',
      '2026-10-17',
      '2026-10-19',
      '2026-10-17',
    ]),
    'October 17, and 19-20, 2026',
  )
  assert.equal(
    formatAttendanceDateSummary(['2026-10-17', '2026-11-02']),
    'October 17, 2026; November 2, 2026',
  )
})

const describeRow = (row: {
  kind: string
  label?: string
  name?: string
  number?: number
}) =>
  row.kind === 'section'
    ? `section:${row.label}`
    : row.kind === 'member' || row.kind === 'trainee'
      ? `${row.kind}:${row.number}:${row.name}`
      : row.kind

test('separate choirs split AWS into Babae and Lalaki sheets', () => {
  const sheets = buildAttendanceSheetSections(
    members,
    voices,
    null,
    [trainee('t-f', 'Faye', 'Foxtrot', 'female'), trainee('t-m', 'Mia', 'Mike', 'male')],
    true,
    true,
    false,
    'aws',
    true,
  )

  assert.deepEqual(
    sheets.map((sheet) => sheet.label),
    ['Babae', 'Lalaki'],
  )
  assert.deepEqual(sheets[0].rows.map(describeRow), [
    'member:1:Amy Alpha',
    'member:2:Zoe Zulu',
    'section:Nagsasanay Women',
    'trainee:3:Faye Foxtrot',
  ])
  assert.deepEqual(sheets[1].rows.map(describeRow), [
    'member:1:Ben Bravo',
    'member:2:Ian Indigo',
    'section:Nagsasanay Men',
    'trainee:3:Mia Mike',
  ])
})

test('separate choirs keeps voice sections inside each gender sheet', () => {
  const sheets = buildAttendanceSheetSections(
    members,
    voices,
    ['soprano', 'tenor'],
    [],
    false,
    false,
    false,
    'aws',
    true,
  )

  assert.deepEqual(
    sheets.map((sheet) => [sheet.label, ...sheet.rows.map(describeRow)]),
    [
      ['Babae', 'section:Soprano', 'member:1:Amy Alpha', 'member:2:Zoe Zulu'],
      ['Lalaki', 'section:Tenor', 'member:1:Ben Bravo'],
    ],
  )
})

test('separation is off by default and never applies to PNK', () => {
  const combined = buildAttendanceSheetSections(members, voices, ['soprano'])
  assert.equal(combined.length, 1)
  assert.equal(combined[0].label, '')

  const pnkSeparated = buildAttendanceSheetSections(
    members,
    voices,
    null,
    [],
    false,
    false,
    false,
    'pnk',
    true,
  )
  assert.deepEqual(
    pnkSeparated.map((sheet) => sheet.label),
    [''],
  )
  assert.equal(
    pnkSeparated[0].rows.some((row) => row.kind === 'section' && row.label === 'Babae'),
    true,
  )
})

test('attendance name sizes follow the Suguan font setting', () => {
  assert.equal(attendanceNameFontSize(DEFAULT_DOC_FORMAT), 9)
  assert.equal(
    attendanceNameFontSize({ ...DEFAULT_DOC_FORMAT, fontSize: 'small' }),
    8,
  )
  assert.equal(
    attendanceNameFontSize({ ...DEFAULT_DOC_FORMAT, fontSize: 'large' }),
    11,
  )
  assert.equal(
    attendanceNameFontSize({
      ...DEFAULT_DOC_FORMAT,
      fontSize: 'custom',
      customBodyFontSize: 13.5,
    }),
    13.5,
  )
  assert.equal(
    attendanceNameFontSize({
      ...DEFAULT_DOC_FORMAT,
      fontSize: 'custom',
      customBodyFontSize: 40,
    }),
    20,
  )
})

test('fit-page compacts row heights without changing fonts, with a 0.8 floor', () => {
  const rows = buildAttendanceSheetRows(members, voices, ['soprano'])

  assert.deepEqual(
    fitAttendanceRowHeights(rows, 500, 26, 22, 'fit-page'),
    { memberRowHeight: 26, sectionRowHeight: 22, scale: 1 },
  )
  const fitted = fitAttendanceRowHeights(rows, 68, 26, 22, 'fit-page')
  assert.equal(fitted.scale < 1 && fitted.scale >= 0.8, true)
  assert.equal(fitted.memberRowHeight, 26 * fitted.scale)
  assert.equal(fitted.sectionRowHeight, 22 * fitted.scale)

  assert.deepEqual(
    fitAttendanceRowHeights(rows, 10, 26, 22, 'fit-page'),
    { memberRowHeight: 26, sectionRowHeight: 22, scale: 1 },
  )
  assert.deepEqual(
    fitAttendanceRowHeights(rows, 68, 26, 22, 'auto'),
    { memberRowHeight: 26, sectionRowHeight: 22, scale: 1 },
  )
  assert.deepEqual(
    fitAttendanceRowHeights(
      [...rows, { kind: 'page-break' }],
      68,
      26,
      22,
      'fit-page',
    ),
    { memberRowHeight: 26, sectionRowHeight: 22, scale: 1 },
  )
})
