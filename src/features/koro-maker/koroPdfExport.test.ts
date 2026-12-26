import assert from 'node:assert/strict'
import test from 'node:test'
import type { KoroDocument } from '@/core/types/koro'
import type { Member } from '@/core/types/member'
import type { VoicePosition } from '@/core/types/suguan'
import { createKoroDocument } from '@/lib/koro'
import { exportKoroAsSuguanPdf } from './koroPdfExport.ts'

const voices: VoicePosition[] = [
  { id: 'soprano-1', name: 'Soprano 1', shortName: 'S1', gender: 'female' },
  { id: 'soprano-2', name: 'Soprano 2', shortName: 'S2', gender: 'female' },
]

const members: Member[] = [
  {
    id: 'soprano-1-member',
    firstName: 'Kim',
    lastName: 'Arancillo',
    gender: 'female',
    voicePosition: 'soprano-1',
    membershipType: 'regular',
    isActive: true,
    dateAdded: '2026-01-01',
    positions: [],
  },
  {
    id: 'soprano-2-member',
    firstName: 'Silvanny',
    lastName: 'Biolango',
    gender: 'female',
    voicePosition: 'soprano-2',
    membershipType: 'regular',
    isActive: true,
    dateAdded: '2026-01-01',
    positions: [],
  },
  {
    id: 'organist-1',
    firstName: 'Francis',
    lastName: 'Garcia',
    gender: 'male',
    voicePosition: 'tenor',
    membershipType: 'organista',
    isActive: true,
    dateAdded: '2026-01-01',
    positions: [],
  },
]

function documentWithSopranoMembers(): KoroDocument {
  const document = createKoroDocument()
  document.title = 'Thanksgiving'
  document.date = '2026-12-19'
  document.tables[0].rows[0].cells[0] = {
    memberId: members[0].id,
    firstName: members[0].firstName,
    voicePosition: members[0].voicePosition,
  }
  document.tables[0].rows[0].cells[1] = {
    memberId: members[1].id,
    firstName: members[1].firstName,
    voicePosition: members[1].voicePosition,
  }
  return document
}

test('Suguan PDF preview keeps combined soprano heading and last-name-first names', async () => {
  const pdf = await exportKoroAsSuguanPdf(
    documentWithSopranoMembers(),
    members,
    voices,
    'preview',
  )

  assert.ok(pdf instanceof Blob)
  assert.equal(pdf.type, 'application/pdf')
  const pdfContent = await pdf.text()
  assert.match(pdfContent, /\(SOPRANO\)/)
  assert.match(pdfContent, /\(Arancillo, Kim\)/)
  assert.match(pdfContent, /\(Biolango, Silvanny\)/)
  assert.doesNotMatch(pdfContent, /\(SOPRANO 1\)|\(SOPRANO 2\)/)
  assert.doesNotMatch(pdfContent, /0(?:\.0*)?\s+0(?:\.0*)?\s+0(?:\.0*)?\s+rg/)
})

test("Suguan PDF prints the Organista section only on tables that have an organist", async () => {
  const document = documentWithSopranoMembers()
  document.tables[0].organistMemberId = 'organist-1'
  document.tables.push({
    ...document.tables[0],
    id: 'second-table',
    organistMemberId: '',
  })
  const pdf = await exportKoroAsSuguanPdf(document, members, voices, 'preview')
  assert.ok(pdf instanceof Blob)
  const pdfContent = await pdf.text()
  assert.equal(pdfContent.split('ORGANISTA').length - 1, 1)
  assert.match(pdfContent, /\(Garcia, Francis\)/)
})

test('Suguan PDF honours the saved document format (A4 portrait)', async () => {
  const document = documentWithSopranoMembers()
  document.suguanDocFormat = {
    paperSize: 'a4',
    orientation: 'portrait',
    margins: 'narrow',
    scaling: 'auto',
    fontSize: 'normal',
  }
  const pdf = await exportKoroAsSuguanPdf(document, members, voices, 'preview')
  assert.ok(pdf instanceof Blob)
  const text = await pdf.text()
  const mediaBox = text.match(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/)
  assert.ok(mediaBox, 'expected a page MediaBox')
  assert.ok(Number(mediaBox[1]) < Number(mediaBox[2]), 'expected portrait')
  assert.ok(
    Math.abs(Number(mediaBox[1]) - 595.28) < 2,
    'expected A4 width',
  )
})

test('Suguan PDF title header lines do not overlap the date band at small font sizes', async () => {
  const document = documentWithSopranoMembers()
  document.title = 'YETG 2026 Paghahanda'
  document.suguanDocFormat = {
    paperSize: 'legal',
    orientation: 'portrait',
    margins: 'normal',
    scaling: 'auto',
    fontSize: 'small',
  }
  document.tables[0].title = 'GROUP 1'
  document.tables[0].date = '2026-12-16'
  document.tables[0].time = '19:00'
  const pdf = await exportKoroAsSuguanPdf(document, members, voices, 'preview')
  assert.ok(pdf instanceof Blob)
  const text = await pdf.text()
  // jsPDF emits absolute text positions (`x y Td (text) Tj`, PDF points with
  // the origin at the bottom-left): a higher y is higher on the page.
  const yOf = (needle: string) => {
    const match = text.match(
      new RegExp(`[\\d.]+ ([\\d.]+) Td\\s*\\(${needle}`),
    )
    assert.ok(match, `expected a positioned text run for ${needle}`)
    return Number(match[1])
  }
  const suguanY = yOf('SUGUAN NG MGA')
  const occasionY = yOf('YETG 2026')
  const groupY = yOf('GROUP 1')
  const petsaY = yOf('PETSA:')
  assert.ok(suguanY > occasionY, 'occasion title below the Suguan line')
  assert.ok(occasionY > groupY, 'choir title below the occasion line')
  assert.ok(groupY > petsaY, 'choir title must stay above the date band')
})

test('Suguan PDF prints the Pangulong and Destinado names above their signature lines', async () => {
  const pdf = await exportKoroAsSuguanPdf(
    documentWithSopranoMembers(),
    members,
    voices,
    'preview',
    undefined,
    { pmName: 'Juan Dela Cruz', destinadoName: 'Maria Clara Santos' },
  )
  assert.ok(pdf instanceof Blob)
  const pdfContent = await pdf.text()
  assert.match(pdfContent, /\(Juan Dela Cruz\)/)
  assert.match(pdfContent, /\(Maria Clara Santos\)/)
  assert.match(pdfContent, /PANGULONG MANG-AAWIT/)
  assert.match(pdfContent, /DESTINADO/)
})

test('a long occasion title wraps above the choir title instead of overlapping it', async () => {
  const document = documentWithSopranoMembers()
  document.title =
    'YETG 2026 Annual Thanksgiving and Praise Celebration Paghahanda'
  document.suguanDocFormat = {
    paperSize: 'legal',
    orientation: 'portrait',
    margins: 'normal',
    scaling: 'auto',
    fontSize: 'small',
  }
  document.tables[0].title = 'GROUP 1'
  document.tables[0].date = '2026-12-16'
  document.tables[0].time = '19:00'
  const pdf = await exportKoroAsSuguanPdf(document, members, voices, 'preview')
  assert.ok(pdf instanceof Blob)
  const text = await pdf.text()
  const yOf = (needle: string) => {
    const match = text.match(
      new RegExp(`[\\d.]+ ([\\d.]+) Td\\s*\\(${needle}`),
    )
    assert.ok(match, `expected a positioned text run for ${needle}`)
    return Number(match[1])
  }
  const occasionY = yOf('YETG 2026')
  const groupY = yOf('GROUP 1')
  const petsaY = yOf('PETSA:')
  assert.ok(occasionY > groupY, 'choir title stays below the occasion title')
  assert.ok(groupY > petsaY, 'choir title must stay above the date band')
  // The gap between the occasion title and the choir title is at least one
  // wrapped line's height, so the two never overlap.
  assert.ok(occasionY - groupY > 4, 'title lines have room between them')
})
