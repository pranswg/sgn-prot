import { nanoid } from 'nanoid'
import type { KoroCell, KoroDocument, KoroRow, KoroTable } from '@/core/types/koro'
import type { Member } from '@/core/types/member'
import type { VoicePosition } from '@/core/types/suguan'
import type {
  Suguan,
  SuguanAssignment,
  SuguanDocFormat,
} from '@/core/types/suguan'
import { todayPHT, weekdayOf } from '@/lib/phDate'
import { normalizeDocFormat } from '@/lib/suguanUtils'

export const KORO_DEFAULT_COLUMNS = 15

/**
 * New tables seat singers three tiers, back to front: the 3rd (highest) row 10,
 * the 2nd row 10, and the 1st (front) row 14.
 */
export const KORO_DEFAULT_ROW_COLUMNS: number[] = [10, 10, 14]
const FILIPINO_WEEKDAYS = [
  'LINGGO',
  'LUNES',
  'MARTES',
  'MIYERKULES',
  'HUWEBES',
  'BIYERNES',
  'SABADO',
]

export function koroDayLabel(date: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return ''
  return FILIPINO_WEEKDAYS[weekdayOf(date)] ?? ''
}

/**
 * The printed service time for a Koro table. A table's `time` is a 24-hour
 * `HH:MM` chosen with the native time picker, but the sheet keeps the choir's
 * compact 12-hour style (`6:00AM`). A value that is not `HH:MM` — a legacy
 * string saved before the picker — is uppercased and printed as typed.
 */
export function formatKoroTime(time: string): string {
  const trimmed = time.trim()
  const match = /^(\d{1,2}):(\d{2})$/.exec(trimmed)
  if (!match) return trimmed.toUpperCase()
  const hour = Number(match[1]) % 24
  const period = hour >= 12 ? 'PM' : 'AM'
  const hour12 = hour % 12 === 0 ? 12 : hour % 12
  return `${hour12}:${match[2]}${period}`
}

export const KORO_VOICE_COLORS: Record<string, string> = {
  // Matched to the choir's reference sheet: S1 light yellow, S2 white,
  // alto light green, tenor a light orange-peach, bass light blue.
  'soprano-1': '#ffe699',
  'soprano-2': '#ffffff',
  alto: '#a9d08e',
  tenor: '#f8cbad',
  bass: '#bdd7ee',
}

/** The golden yellow-orange a reserved seat (e.g. the organ) prints in. */
export const KORO_ORGAN_COLOR = '#ffc000'

const EXTRA_VOICE_COLORS = ['#d9eaf7', '#e4dfec', '#f4cccc', '#d9ead3']

/**
 * Standard voices also resolve by name, so a Soprano 2 saved under a generated
 * or legacy id still gets the white seat the reference sheet calls for.
 */
const VOICE_KEY_BY_NAME: Record<string, keyof typeof KORO_VOICE_COLORS> = {
  'soprano 1': 'soprano-1',
  'soprano i': 'soprano-1',
  s1: 'soprano-1',
  'soprano 2': 'soprano-2',
  'soprano ii': 'soprano-2',
  s2: 'soprano-2',
  alto: 'alto',
  tenor: 'tenor',
  bass: 'bass',
}

export function koroVoiceColor(
  voicePosition: string,
  voices: VoicePosition[] = [],
): string {
  const knownColor = KORO_VOICE_COLORS[voicePosition]
  if (knownColor) return knownColor
  const entry = voices.find((voice) => voice.id === voicePosition)
  if (entry) {
    const key = VOICE_KEY_BY_NAME[entry.name.trim().toLowerCase().replace(/\s+/g, ' ')]
    if (key) return KORO_VOICE_COLORS[key]
  }
  const index = voices.findIndex((voice) => voice.id === voicePosition)
  return index < 0 ? '#ffffff' : EXTRA_VOICE_COLORS[index % EXTRA_VOICE_COLORS.length]
}

export function createKoroCell(): KoroCell {
  return { memberId: null, firstName: '', voicePosition: '' }
}

export function createKoroRow(columns = KORO_DEFAULT_COLUMNS): KoroRow {
  return {
    id: nanoid(),
    cells: Array.from({ length: columns }, createKoroCell),
  }
}

export interface KoroTableMeta {
  date?: string
  time?: string
}

export function createKoroTable(
  title = 'PRINCIPAL CHOIR GROUP',
  rowColumns: number[] = KORO_DEFAULT_ROW_COLUMNS,
  meta: KoroTableMeta = {},
): KoroTable {
  return {
    id: nanoid(),
    title,
    date: meta.date ?? '',
    time: meta.time ?? '',
    // organistMemberId stays unset here: exports fall back to the legacy
    // document-level organist until the table gets its own (possibly '').
    rows: rowColumns.map((count) => createKoroRow(count)),
  }
}

/**
 * Table transforms. The maker's grid only ever adds or removes a seat or a
 * tier, so these keep that arithmetic in one testable place instead of three
 * nested `map`s in the page.
 */
export function addKoroSeat(table: KoroTable, rowId: string): KoroTable {
  return {
    ...table,
    rows: table.rows.map((row) =>
      row.id === rowId ? { ...row, cells: [...row.cells, createKoroCell()] } : row,
    ),
  }
}

export function removeKoroSeat(table: KoroTable, rowId: string): KoroTable {
  return {
    ...table,
    rows: table.rows.map((row) =>
      row.id === rowId && row.cells.length > 1
        ? { ...row, cells: row.cells.slice(0, -1) }
        : row,
    ),
  }
}

export function removeKoroRow(table: KoroTable, rowId: string): KoroTable {
  if (table.rows.length <= 1) return table
  return { ...table, rows: table.rows.filter((row) => row.id !== rowId) }
}

/** A deep copy under a new id, for repeating a past formation. */
export function duplicateKoroDocument(document: KoroDocument): KoroDocument {
  const now = new Date().toISOString()
  return {
    ...document,
    id: nanoid(),
    title: `${document.title.trim() || 'Special Occasion Koro'} (copy)`,
    tables: document.tables.map((table) => ({
      ...table,
      id: nanoid(),
      rows: table.rows.map((row) => ({
        ...row,
        id: nanoid(),
        cells: row.cells.map((cell) => ({ ...cell })),
      })),
    })),
    createdAt: now,
    updatedAt: now,
  }
}

/**
 * A deep copy of one table under fresh ids, keeping its formation and every
 * seated member. The title gains a `(copy)` marker so the two are distinguish-
 * able. Useful for repeating a proven arrangement into a second group.
 */
export function duplicateKoroTable(table: KoroTable): KoroTable {
  return {
    ...table,
    id: nanoid(),
    title: `${table.title.trim() || 'Choir Group'} (copy)`,
    rows: table.rows.map((row) => ({
      ...row,
      id: nanoid(),
      cells: row.cells.map((cell) => ({ ...cell })),
    })),
  }
}

export interface KoroSeatRef {
  rowIndex: number
  columnIndex: number
}

/** A seat named by the table it lives in, so a move can cross tables. */
export interface KoroSeatLocation extends KoroSeatRef {
  tableId: string
}

/**
 * Exchange two seats' occupants, within one table or across two. Dropping onto
 * an empty seat moves the member there and frees the source seat; dropping onto
 * a filled seat trades the two singers. Returns a new tables array; the source
 * is left untouched when either seat is missing or the two are the same.
 */
export function moveKoroSeat(
  tables: readonly KoroTable[],
  from: KoroSeatLocation,
  to: KoroSeatLocation,
): KoroTable[] {
  if (
    from.tableId === to.tableId &&
    from.rowIndex === to.rowIndex &&
    from.columnIndex === to.columnIndex
  ) {
    return tables.map((table) => table)
  }
  const sourceIndex = tables.findIndex((table) => table.id === from.tableId)
  const targetIndex = tables.findIndex((table) => table.id === to.tableId)
  if (sourceIndex < 0 || targetIndex < 0) return tables.map((table) => table)
  const next = tables.map((table) => ({
    ...table,
    rows: table.rows.map((row) => ({ ...row, cells: [...row.cells] })),
  }))
  const source = next[sourceIndex]
  const target = next[targetIndex]
  const fromCell = source.rows[from.rowIndex]?.cells[from.columnIndex]
  const toCell = target.rows[to.rowIndex]?.cells[to.columnIndex]
  if (!fromCell || !toCell) return tables.map((table) => table)
  source.rows[from.rowIndex].cells[from.columnIndex] = toCell
  target.rows[to.rowIndex].cells[to.columnIndex] = fromCell
  return next
}

/** Exchange two seats' occupants; their voice arrangement travels with them. */
export function swapKoroSeats(
  table: KoroTable,
  left: KoroSeatRef,
  right: KoroSeatRef,
): KoroTable {
  const rows = table.rows.map((row) => ({ ...row, cells: [...row.cells] }))
  const first = rows[left.rowIndex]?.cells?.[left.columnIndex]
  const second = rows[right.rowIndex]?.cells?.[right.columnIndex]
  if (!first || !second) return table
  rows[left.rowIndex].cells[left.columnIndex] = second
  rows[right.rowIndex].cells[right.columnIndex] = first
  return { ...table, rows }
}

/**
 * One seat-able person in the Koro pool. Both `Member` and `Trainee` satisfy
 * this shape, and every Koro surface — grid, pickers, exports — reads only
 * these fields, so trainees can be arranged next to members without faking
 * membership data they do not have.
 */
export type KoroRosterEntry = Pick<
  Member,
  'id' | 'firstName' | 'lastName' | 'gender' | 'voicePosition'
> & {
  /** Present only on real members; the organist check reads it when it exists. */
  membershipType?: Member['membershipType']
}

/**
 * Seat candidates left to right, row by row, into the empty seats only. Anyone
 * already placed anywhere in the document is skipped, so a fill can never seat
 * the same singer twice.
 */
export function fillKoroTable(
  table: KoroTable,
  candidates: readonly KoroRosterEntry[],
  placedIds: Set<string>,
): KoroTable {
  const taken = new Set(placedIds)
  const queue = candidates.filter((member) => !taken.has(member.id))
  let next = 0
  const rows = table.rows.map((row) => ({
    ...row,
    cells: row.cells.map((cell) => {
      // A labelled seat (e.g. "Organ") is reserved, never filled by a member.
      if (cell.label && cell.label.trim()) return cell
      if (cell.memberId && cell.firstName.trim()) return cell
      const member = queue[next]
      if (!member) return cell
      next += 1
      taken.add(member.id)
      return {
        memberId: member.id,
        firstName: member.firstName,
        voicePosition: member.voicePosition,
      }
    }),
  }))
  return { ...table, rows }
}

/** Fill every table in the document in reading order, without double-booking. */
export function fillKoroDocument(
  document: KoroDocument,
  candidates: readonly KoroRosterEntry[],
): KoroDocument {
  const placed = new Set<string>()
  for (const table of document.tables) {
    for (const row of table.rows) {
      for (const cell of row.cells) {
        if (cell.memberId && cell.firstName.trim()) placed.add(cell.memberId)
      }
    }
  }
  const tables = document.tables.map((table) => {
    const filled = fillKoroTable(table, candidates, placed)
    for (const row of filled.rows) {
      for (const cell of row.cells) {
        if (cell.memberId && cell.firstName.trim()) placed.add(cell.memberId)
      }
    }
    return filled
  })
  return { ...document, tables }
}

/** New tiers match the widest existing tier, so a table keeps its formation. */
export function addKoroRow(table: KoroTable): KoroTable {
  const columns = Math.max(
    KORO_DEFAULT_COLUMNS,
    ...table.rows.map((row) => row.cells.length),
  )
  return { ...table, rows: [...table.rows, createKoroRow(columns)] }
}

/**
 * Backfill the per-table service fields on a document loaded from storage.
 * Documents persisted before every table owned its own date and time — and the
 * whole JSONB rows hydrated from Supabase — can carry tables with `date`/`time`
 * absent, so the exports would read `undefined`. Falling back to the
 * document-level fields keeps every table printable.
 */
export function normalizeKoroDocument(document: KoroDocument): KoroDocument {
  const tables = document.tables.map((table) => {
    const loose = table as KoroTable & { date?: string; time?: string }
    const normalized: KoroTable = {
      ...loose,
      date: loose.date ?? document.date ?? '',
      time: loose.time ?? document.serviceTime ?? '',
    }
    // Legacy documents only carried a document-level organist; seed it into
    // every table that predates the per-table field so their exports keep
    // printing the same Organista section. Tables with no organist anywhere
    // stay field-less, and an explicitly cleared '' is preserved.
    const organistMemberId =
      loose.organistMemberId ??
      (document.organistMemberId?.trim() ? document.organistMemberId : undefined)
    if (organistMemberId !== undefined) {
      normalized.organistMemberId = organistMemberId
    }
    return normalized
  })
  return { ...document, tables }
}

/**
 * The format both Koro exports printed with before document setup existed:
 * Legal landscape for the wide seating chart, Legal portrait for the Suguan
 * sheet, each with its historical uniform margins. New documents start here;
 * legacy ones (no stored format) resolve to the same via the helpers below,
 * with the font size taken from the legacy `exportFontSize`.
 */
const KORO_SEATING_DOC_FORMAT: SuguanDocFormat = {
  paperSize: 'legal',
  orientation: 'landscape',
  margins: 'custom',
  customMarginTopMm: 12,
  customMarginBottomMm: 12,
  customMarginLeftMm: 12,
  customMarginRightMm: 12,
  scaling: 'auto',
  fontSize: 'large',
  tableSpacingBeforePt: 0,
  tableSpacingAfterPt: 0,
}

const KORO_SUGUAN_DOC_FORMAT: SuguanDocFormat = {
  paperSize: 'legal',
  orientation: 'portrait',
  margins: 'custom',
  customMarginTopMm: 10,
  customMarginBottomMm: 10,
  customMarginLeftMm: 10,
  customMarginRightMm: 10,
  scaling: 'auto',
  fontSize: 'large',
  tableSpacingBeforePt: 0,
  tableSpacingAfterPt: 0,
}

/** The seating-chart export format: the saved one, or the legacy default. */
export function koroSeatingDocFormat(document: KoroDocument): SuguanDocFormat {
  return normalizeDocFormat(
    document.seatingDocFormat ?? {
      ...KORO_SEATING_DOC_FORMAT,
      fontSize: document.exportFontSize ?? 'large',
    },
  )
}

/** The Suguan-sheet export format: the saved one, or the legacy default. */
export function koroSuguanDocFormat(document: KoroDocument): SuguanDocFormat {
  return normalizeDocFormat(
    document.suguanDocFormat ?? {
      ...KORO_SUGUAN_DOC_FORMAT,
      fontSize: document.exportFontSize ?? 'large',
    },
  )
}

export function createKoroDocument(): KoroDocument {
  const now = new Date().toISOString()
  const date = todayPHT()
  return {
    id: nanoid(),
    title: '',
    date,
    serviceDay: koroDayLabel(date),
    serviceTime: '06:00',
    organistMemberId: '',
    destinadoName: '',
    exportFontSize: 'large',
    seatingDocFormat: { ...KORO_SEATING_DOC_FORMAT },
    suguanDocFormat: { ...KORO_SUGUAN_DOC_FORMAT },
    group: 'mixed',
    tables: [createKoroTable('PRINCIPAL CHOIR GROUP', KORO_DEFAULT_ROW_COLUMNS, { date, time: '06:00' })],
    createdAt: now,
    updatedAt: now,
  }
}

function koroMemberName(
  member: KoroRosterEntry | undefined,
  cell: KoroCell,
): string {
  if (member) {
    const last = member.lastName.trim()
    const first = member.firstName.trim()
    if (last) return `${last}, ${first}`
    if (first) return first
  }
  return cell.firstName.trim()
}

export function assignmentsFromKoro(
  document: KoroDocument,
  members: readonly KoroRosterEntry[],
): SuguanAssignment[] {
  const memberById = new Map(members.map((member) => [member.id, member]))
  const assignedAt = new Date().toISOString()
  return document.tables.flatMap((table) =>
    table.rows.flatMap((row) =>
      row.cells.flatMap((cell) => {
        if (!cell.memberId || !cell.firstName.trim()) return []
        const member = memberById.get(cell.memberId)
        return [{
          memberId: cell.memberId,
          memberName: koroMemberName(member, cell),
          voicePosition: cell.voicePosition || member?.voicePosition || '',
          assignedAt,
        }]
      }),
    ),
  )
}

export interface KoroSuguanVoiceSection {
  voicePosition: string
  label: string
  members: string[]
}

function collectNamesByVoice(
  tables: readonly KoroTable[],
  members: readonly KoroRosterEntry[],
): Map<string, string[]> {
  const memberById = new Map(members.map((member) => [member.id, member]))
  const namesByVoice = new Map<string, string[]>()
  for (const table of tables) {
    for (const row of table.rows) {
      for (const cell of row.cells) {
        if (!cell.memberId || !cell.firstName.trim()) continue
        const voicePosition =
          cell.voicePosition || memberById.get(cell.memberId)?.voicePosition || ''
        if (!voicePosition) continue
        const names = namesByVoice.get(voicePosition) ?? []
        names.push(koroMemberName(memberById.get(cell.memberId), cell))
        namesByVoice.set(voicePosition, names)
      }
    }
  }
  return namesByVoice
}

function orderSections(
  namesByVoice: Map<string, string[]>,
  voices: VoicePosition[],
): KoroSuguanVoiceSection[] {
  const isSoprano = (voice: VoicePosition) =>
    /soprano/i.test(`${voice.id} ${voice.name}`)
  const sopranoVoices = voices.filter(isSoprano)
  const sopranoMembers = sopranoVoices.flatMap(
    (voice) => namesByVoice.get(voice.id) ?? [],
  )
  const sections: KoroSuguanVoiceSection[] = [
    ...(sopranoMembers.length > 0
      ? [{
          voicePosition: 'soprano',
          label: 'SOPRANO',
          members: sopranoMembers,
        }]
      : []),
    ...voices
      .filter((voice) => !isSoprano(voice))
      .map((voice) => ({
        voicePosition: voice.id,
        label: voice.name.toUpperCase(),
        members: namesByVoice.get(voice.id) ?? [],
      }))
      .filter((section) => section.members.length > 0),
  ]
  const order = (label: string) =>
    ({ SOPRANO: 0, ALTO: 1, BASS: 2, TENOR: 3 })[label] ?? 4
  return sections.sort(
    (left, right) => order(left.label) - order(right.label),
  )
}

/** The voice sections for one table, so the Suguan sheet can print per table. */
export function buildKoroTableVoiceSections(
  table: KoroTable,
  members: readonly KoroRosterEntry[],
  voices: VoicePosition[],
): KoroSuguanVoiceSection[] {
  return orderSections(collectNamesByVoice([table], members), voices)
}

export function buildKoroSuguanVoiceSections(
  document: KoroDocument,
  members: readonly KoroRosterEntry[],
  voices: VoicePosition[],
): KoroSuguanVoiceSection[] {
  return orderSections(
    collectNamesByVoice(document.tables, members),
    voices,
  )
}

export function balanceKoroVoiceSections(
  sections: KoroSuguanVoiceSection[],
): [KoroSuguanVoiceSection[], KoroSuguanVoiceSection[]] {
  const columns: [KoroSuguanVoiceSection[], KoroSuguanVoiceSection[]] = [[], []]
  const heights = [0, 0]
  for (const section of sections) {
    const column = heights[0] <= heights[1] ? 0 : 1
    columns[column].push(section)
    heights[column] += section.members.length + 1
  }
  return columns
}

export function suguanFromKoro(
  document: KoroDocument,
  members: readonly KoroRosterEntry[],
): Suguan {
  const membersById = new Map(members.map((member) => [member.id, member]))
  const now = new Date().toISOString()
  const schedules = document.tables.map((table) => ({
    id: table.id,
    scheduleLabel: table.title.trim() || 'KORO',
    scheduleDay: '',
    scheduleTime: '',
    assignments: table.rows.flatMap((row) =>
      row.cells.flatMap((cell) => {
        if (!cell.memberId || !cell.firstName.trim()) return []
        const member = membersById.get(cell.memberId)
        return [{
          memberId: cell.memberId,
          memberName: koroMemberName(member, cell),
          voicePosition: cell.voicePosition || member?.voicePosition || '',
          assignedAt: now,
        }]
      }),
    ),
  }))
  const assignments = schedules.flatMap((schedule) => schedule.assignments)
  return {
    id: document.id,
    date: document.date,
    time: '',
    serviceTypeId: 'special-occasion',
    group: document.group,
    docFormat: {
      paperSize: 'legal',
      orientation: 'portrait',
      margins: 'normal',
      scaling: 'auto',
      fontSize: 'normal',
    },
    events: [{ id: nanoid(), type: 'pagtupad', date: document.date }],
    schedules,
    voiceCapacities: {},
    assignments,
    dutyRoles: [],
    createdAt: document.createdAt,
    updatedAt: now,
  }
}
