/**
 * PNK Choir Suguan sheet tests.
 *
 * The PNK sheet mirrors a Choir Suguan but prints a Girls panel beside a Boys
 * panel, side by side, with an ORGANIST band and a 2x2 signature grid. These
 * cases pin the roster split, the independent numbering, the shared layout that
 * preview/PDF/Word/Excel all read, and the file name.
 */
import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buildPnkOrganistRows,
  buildPnkOrganistRowsForSection,
  buildPnkSections,
  computePnkSuguanLayout,
  pnkOfficerCandidates,
  PNK_DATE_RED,
  PNK_DOC_BRAND,
  PNK_DOC_SUBTITLE,
  PNK_HEADER_FILL,
  PNK_SIGNATURE_ROLES,
  PNK_SHEET_TITLE,
  pnkMetaLine,
  pnkSignatureEntries,
  resolvePnkSectionSignatureNames,
  resolvePnkSignatureNames,
  type PnkSheetMember,
} from './pnkSuguanExport.ts'
import { createSuguanExcelBlob } from './suguanExport.ts'
import { suguanFileName } from './suguanUtils.ts'
import type { Suguan } from '../core/types/suguan.ts'

const members: PnkSheetMember[] = [
  { id: 'g1', firstName: 'Sophia', lastName: 'Abiog', gender: 'female', choir: 'pnk', isActive: true },
  { id: 'g2', firstName: 'Charlotte', lastName: 'Badilla', gender: 'female', choir: 'pnk', isActive: true },
  { id: 'b1', firstName: 'Calix', lastName: 'Bolasa', gender: 'male', choir: 'pnk', isActive: true },
  { id: 'b2', firstName: 'Mark', lastName: 'Denso', gender: 'male', choir: 'pnk', isActive: true },
  { id: 'b3', firstName: 'Matt', lastName: 'Denso', gender: 'male', choir: 'pnk', isActive: true },
  { id: 'o1', firstName: 'Ivy', lastName: 'Reyes', gender: 'female', choir: 'pnk', isActive: true },
  { id: 'pm1', firstName: 'Julie Anne', lastName: 'Sales', gender: 'female', choir: 'pnk', isActive: true },
]

function assignment(member: PnkSheetMember) {
  return {
    memberId: member.id,
    memberName: `${member.firstName} ${member.lastName}`,
    voicePosition: 'soprano-2',
    assignedAt: '2026-10-20T10:00:00.000Z',
  }
}

function makePnkSuguan(overrides: Partial<Suguan> = {}): Suguan {
  const allAssignments = members
    .filter((m) => m.id !== 'o1' && m.id !== 'pm1')
    .map(assignment)
  return {
    id: 'pnk-1',
    date: '2026-10-25',
    time: '08:00',
    serviceTypeId: 'pagsamba',
    group: 'babae',
    choir: 'pnk',
    events: [],
    schedules: [],
    voiceCapacities: {},
    assignments: allAssignments,
    dutyRoles: [
      { dutyRoleId: 'oic', memberId: 'o1', memberName: 'Ivy Reyes' },
    ],
    destinadoName: 'Ernie T. Wabingga',
    organistaAssignments: {
      single: [
        { memberId: 'o1', role: 'organista' },
        { memberId: 'g1', role: 'reserve' },
      ],
    },
    createdAt: '2026-10-20T10:00:00.000Z',
    updatedAt: '2026-10-20T10:00:00.000Z',
    ...overrides,
  } as Suguan
}

test('PNK roster splits girls and boys into side-by-side numbered panels', () => {
  const sections = buildPnkSections(makePnkSuguan(), members)
  assert.equal(sections.length, 1)
  const rows = sections[0].rows
  assert.equal(rows.length, 3, 'the longer panel sets the row count')
  assert.deepEqual(rows[0], {
    girlsNo: 1,
    girlsName: 'Abiog, Sophia',
    boysNo: 1,
    boysName: 'Bolasa, Calix',
  })
  assert.deepEqual(rows[1], {
    girlsNo: 2,
    girlsName: 'Badilla, Charlotte',
    boysNo: 2,
    boysName: 'Denso, Mark',
  })
  // The shorter panel is padded with blank rows and no number.
  assert.deepEqual(rows[2], {
    girlsNo: null,
    girlsName: '',
    boysNo: 3,
    boysName: 'Denso, Matt',
  })
})

test('each PNK schedule keeps its own roster and numbering restarts at 1', () => {
  const suguan = makePnkSuguan({
    schedules: [
      {
        id: 's1',
        scheduleLabel: 'Pagsamba A',
        scheduleDay: '',
        scheduleTime: '',
        assignments: [assignment(members[0]), assignment(members[2])],
      },
      {
        id: 's2',
        scheduleLabel: 'Pagsamba B',
        scheduleDay: '',
        scheduleTime: '',
        assignments: [assignment(members[1])],
      },
    ],
  })
  const sections = buildPnkSections(suguan, members)
  assert.deepEqual(
    sections.map((s) => [s.label, s.rows.length]),
    [
      ['Pagsamba A', 1],
      ['Pagsamba B', 1],
    ],
  )
  assert.equal(sections[0].rows[0].girlsNo, 1)
  assert.equal(sections[0].rows[0].boysNo, 1)
  assert.equal(sections[1].rows[0].boysNo, null)
})

test('organist rows list Organista before Reserbang Organista and never repeat a member', () => {
  const suguan = makePnkSuguan({
    organistaAssignments: {
      s1: [
        { memberId: 'g1', role: 'reserve' },
        { memberId: 'o1', role: 'organista' },
      ],
      s2: [{ memberId: 'o1', role: 'organista' }],
    },
  })
  assert.deepEqual(buildPnkOrganistRows(suguan, members), [
    { no: 1, name: 'Reyes, Ivy' },
    { no: 2, name: 'Abiog, Sophia' },
  ])
})

test('PNK signatures carry the OIC, Pangulong and Destinado, with no Tagapagturo', () => {
  const dutyRoles = [
    { id: 'pm', name: 'Pangulong Mang-aawit', abbreviation: 'PM', custom: true },
  ]
  const suguan = makePnkSuguan({
    dutyRoles: [
      { dutyRoleId: 'oic', memberId: 'o1', memberName: 'Ivy Reyes' },
    ],
  })
  const signatures = resolvePnkSignatureNames(
    suguan,
    members.map((m) =>
      m.id === 'pm1' ? { ...m, assignedDutyRoleIds: ['pm'] } : m,
    ),
    dutyRoles,
  )
  assert.deepEqual(signatures, {
    oicName: 'Ivy Reyes',
    secondOicName: '',
    pmName: 'Julie Anne Sales',
    destinadoName: 'Ernie T. Wabingga',
  })
  assert.equal('tagapagturoName' in signatures, false)
})

test('the PNK sheet uses the reference heading, PETSA line and yellow header', () => {
  const layout = computePnkSuguanLayout(makePnkSuguan(), members)
  assert.equal(layout.title, PNK_SHEET_TITLE)
  assert.equal(layout.brand, PNK_DOC_BRAND)
  assert.equal(layout.brand, 'Pagsamba ng Kabataan')
  assert.equal(layout.subtitle, PNK_DOC_SUBTITLE)
  assert.equal(layout.subtitle, 'Suguan ng mga Mang-aawit')
  assert.equal(
    pnkMetaLine({ date: '2026-10-25', time: '08:00' }),
    'PETSA : OCTOBER 25, 2026 - SUNDAY 8:00 AM',
  )
  assert.ok(layout.metaLine.includes('PETSA :'))
  assert.ok(layout.metaLine.includes('SUNDAY 8:00 AM'))
  assert.equal(layout.headerFill, PNK_HEADER_FILL)
  assert.equal(layout.headerFill, '#FFE599')
  assert.equal(layout.dateRed, PNK_DATE_RED)
  assert.equal(layout.dateRed, '#EE0000')
  assert.equal(layout.pages.length, 1)
  const blocks = layout.pages[0]
  assert.ok(blocks.some((b) => b.kind === 'organist-label'))
  assert.equal(blocks.filter((b) => b.kind === 'organist-row').length, 2)
  assert.ok(blocks.some((b) => b.kind === 'sig-grid'))
  // BINHI from the reference is never printed.
  assert.ok(
    layout.sections.every((section) => !/binhi/i.test(section.label)),
  )
  assert.equal(layout.colWidthsMm.length, 6)
  assert.equal(layout.sig.leftCenterMm, layout.tableWidthMm * 0.25)
  assert.equal(layout.sig.rightCenterMm, layout.tableWidthMm * 0.75)
  assert.deepEqual([...PNK_SIGNATURE_ROLES], [
    'OIC',
    'OIC',
    'Pangulong Mang-aawit',
    'Destinado',
  ])
  assert.deepEqual(pnkSignatureEntries(layout.signatures), [
    'Ivy Reyes',
    '',
    '',
    'Ernie T. Wabingga',
  ])
})

test('a large PNK roster paginates and still ends with the signature grid', () => {
  const many = Array.from({ length: 160 }, (_, i) => ({
    id: `x${i}`,
    firstName: `Girl${i}`,
    lastName: 'Tester',
    gender: (i % 2 === 0 ? 'female' : 'male') as 'female' | 'male',
    choir: 'pnk' as const,
    isActive: true,
  }))
  const suguan = makePnkSuguan({
    assignments: many.map(assignment),
    organistaAssignments: {},
  })
  const layout = computePnkSuguanLayout(suguan, many)
  assert.ok(layout.pageCount > 1)
  const last = layout.pages.at(-1)!
  assert.equal(last[last.length - 1].kind, 'sig-grid')
})

test('PNK sheet file names lead with PNK Choir Suguan', () => {
  const name = suguanFileName(
    makePnkSuguan({
      coverage: { template: 'one-week', startDate: '2026-10-19' },
    }),
    'pdf',
  )
  assert.match(name, /^PNK Choir Suguan - One Week - Pagsamba - \d{8}_\d{2}-\d{2}[AP]M\.pdf$/)
})

test('PNK Excel export prints the date band, two-panel header and ORGANIST band', async () => {
  const blob = await createSuguanExcelBlob(makePnkSuguan(), members)
  const ExcelJS = (await import('exceljs')).default
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(await blob.arrayBuffer())
  const sheet = workbook.worksheets[0]
  assert.equal(sheet.getCell('A1').value, 'Pagsamba ng Kabataan')
  assert.equal(sheet.getCell('A2').value, 'Suguan ng mga Mang-aawit')
  assert.equal(
    sheet.getCell('A3').text,
    'PETSA : OCTOBER 25, 2026 - SUNDAY 8:00 AM',
  )
  assert.equal(sheet.getCell('A4').value, 'Blg.')
  assert.equal(sheet.getCell('B4').value, 'Girls')
  assert.equal(sheet.getCell('C4').value, 'Lagda ng Pagtanggap')
  assert.equal(sheet.getCell('D4').value, 'Blg.')
  assert.equal(sheet.getCell('E4').value, 'Boys')
  const texts: string[] = []
  sheet.eachRow((row) => {
    row.eachCell((cell) => {
      if (typeof cell.value === 'string') texts.push(cell.value)
    })
  })
  assert.ok(texts.includes('ORGANIST'))
  assert.ok(!texts.some((text) => /binhi/i.test(text)))
})

test('every PNK schedule has its own page with its own date, day and time', () => {
  const suguan = makePnkSuguan({
    schedules: [
      {
        id: 's1',
        scheduleLabel: 'PNK LINGGO',
        scheduleDay: 'LINGGO',
        scheduleTime: '8:00 AM',
        scheduleDate: '2026-10-04',
        assignments: [assignment(members[0]), assignment(members[2])],
      },
      {
        id: 's2',
        scheduleLabel: 'PNK PASALAMAT',
        scheduleDay: 'SABADO',
        scheduleTime: '9:00 AM',
        scheduleDate: '2026-10-10',
        assignments: [assignment(members[1])],
      },
    ],
    organistaAssignments: {
      s1: [{ memberId: 'o1', role: 'organista' }],
      s2: [{ memberId: 'o1', role: 'organista' }],
    },
  })
  const layout = computePnkSuguanLayout(suguan, members)
  assert.equal(layout.sections.length, 2)
  assert.equal(layout.pageCount, 2)
  assert.deepEqual(layout.pageSections, [0, 1])
  assert.equal(layout.sections[0].dateLabel, 'OCTOBER 4, 2026')
  assert.equal(layout.sections[0].dayLabel, 'LINGGO')
  assert.equal(layout.sections[0].timeLabel, '8:00 AM')
  assert.equal(layout.sections[1].dateLabel, 'OCTOBER 10, 2026')
  assert.equal(layout.sections[1].dayLabel, 'SABADO')
  assert.equal(layout.sections[1].timeLabel, '9:00 AM')
  layout.pages.forEach((blocks, pageIndex) => {
    const rosterSections = new Set(
      blocks
        .filter((block) => block.kind === 'roster-row')
        .map((block) => (block.kind === 'roster-row' ? block.sectionIndex : -1)),
    )
    assert.deepEqual([...rosterSections], [layout.pageSections[pageIndex]])
    assert.ok(blocks.some((block) => block.kind === 'organist-label'))
    assert.equal(blocks.at(-1)?.kind, 'sig-grid')
  })
})

test('PNK monthly Excel export creates one worksheet per scheduled date', async () => {
  const suguan = makePnkSuguan({
    schedules: [
      {
        id: 's1',
        scheduleLabel: 'PNK LINGGO',
        scheduleDay: 'LINGGO',
        scheduleTime: '8:00 AM',
        scheduleDate: '2026-10-04',
        assignments: [assignment(members[0])],
      },
      {
        id: 's2',
        scheduleLabel: 'PNK PASALAMAT',
        scheduleDay: 'SABADO',
        scheduleTime: '9:00 AM',
        scheduleDate: '2026-10-10',
        assignments: [assignment(members[1])],
      },
    ],
  })
  const blob = await createSuguanExcelBlob(suguan, members)
  const ExcelJS = (await import('exceljs')).default
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(await blob.arrayBuffer())
  assert.equal(workbook.worksheets.length, 2)
  assert.match(workbook.worksheets[0].getCell('A3').text, /OCTOBER 4, 2026/)
  assert.match(workbook.worksheets[1].getCell('A3').text, /OCTOBER 10, 2026/)
})

test('PNK officer dropdowns draw only active AWS Master List members', () => {
  const pool = [
    { id: 'aws-1', firstName: 'Juan', lastName: 'Dela Cruz', choir: 'aws' as const, isActive: true },
    { id: 'aws-2', firstName: 'Ana', lastName: 'Bato', choir: 'aws' as const, isActive: true },
    { id: 'aws-off', firstName: 'Off', lastName: 'Duty', choir: 'aws' as const, isActive: false },
    { id: 'pnk-1', firstName: 'PNK', lastName: 'Member', choir: 'pnk' as const, isActive: true },
  ]
  assert.deepEqual(
    pnkOfficerCandidates(pool).map((member) => member.id),
    ['aws-2', 'aws-1'],
  )
})

test('PNK organist rows come from the organists assigned to that schedule', () => {
  const pool: PnkSheetMember[] = [
    ...members,
    {
      id: 'org-1',
      firstName: 'Francis',
      lastName: 'Garcia',
      gender: 'male',
      choir: 'aws',
      isActive: true,
      membershipType: 'organista',
    },
    {
      id: 'org-2',
      firstName: 'Grace',
      lastName: 'Ramos',
      gender: 'female',
      choir: 'aws',
      isActive: true,
      membershipType: 'regular',
    },
  ]
  const suguan = makePnkSuguan({
    schedules: [
      {
        id: 's1',
        scheduleLabel: 'PNK LINGGO',
        scheduleDay: 'LINGGO',
        scheduleTime: '8:00 AM',
        scheduleDate: '2026-10-04',
        assignments: [],
      },
      {
        id: 's2',
        scheduleLabel: 'PNK PASALAMAT',
        scheduleDay: 'SABADO',
        scheduleTime: '9:00 AM',
        scheduleDate: '2026-10-10',
        assignments: [],
      },
    ],
    organistaAssignments: {
      s1: [
        { memberId: 'org-1', role: 'organista' },
        { memberId: 'org-2', role: 'reserve' },
      ],
    },
  })
  assert.deepEqual(buildPnkOrganistRowsForSection(suguan, pool, 's1'), [
    { no: 1, name: 'Garcia, Francis' },
    { no: 2, name: 'Ramos, Grace' },
  ])
  // No assignment for s2: that page prints no ORGANIST section, like the reference.
  assert.deepEqual(buildPnkOrganistRowsForSection(suguan, pool, 's2'), [])
})

test('PNK signatures read the selected AWS officers and each schedule OIC', () => {
  const suguan = makePnkSuguan({
    dutyRoles: [
      { dutyRoleId: 'pangulong-mang-aawit', memberId: 'aws-pm', memberName: 'Juan Dela Cruz' },
      { dutyRoleId: 'oic', memberId: 'aws-oic', memberName: 'Ana Bato', scheduleId: 's1' },
      { dutyRoleId: 'oic', memberId: 'aws-oic2', memberName: 'Maria Santos', scheduleId: 's2' },
    ],
  })
  assert.deepEqual(resolvePnkSectionSignatureNames(suguan, members, 's1', []), {
    oicName: 'Ana Bato',
    secondOicName: '',
    pmName: 'Juan Dela Cruz',
    destinadoName: 'Ernie T. Wabingga',
  })
  assert.equal(resolvePnkSectionSignatureNames(suguan, members, 's2', []).oicName, 'Maria Santos')
  const withTwoOics = makePnkSuguan({
    dutyRoles: [
      { dutyRoleId: 'oic', memberId: 'aws-oic', memberName: 'Ana Bato', scheduleId: 's1' },
      { dutyRoleId: 'oic-2', memberId: 'aws-oic2', memberName: 'Maria Santos', scheduleId: 's1' },
    ],
  })
  const two = resolvePnkSectionSignatureNames(withTwoOics, members, 's1', [])
  assert.equal(two.oicName, 'Ana Bato')
  assert.equal(two.secondOicName, 'Maria Santos')
})

test('PNK table columns follow the reference number and signature widths', () => {
  const layout = computePnkSuguanLayout(makePnkSuguan(), members)
  assert.equal(layout.colWidthsMm.length, 6)
  assert.ok(Math.abs(layout.colWidthsMm[0] - 13.5) < 0.01)
  assert.ok(Math.abs(layout.colWidthsMm[2] - 23) < 0.01)
  assert.ok(Math.abs(layout.colWidthsMm[3] - 13.5) < 0.01)
  assert.ok(Math.abs(layout.colWidthsMm[5] - 23) < 0.01)
  assert.equal(layout.titleFontSizePt, 18)
  assert.equal(layout.metaFontSizePt, 12)
  assert.equal(layout.headerFontSizePt, 11)
  assert.equal(layout.headerGroupFontSizePt, 14)
  assert.equal(layout.nameFontSizePt, 14)
  assert.equal(layout.sigNameFontSizePt, 16)
})

test('monthly PNK PDF and Word exports produce one sheet per scheduled date', async () => {
  const { exportPnkSuguanPdf } = await import(
    '../features/suguan-builder/pnkSuguanPdfExport.ts'
  )
  const { createPnkSuguanDocxBlob } = await import(
    '../features/suguan-builder/pnkSuguanDocxExport.ts'
  )
  const suguan = makePnkSuguan({
    schedules: [
      {
        id: 's1',
        scheduleLabel: 'PNK LINGGO',
        scheduleDay: 'LINGGO',
        scheduleTime: '8:00 AM',
        scheduleDate: '2026-10-04',
        assignments: [assignment(members[0]), assignment(members[2])],
      },
      {
        id: 's2',
        scheduleLabel: 'PNK PASALAMAT',
        scheduleDay: 'SABADO',
        scheduleTime: '9:00 AM',
        scheduleDate: '2026-10-10',
        assignments: [assignment(members[1])],
      },
    ],
    organistaAssignments: {
      s1: [{ memberId: 'o1', role: 'organista' }],
      s2: [{ memberId: 'o1', role: 'organista' }],
    },
  })
  const pdf = await exportPnkSuguanPdf(suguan, members, undefined, 'preview')
  assert.ok(pdf instanceof Blob)
  const text = await pdf.text()
  assert.match(text, /Pagsamba ng Kabataan/)
  assert.match(text, /Suguan ng mga Mang-aawit/)
  assert.match(text, /OCTOBER 4, 2026/)
  assert.match(text, /OCTOBER 10, 2026/)
  assert.ok(text.includes('ORGANIST'))
  assert.equal((text.match(/\/MediaBox/g) ?? []).length, 2)
  const docx = await createPnkSuguanDocxBlob(suguan, members)
  assert.ok(docx.size > 0)
})

test('Suguan History tag shows Midweek or Weekend only for AWS Choir Suguan', async () => {
  const { awsCoverageTag } = await import('./suguanUtils.ts')
  const base = makePnkSuguan({ choir: undefined })
  assert.equal(
    awsCoverageTag({ ...base, coverage: { template: 'midweek-2w', startDate: '2026-10-21' } }),
    'Midweek',
  )
  assert.equal(
    awsCoverageTag({ ...base, coverage: { template: 'weekend-2w', startDate: '2026-10-24' } }),
    'Weekend',
  )
  assert.equal(
    awsCoverageTag({ ...base, coverage: { template: 'one-week', startDate: '2026-10-22' } }),
    '',
  )
  assert.equal(
    awsCoverageTag({ ...base, choir: 'pnk', coverage: { template: 'midweek-2w', startDate: '2026-10-21' } }),
    '',
  )
  assert.equal(awsCoverageTag({ ...base, extraOccasion: {} as never }), '')
})
