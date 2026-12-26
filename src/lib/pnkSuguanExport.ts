/**
 * PNK Choir Suguan sheet geometry.
 *
 * The PNK sheet mirrors a Choir Suguan (one Suguan record, schedule rosters,
 * organists, signatories) but prints its roster as two panels side by side —
 * Girls on the left and Boys on the right — instead of the AWS voice table.
 * This module is the single source of truth for that layout, so the on-screen
 * preview, the PDF, the Word document and the spreadsheet all read the same
 * numbers (the same rule the AWS sheet follows in `suguanExport.ts`).
 */
import type {
  ExtraOccasionOrganistaAssignment,
  ExtraOccasionOrganistaRole,
  Suguan,
  SuguanDocFormat,
} from '@/core/types/suguan'
import type { Choir, ChoirPosition, Gender } from '@/core/types/member'
import { formatTime } from '@/lib/format'
import {
  docMarginsMm,
  docPaperDimensionsMm,
  normalizeDocFormat,
  resolveFontSizePreset,
  resolveSignatureNames,
} from '@/lib/suguanUtils'
import { formatDateKeyLongDate, formatWeekday, isDateKey } from '@/lib/phDate'
import { useSettingsStore } from '@/store/settingsStore'

export const PNK_SHEET_TITLE = 'PNK Choir Suguan'
export const PNK_ORGANIST_LABEL = 'ORGANIST'

export const PNK_TITLE_FONT_SIZE_PT = 14
export const PNK_META_FONT_SIZE_PT = 10
export const PNK_HEADER_FONT_SIZE_PT = 10
export const PNK_SECTION_FONT_SIZE_PT = 10
export const PNK_SIG_NAME_FONT_SIZE_PT = 11
export const PNK_SIG_ROLE_FONT_SIZE_PT = 9

/** Column headers, left to right: Girls panel then Boys panel. */
export const PNK_COLUMN_HEADERS = [
  'Blg.',
  'Girls',
  'Lagda ng Pagtanggap',
  'Blg.',
  'Boys',
  'Lagda ng Pagtanggap',
] as const

/** Relative widths of the six columns: no | name | signature, twice. */
export const PNK_COLUMN_WEIGHTS = [7, 24, 19, 7, 24, 19] as const

/** The 2x2 signature grid, in reading order: top-left, top-right, bottom-left, bottom-right. */
export const PNK_SIGNATURE_ROLES = [
  'OIC PNK Mang-aawit',
  'Pangulong Mang-aawit',
  '',
  'Destinado ng Lokal',
] as const

/** Points to millimetres; same conversion every sheet renderer uses. */
export const PT_TO_MM = 25.4 / 72

/** Body rows of clear space kept above the signature grid. */
const SIG_GAP_ROWS = 2.5

/** Tightest row compaction allowed to keep a one-page roster and its signatures together. */
export const PNK_MIN_ONE_PAGE_ROW_SCALE = 0.8

const FLOW_EPSILON_MM = 1e-6

export interface PnkSheetMember {
  id: string
  firstName: string
  lastName: string
  gender?: Gender
  choir?: Choir
  isActive?: boolean
  positions?: ChoirPosition[]
  assignedDutyRoleIds?: string[]
}

export interface PnkRosterRow {
  girlsNo: number | null
  girlsName: string
  boysNo: number | null
  boysName: string
}

export interface PnkScheduleSection {
  sectionId: string
  label: string
  rows: PnkRosterRow[]
}

export interface PnkOrganistRow {
  no: number
  name: string
}

export interface PnkSignatureNames {
  oicName: string
  pmName: string
  destinadoName: string
}

export interface PnkSignatureGeometry {
  gapMm: number
  nameRowMm: number
  roleRowMm: number
  /** Height of one signature row (name row + role row). */
  gridRowHMm: number
  /** `gapMm + 2 * gridRowHMm`. */
  totalMm: number
  tableWidthMm: number
  columnWidthMm: number
  leftCenterMm: number
  rightCenterMm: number
  nameCenterMm: number
  roleCenterMm: number
}

export type PnkPageBlock =
  | { kind: 'section-label'; sectionIndex: number }
  | { kind: 'roster-row'; sectionIndex: number; rowIndex: number }
  | { kind: 'organist-label' }
  | { kind: 'organist-row'; rowIndex: number }
  | { kind: 'sig-gap' }
  | { kind: 'sig-grid' }

export interface PnkSheetLayout {
  fmt: SuguanDocFormat
  paperWidthMm: number
  paperHeightMm: number
  margins: { top: number; bottom: number; left: number; right: number }
  fs: ReturnType<typeof resolveFontSizePreset>
  title: string
  metaLine: string
  nameFontSizePt: number
  colWidthsMm: number[]
  tableWidthMm: number
  titleRowH: number
  metaRowH: number
  headerRowH: number
  sectionLabelRowH: number
  bodyRowH: number
  topBlockH: number
  usableTableH: number
  sections: PnkScheduleSection[]
  organistRows: PnkOrganistRow[]
  assignedCount: number
  rowCount: number
  signatures: PnkSignatureNames
  sig: PnkSignatureGeometry
  scale: number
  pages: PnkPageBlock[][]
  pageCount: number
  rowsPerPage: number
}

function displayNameFor(
  member: PnkSheetMember | undefined,
  fallback: string,
): string {
  if (member) {
    const last = member.lastName.trim()
    const first = member.firstName.trim()
    if (last) return first ? `${last}, ${first}` : last
    if (first) return first
  }
  const parts = fallback.split(' ').filter(Boolean)
  if (parts.length <= 1) return fallback
  return `${parts.slice(1).join(' ')}, ${parts[0]}`
}

/**
 * The two-panel roster, one section per schedule (or one fallback section for
 * a record without schedules). Girls and Boys are numbered independently from
 * 1 and the shorter panel is padded with blank rows so the two stay aligned.
 */
export function buildPnkSections(
  suguan: Suguan,
  members: PnkSheetMember[],
): PnkScheduleSection[] {
  const memberById = new Map(members.map((member) => [member.id, member]))
  const nameOf = (assignment: Suguan['assignments'][number]) =>
    assignment.displayName ??
    displayNameFor(
      memberById.get(assignment.memberId),
      assignment.memberName,
    )
  const genderOf = (assignment: Suguan['assignments'][number]) =>
    memberById.get(assignment.memberId)?.gender
  const byName = (
    a: Suguan['assignments'][number],
    b: Suguan['assignments'][number],
  ) =>
    nameOf(a).localeCompare(nameOf(b), undefined, { sensitivity: 'base' })

  const buildRows = (assignments: Suguan['assignments']): PnkRosterRow[] => {
    const girls = assignments
      .filter((assignment) => genderOf(assignment) !== 'male')
      .sort(byName)
    const boys = assignments
      .filter((assignment) => genderOf(assignment) === 'male')
      .sort(byName)
    return Array.from({ length: Math.max(girls.length, boys.length) }, (_, i) => ({
      girlsNo: i < girls.length ? i + 1 : null,
      girlsName: i < girls.length ? nameOf(girls[i]) : '',
      boysNo: i < boys.length ? i + 1 : null,
      boysName: i < boys.length ? nameOf(boys[i]) : '',
    }))
  }

  const schedules =
    Array.isArray(suguan.schedules) && suguan.schedules.length > 0
      ? suguan.schedules
      : []
  if (schedules.length > 0) {
    return schedules.map((section) => ({
      sectionId: section.id,
      label: section.scheduleLabel || 'SUGUAN',
      rows: buildRows(
        Array.isArray(section.assignments) ? section.assignments : [],
      ),
    }))
  }
  return [
    {
      sectionId: 'single',
      label: PNK_SHEET_TITLE,
      rows: buildRows(suguan.assignments ?? []),
    },
  ]
}

/** Organista then Reserbang Organista, de-duplicated across schedules. */
export function buildPnkOrganistRows(
  suguan: Suguan,
  members: PnkSheetMember[],
): PnkOrganistRow[] {
  const memberById = new Map(members.map((member) => [member.id, member]))
  const entries: ExtraOccasionOrganistaAssignment[] = Object.values(
    suguan.organistaAssignments ?? {},
  ).flat()
  const roleOrder: ExtraOccasionOrganistaRole[] = ['organista', 'reserve']
  const seen = new Set<string>()
  const ordered: string[] = []
  for (const role of roleOrder) {
    for (const entry of entries) {
      if (entry.role === role && !seen.has(entry.memberId)) {
        seen.add(entry.memberId)
        ordered.push(entry.memberId)
      }
    }
  }
  for (const entry of entries) {
    if (!seen.has(entry.memberId)) {
      seen.add(entry.memberId)
      ordered.push(entry.memberId)
    }
  }
  return ordered
    .filter((memberId) => memberById.has(memberId))
    .map((memberId, i) => ({
      no: i + 1,
      name: displayNameFor(memberById.get(memberId), ''),
    }))
}

/** `PETSA : <date>   <weekday>   ORAS : <time>`, as the PNK sheet heads its table. */
export function pnkMetaLine(
  suguan: Pick<Suguan, 'date' | 'time'>,
): string {
  const date = isDateKey(suguan.date)
    ? formatDateKeyLongDate(suguan.date).toLocaleUpperCase()
    : ''
  const day = isDateKey(suguan.date)
    ? formatWeekday(suguan.date).toLocaleUpperCase()
    : ''
  const time = suguan.time ? formatTime(suguan.time) : ''
  return [`PETSA : ${date || '—'}`, day, `ORAS : ${time || '—'}`]
    .filter(Boolean)
    .join('   ')
}

export function resolvePnkSignatureNames(
  suguan: Pick<Suguan, 'dutyRoles' | 'destinadoName'>,
  members: PnkSheetMember[],
  dutyRoles = useSettingsStore.getState().allDutyRoles(),
): PnkSignatureNames {
  const { pmName } = resolveSignatureNames(suguan, members, dutyRoles)
  const oicName =
    suguan.dutyRoles.find((role) => role.dutyRoleId === 'oic')?.memberName ?? ''
  return {
    oicName,
    pmName,
    destinadoName: (suguan.destinadoName ?? '').trim(),
  }
}

/** The four grid cells, in reading order: top-left, top-right, bottom-left, bottom-right. */
export function pnkSignatureEntries(signatures: PnkSignatureNames): string[] {
  return [
    signatures.oicName,
    signatures.pmName,
    '',
    signatures.destinadoName,
  ]
}

export function computePnkSuguanLayout(
  suguan: Suguan,
  members: PnkSheetMember[],
  docFormat?: SuguanDocFormat | null,
): PnkSheetLayout {
  const fmt = normalizeDocFormat(docFormat)
  const dims = docPaperDimensionsMm(fmt)
  const margins = docMarginsMm(fmt)
  const selectedFs = resolveFontSizePreset(fmt)
  const baseFs = resolveFontSizePreset({ ...fmt, fontSize: 'normal' })

  const sections = buildPnkSections(suguan, members)
  const organistRows = buildPnkOrganistRows(suguan, members)
  const signatures = resolvePnkSignatureNames(suguan, members)

  const rosterNames = sections.flatMap((section) =>
    section.rows.flatMap((row) => [row.girlsName, row.boysName]),
  )
  const assignedCount =
    rosterNames.filter((name) => name.length > 0).length + organistRows.length
  const rowCount =
    sections.reduce((total, section) => total + section.rows.length, 0) +
    organistRows.length
  const hasRows = assignedCount > 0

  const tableWidthMm = dims.width - margins.left - margins.right
  const weightTotal = PNK_COLUMN_WEIGHTS.reduce((a, b) => a + b, 0)
  const colWidthsMm = PNK_COLUMN_WEIGHTS.map(
    (weight) => (weight / weightTotal) * tableWidthMm,
  )

  const spacingMm =
    ((fmt.tableSpacingBeforePt ?? 0) + (fmt.tableSpacingAfterPt ?? 0)) *
    PT_TO_MM

  const titleRowH = PNK_TITLE_FONT_SIZE_PT * 1.3 * PT_TO_MM
  const metaRowH = PNK_META_FONT_SIZE_PT * 1.4 * PT_TO_MM + 1.5
  const headerRowH = (PNK_HEADER_FONT_SIZE_PT * 1.25 * 2 + 4) * PT_TO_MM
  const baseSectionLabelRowH = (PNK_SECTION_FONT_SIZE_PT * 1.4 + 3) * PT_TO_MM
  const nameFontSizePt = selectedFs.bodyFontSize
  const baseBodyRowH =
    Math.max(baseFs.rowHeight * PT_TO_MM, nameFontSizePt * PT_TO_MM * 1.6) +
    spacingMm

  const nameRowMm = PNK_SIG_NAME_FONT_SIZE_PT * 1.9 * PT_TO_MM
  const roleRowMm = PNK_SIG_ROLE_FONT_SIZE_PT * 1.9 * PT_TO_MM
  const gapMm = hasRows
    ? Math.max(baseBodyRowH * SIG_GAP_ROWS, nameRowMm * 0.75)
    : 0
  const gridRowHMm = nameRowMm + roleRowMm
  const sig: PnkSignatureGeometry = {
    gapMm,
    nameRowMm,
    roleRowMm,
    gridRowHMm,
    totalMm: gapMm + gridRowHMm * 2,
    tableWidthMm,
    columnWidthMm: tableWidthMm / 2,
    leftCenterMm: tableWidthMm * 0.25,
    rightCenterMm: tableWidthMm * 0.75,
    nameCenterMm: nameRowMm / 2,
    roleCenterMm: roleRowMm / 2,
  }

  const topBlockH = titleRowH + metaRowH + headerRowH
  const usableTableH = Math.max(
    0,
    dims.height - margins.top - margins.bottom - topBlockH,
  )
  const continuationTopH = headerRowH
  const continuationTableH = Math.max(
    0,
    dims.height - margins.top - margins.bottom - continuationTopH,
  )

  // A roster that fits one page without signatures must not spill to a second
  // page only for the signature grid. Tighten rows, never the text.
  const rawContentH =
    sections.reduce(
      (total, section) =>
        total + baseSectionLabelRowH + section.rows.length * baseBodyRowH,
      0,
    ) +
    (organistRows.length > 0
      ? baseSectionLabelRowH + organistRows.length * baseBodyRowH
      : 0)
  let sectionLabelRowH = baseSectionLabelRowH
  let bodyRowH = baseBodyRowH
  let scale = 1
  if (
    rawContentH > usableTableH - sig.totalMm &&
    rawContentH <= continuationTableH
  ) {
    const fit = (usableTableH - sig.totalMm) / rawContentH
    if (fit >= PNK_MIN_ONE_PAGE_ROW_SCALE) {
      scale = fit
      sectionLabelRowH = baseSectionLabelRowH * fit
      bodyRowH = baseBodyRowH * fit
    }
  }

  const flow = (): PnkPageBlock[][] => {
    const pages: PnkPageBlock[][] = []
    let blocks: PnkPageBlock[] = []
    let cursor = 0
    let firstPage = true
    const capacity = () =>
      Math.max(
        0,
        (firstPage ? usableTableH : continuationTableH) - sig.totalMm,
      )
    const breakPage = () => {
      if (blocks.length > 0) {
        pages.push(blocks)
        if (firstPage) firstPage = false
      }
      blocks = []
      cursor = 0
    }

    sections.forEach((section, si) => {
      let rowIndex = 0
      let needsLabel = true
      do {
        if (needsLabel) {
          if (cursor + sectionLabelRowH > capacity() + FLOW_EPSILON_MM) {
            breakPage()
          }
          blocks.push({ kind: 'section-label', sectionIndex: si })
          cursor += sectionLabelRowH
          needsLabel = false
        }
        while (
          rowIndex < section.rows.length &&
          cursor + bodyRowH <= capacity() + FLOW_EPSILON_MM
        ) {
          blocks.push({ kind: 'roster-row', sectionIndex: si, rowIndex })
          cursor += bodyRowH
          rowIndex++
        }
        if (rowIndex < section.rows.length) {
          breakPage()
          needsLabel = true
        }
      } while (rowIndex < section.rows.length)
    })

    if (organistRows.length > 0) {
      if (cursor + sectionLabelRowH > capacity() + FLOW_EPSILON_MM) breakPage()
      blocks.push({ kind: 'organist-label' })
      cursor += sectionLabelRowH
      organistRows.forEach((_, rowIndex) => {
        if (cursor + bodyRowH > capacity() + FLOW_EPSILON_MM) breakPage()
        blocks.push({ kind: 'organist-row', rowIndex })
        cursor += bodyRowH
      })
    }

    blocks.push({ kind: 'sig-gap' }, { kind: 'sig-grid' })
    if (blocks.length > 0) pages.push(blocks)
    return pages
  }

  let pages = flow()
  if (scale < 1 && pages.length > 1) {
    scale = 1
    sectionLabelRowH = baseSectionLabelRowH
    bodyRowH = baseBodyRowH
    pages = flow()
  }

  const rowsPerPage = Math.max(
    1,
    Math.floor((usableTableH - sig.totalMm) / bodyRowH),
  )

  return {
    fmt,
    paperWidthMm: dims.width,
    paperHeightMm: dims.height,
    margins,
    fs: baseFs,
    title: PNK_SHEET_TITLE,
    metaLine: pnkMetaLine(suguan),
    nameFontSizePt,
    colWidthsMm,
    tableWidthMm,
    titleRowH,
    metaRowH,
    headerRowH,
    sectionLabelRowH,
    bodyRowH,
    topBlockH,
    usableTableH,
    sections,
    organistRows,
    assignedCount,
    rowCount,
    signatures,
    sig,
    scale,
    pages,
    pageCount: pages.length,
    rowsPerPage,
  }
}

export function estimatePnkSuguanPages(
  suguan: Suguan,
  members: PnkSheetMember[],
  docFormat?: SuguanDocFormat | null,
): { pages: number; rowsPerPage: number } {
  const layout = computePnkSuguanLayout(suguan, members, docFormat)
  return { pages: layout.pageCount, rowsPerPage: layout.rowsPerPage }
}

