/**
 * PNK Choir Suguan sheet geometry.
 *
 * The PNK sheet prints one attendance page per scheduled date:
 * - a centred Times New Roman heading ("Pagsamba ng Kabataan" bold above
 *   "Suguan ng mga Mang-aawit" italic),
 * - one `PETSA : <date> - <day> <time>` line (date bold red),
 * - a six-column yellow-header table (Blg. | Girls | Lagda ng Pagtanggap |
 *   Blg. | Boys | Lagda ng Pagtanggap) with girls and boys side by side,
 * - an ORGANIST section when organists are assigned,
 * - a 2x2 signature grid with underlined names.
 *
 * Every page carries its own date, day and time. This module is the single
 * source of truth for the layout so preview, PDF, Word and Excel match.
 */
import type {
  ExtraOccasionOrganistaAssignment,
  ExtraOccasionOrganistaRole,
  Suguan,
  SuguanDocFormat,
} from '@/core/types/suguan'
import type {
  Choir,
  ChoirPosition,
  Gender,
  MembershipType,
} from '@/core/types/member'
import { formatTime } from '@/lib/format'
import {
  docMarginsMm,
  docPaperDimensionsMm,
  normalizeDocFormat,
  FONT_SIZE_PRESETS,
  resolveFontSizePreset,
  resolveSignatureNames,
} from '@/lib/suguanUtils'
import { formatDateKeyLongDate, formatWeekday, isDateKey } from '@/lib/phDate'
import { useSettingsStore } from '@/store/settingsStore'

export const PNK_SHEET_TITLE = 'PNK Choir Suguan'
/** The two centred heading lines printed on every page of the reference sheet. */
export const PNK_DOC_BRAND = 'Pagsamba ng Kabataan'
export const PNK_DOC_SUBTITLE = 'Suguan ng mga Mang-aawit'
export const PNK_ORGANIST_LABEL = 'ORGANIST'

/** Legacy/configured duty-role id the Pangulong Mang-aawit selection stores under. */
export const PNK_PM_DUTY_ROLE_ID = 'pangulong-mang-aawit'

export const PNK_TITLE_FONT_SIZE_PT = 18
export const PNK_SUBTITLE_FONT_SIZE_PT = 18
export const PNK_META_FONT_SIZE_PT = 12
export const PNK_HEADER_FONT_SIZE_PT = 11
export const PNK_HEADER_GROUP_FONT_SIZE_PT = 14
export const PNK_BODY_FONT_SIZE_PT = 14
export const PNK_SIG_NAME_FONT_SIZE_PT = 16
export const PNK_SIG_ROLE_FONT_SIZE_PT = 16

/** Header fill from the reference sheet (#FFE599). */
export const PNK_HEADER_FILL = '#FFE599'
/** Red used for the date inside the PETSA line (#EE0000). */
export const PNK_DATE_RED = '#EE0000'

/** Column headers, left to right: Girls panel then Boys panel. */
export const PNK_COLUMN_HEADERS = [
  'Blg.',
  'Girls',
  'Lagda ng Pagtanggap',
  'Blg.',
  'Boys',
  'Lagda ng Pagtanggap',
] as const

/** Reference column widths: 13.5 mm number and 23 mm signature per half. */
export const PNK_NUMBER_COL_WIDTH_MM = 13.5
export const PNK_SIGNATURE_COL_WIDTH_MM = 23

/** Relative widths kept for backwards compatibility (no | name | signature, twice). */
export const PNK_COLUMN_WEIGHTS = [7, 24, 19, 7, 24, 19] as const

/**
 * The 2x2 signature grid, in reading order: top-left, top-right bottom-left,
 * bottom-right. The reference prints two OIC signatories on the top row, then
 * Pangulong Mang-aawit and Destinado on the bottom row.
 */
export const PNK_SIGNATURE_ROLES = [
  'OIC',
  'OIC',
  'Pangulong Mang-aawit',
  'Destinado',
] as const

/** Points to millimetres; same conversion every sheet renderer uses. */
export const PT_TO_MM = 25.4 / 72

/** Body rows of clear space kept above the signature grid (reference ~10 mm). */
const SIG_GAP_MM = 10
/** Space between the two signature rows (reference ~11 mm). */
const SIG_ROW_GAP_MM = 11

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
  membershipType?: MembershipType
  positions?: ChoirPosition[]
  assignedDutyRoleIds?: string[]
}

export interface PnkRosterRow {
  girlsNo: number | null
  girlsName: string
  boysNo: number | null
  boysName: string
}

export interface PnkOrganistRow {
  no: number
  name: string
}

export interface PnkSignatureNames {
  oicName: string
  secondOicName: string
  pmName: string
  destinadoName: string
}

export interface PnkScheduleSection {
  sectionId: string
  label: string
  date: string
  dateLabel: string
  dayLabel: string
  timeLabel: string
  metaLine: string
  rows: PnkRosterRow[]
  organistRows: PnkOrganistRow[]
  signatures: PnkSignatureNames
}

export interface PnkSignatureGeometry {
  gapMm: number
  nameRowMm: number
  roleRowMm: number
  /** Height of one signature row's text (name row + role row). */
  gridRowHMm: number
  /** Clear space between the two signature rows. */
  rowGapMm: number
  /** `gapMm + 2 * gridRowHMm + rowGapMm`. */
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
  | { kind: 'organist-label'; sectionIndex: number }
  | { kind: 'organist-row'; sectionIndex: number; rowIndex: number }
  | { kind: 'sig-gap' }
  | { kind: 'sig-grid'; sectionIndex: number }

export interface PnkSheetLayout {
  fmt: SuguanDocFormat
  paperWidthMm: number
  paperHeightMm: number
  margins: { top: number; bottom: number; left: number; right: number }
  fs: ReturnType<typeof resolveFontSizePreset>
  title: string
  brand: string
  subtitle: string
  metaLine: string
  nameFontSizePt: number
  numberFontSizePt: number
  titleFontSizePt: number
  subtitleFontSizePt: number
  metaFontSizePt: number
  headerFontSizePt: number
  headerGroupFontSizePt: number
  smallFontSizePt: number
  sigNameFontSizePt: number
  sigRoleFontSizePt: number
  colWidthsMm: number[]
  tableWidthMm: number
  titleRowH: number
  metaRowH: number
  metaBeforeGap: number
  metaAfterGap: number
  dateBandRowH: number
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
  /** The schedule section index each page belongs to (one page never mixes two). */
  pageSections: number[]
  pageCount: number
  rowsPerPage: number
  /** Header-row fill from the reference sheet. */
  headerFill: string
  /** Date colour from the reference sheet. */
  dateRed: string
  /** Kept for renderers that still read the shared accent shape. */
  accent: { scheduleFill: string; pagtupadFill: string }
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
 * The active AWS Master List members the PNK sheet's administrative dropdowns
 * (Pangulong Mang-aawit and OIC) draw from.
 */
export function pnkOfficerCandidates<
  T extends {
    choir?: Choir
    isActive?: boolean
    firstName: string
    lastName: string
  },
>(members: readonly T[]): T[] {
  return [...members]
    .filter((member) => (member.isActive ?? false) && member.choir !== 'pnk')
    .sort(
      (a, b) =>
        `${a.firstName} ${a.lastName}`.localeCompare(
          `${b.firstName} ${b.lastName}`,
          undefined,
          { sensitivity: 'base' },
        ),
    )
}

/**
 * The two-panel roster, one section per schedule occurrence. Each section is
 * its own page, carrying its own date, day and time.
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

  const metaFor = (
    date: string,
    day: string,
    time: string,
  ): Pick<
    PnkScheduleSection,
    'date' | 'dateLabel' | 'dayLabel' | 'timeLabel' | 'metaLine'
  > => {
    const dateLabel = isDateKey(date)
      ? formatDateKeyLongDate(date).toLocaleUpperCase()
      : ''
    const dayLabel = day.trim()
      ? day.trim().toLocaleUpperCase()
      : isDateKey(date)
        ? formatWeekday(date).toLocaleUpperCase()
        : ''
    const timeLabel = time.trim()
    const metaLine = [
      `PETSA : ${dateLabel || '—'}`,
      dayLabel ? `- ${dayLabel}` : '',
      timeLabel,
    ]
      .filter(Boolean)
      .join(' ')
    return { date, dateLabel, dayLabel, timeLabel, metaLine }
  }

  const emptySignature: PnkSignatureNames = {
    oicName: '',
    secondOicName: '',
    pmName: '',
    destinadoName: (suguan.destinadoName ?? '').trim(),
  }
  const recordTimeLabel = suguan.time ? formatTime(suguan.time) : ''

  const schedules =
    Array.isArray(suguan.schedules) && suguan.schedules.length > 0
      ? suguan.schedules
      : []
  if (schedules.length > 0) {
    return schedules.map((section) => ({
      sectionId: section.id,
      label: section.scheduleLabel || 'SUGUAN',
      ...metaFor(
        section.scheduleDate && isDateKey(section.scheduleDate)
          ? section.scheduleDate
          : suguan.date,
        section.scheduleDay ?? '',
        section.scheduleTime || recordTimeLabel,
      ),
      rows: buildRows(
        Array.isArray(section.assignments) ? section.assignments : [],
      ),
      organistRows: [],
      signatures: { ...emptySignature },
    }))
  }
  return [
    {
      sectionId: 'single',
      label: PNK_DOC_SUBTITLE,
      ...metaFor(suguan.date, '', recordTimeLabel),
      rows: buildRows(suguan.assignments ?? []),
      organistRows: [],
      signatures: { ...emptySignature },
    },
  ]
}

function organistRowsFromEntries(
  entries: readonly ExtraOccasionOrganistaAssignment[],
  memberById: Map<string, PnkSheetMember>,
): PnkOrganistRow[] {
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

/** Organista then Reserbang Organista, de-duplicated across schedules. */
export function buildPnkOrganistRows(
  suguan: Suguan,
  members: PnkSheetMember[],
): PnkOrganistRow[] {
  const memberById = new Map(members.map((member) => [member.id, member]))
  const entries: ExtraOccasionOrganistaAssignment[] = Object.values(
    suguan.organistaAssignments ?? {},
  ).flat()
  return organistRowsFromEntries(entries, memberById)
}

/**
 * One page's ORGANIST rows, from the organists assigned to that schedule. The
 * page only prints its organists when at least one is assigned, matching the
 * reference sheet where the signature block follows the table directly when no
 * organist is named.
 */
export function buildPnkOrganistRowsForSection(
  suguan: Suguan,
  members: PnkSheetMember[],
  sectionId: string,
): PnkOrganistRow[] {
  const memberById = new Map(members.map((member) => [member.id, member]))
  const entries = suguan.organistaAssignments?.[sectionId] ?? []
  return organistRowsFromEntries(entries, memberById)
}

/** `PETSA : <date> - <weekday> <time>`, as the reference sheet heads its table. */
export function pnkMetaLine(
  suguan: Pick<Suguan, 'date' | 'time'> & { day?: string },
): string {
  const date = isDateKey(suguan.date)
    ? formatDateKeyLongDate(suguan.date).toLocaleUpperCase()
    : ''
  const day = suguan.day?.trim()
    ? suguan.day.trim().toLocaleUpperCase()
    : isDateKey(suguan.date)
      ? formatWeekday(suguan.date).toLocaleUpperCase()
      : ''
  const time = suguan.time ? formatTime(suguan.time) : ''
  return [
    `PETSA : ${date || '—'}`,
    day ? `- ${day}` : '',
    time,
  ]
    .filter(Boolean)
    .join(' ')
}

function selectedPmName(
  suguan: Pick<Suguan, 'dutyRoles'>,
): string | undefined {
  return suguan.dutyRoles.find(
    (role) => role.dutyRoleId === PNK_PM_DUTY_ROLE_ID,
  )?.memberName
}

/**
 * The signature names for one schedule page. OIC is schedule-scoped; a second
 * OIC entry on the same schedule fills the top-right OIC cell when present.
 * The Pangulong reads the stored PNK selection when present, otherwise the AWS
 * Master List rank lookup.
 */
export function resolvePnkSectionSignatureNames(
  suguan: Pick<Suguan, 'dutyRoles' | 'destinadoName'>,
  members: PnkSheetMember[],
  sectionId: string | undefined,
  dutyRoles = useSettingsStore.getState().allDutyRoles(),
): PnkSignatureNames {
  const storedPm = selectedPmName(suguan)
  const pmName =
    storedPm && storedPm.trim()
      ? storedPm.trim()
      : resolveSignatureNames(suguan, members, dutyRoles).pmName
  const oicEntries = suguan.dutyRoles.filter(
    (role) => role.dutyRoleId === 'oic',
  )
  const scoped = sectionId
    ? oicEntries.filter((role) => role.scheduleId === sectionId)
    : []
  const candidates =
    scoped.length > 0
      ? scoped
      : oicEntries.filter((role) => !role.scheduleId).length > 0
        ? oicEntries.filter((role) => !role.scheduleId)
        : oicEntries
  const secondEntries = suguan.dutyRoles.filter(
    (role) => role.dutyRoleId === 'oic-2',
  )
  const secondScoped = sectionId
    ? secondEntries.filter((role) => role.scheduleId === sectionId)
    : []
  const secondCandidates =
    secondScoped.length > 0
      ? secondScoped
      : secondEntries.filter((role) => !role.scheduleId)
  return {
    oicName: candidates[0]?.memberName ?? '',
    secondOicName:
      secondCandidates[0]?.memberName ?? candidates[1]?.memberName ?? '',
    pmName,
    destinadoName: (suguan.destinadoName ?? '').trim(),
  }
}

export function resolvePnkSignatureNames(
  suguan: Pick<Suguan, 'dutyRoles' | 'destinadoName'>,
  members: PnkSheetMember[],
  dutyRoles = useSettingsStore.getState().allDutyRoles(),
): PnkSignatureNames {
  return resolvePnkSectionSignatureNames(
    suguan,
    members,
    undefined,
    dutyRoles,
  )
}

/** The four grid cells, in reading order: top-left, top-right, bottom-left, bottom-right. */
export function pnkSignatureEntries(signatures: PnkSignatureNames): string[] {
  return [
    signatures.oicName,
    signatures.secondOicName,
    signatures.pmName,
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
  const dutyRoles = useSettingsStore.getState().allDutyRoles()

  const sections = buildPnkSections(suguan, members).map((section) => ({
    ...section,
    organistRows: buildPnkOrganistRowsForSection(
      suguan,
      members,
      section.sectionId,
    ),
    signatures: resolvePnkSectionSignatureNames(
      suguan,
      members,
      section.sectionId,
      dutyRoles,
    ),
  }))
  const signatures = sections[0]?.signatures ?? {
    oicName: '',
    secondOicName: '',
    pmName: '',
    destinadoName: '',
  }
  const organistRows = sections.flatMap((section) => section.organistRows)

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
  const halfWidthMm = tableWidthMm / 2
  const numberWidthMm = Math.min(
    PNK_NUMBER_COL_WIDTH_MM,
    halfWidthMm * 0.2,
  )
  const signatureWidthMm = Math.min(
    PNK_SIGNATURE_COL_WIDTH_MM,
    halfWidthMm * 0.32,
  )
  const nameWidthMm = halfWidthMm - numberWidthMm - signatureWidthMm
  const colWidthsMm = [
    numberWidthMm,
    nameWidthMm,
    signatureWidthMm,
    numberWidthMm,
    nameWidthMm,
    signatureWidthMm,
  ]

  const spacingMm =
    ((fmt.tableSpacingBeforePt ?? 0) + (fmt.tableSpacingAfterPt ?? 0)) *
    PT_TO_MM

  // The reference is Times New Roman at 14 pt body; the font-size option scales
  // only the roster names/numbers (normal preset stays at the reference 14 pt).
  const nameScale =
    selectedFs.bodyFontSize / FONT_SIZE_PRESETS.normal.bodyFontSize
  const nameFontSizePt = PNK_BODY_FONT_SIZE_PT * nameScale
  const numberFontSizePt = nameFontSizePt
  const titleFontSizePt = PNK_TITLE_FONT_SIZE_PT
  const subtitleFontSizePt = PNK_SUBTITLE_FONT_SIZE_PT
  const metaFontSizePt = PNK_META_FONT_SIZE_PT
  const headerFontSizePt = PNK_HEADER_FONT_SIZE_PT
  const headerGroupFontSizePt = PNK_HEADER_GROUP_FONT_SIZE_PT
  const sigNameFontSizePt = PNK_SIG_NAME_FONT_SIZE_PT
  const sigRoleFontSizePt = PNK_SIG_ROLE_FONT_SIZE_PT

  const titleRowH = 2 * titleFontSizePt * 1.15 * PT_TO_MM
  const metaBeforeGap = 4
  const metaRowH = metaFontSizePt * 1.35 * PT_TO_MM
  const metaAfterGap = 2
  const dateBandRowH = metaRowH
  const headerRowH = 10.4
  const baseSectionLabelRowH = 8
  const nameRowMm = 7.6
  const roleRowMm = 6.2
  const baseBodyRowH =
    Math.max(10.1 * nameScale, nameFontSizePt * PT_TO_MM * 1.35) + spacingMm

  const gapMm = hasRows ? SIG_GAP_MM : 0
  const rowGapMm = hasRows ? SIG_ROW_GAP_MM : 0
  const gridRowHMm = nameRowMm + roleRowMm
  const sig: PnkSignatureGeometry = {
    gapMm,
    nameRowMm,
    roleRowMm,
    gridRowHMm,
    rowGapMm,
    totalMm: gapMm + gridRowHMm * 2 + rowGapMm,
    tableWidthMm,
    columnWidthMm: tableWidthMm / 2,
    leftCenterMm: tableWidthMm * 0.25,
    rightCenterMm: tableWidthMm * 0.75,
    nameCenterMm: nameRowMm / 2,
    roleCenterMm: roleRowMm / 2,
  }

  const topBlockH =
    titleRowH +
    metaBeforeGap +
    metaRowH +
    metaAfterGap +
    headerRowH
  const usableTableH = Math.max(
    0,
    dims.height - margins.top - margins.bottom - topBlockH,
  )
  const pageCapacity = () => Math.max(0, usableTableH - sig.totalMm)

  let sectionLabelRowH = baseSectionLabelRowH
  let bodyRowH = baseBodyRowH
  let scale = 1

  const rawContentHFor = (section: PnkScheduleSection) =>
    section.rows.length * bodyRowH +
    (section.organistRows.length > 0
      ? sectionLabelRowH + section.organistRows.length * bodyRowH
      : 0)

  // A roster that fits one page without signatures must not spill to a second
  // page only for the signature grid. Tighten rows, never the text.
  const onlySection = sections.length === 1 ? sections[0] : undefined
  if (onlySection) {
    const raw = rawContentHFor(onlySection)
    if (
      raw > pageCapacity() + FLOW_EPSILON_MM &&
      raw <= usableTableH
    ) {
      const fit = pageCapacity() / raw
      if (fit >= PNK_MIN_ONE_PAGE_ROW_SCALE) {
        scale = fit
        sectionLabelRowH = baseSectionLabelRowH * fit
        bodyRowH = baseBodyRowH * fit
      }
    }
  }

  const pages: PnkPageBlock[][] = []
  const pageSections: number[] = []
  sections.forEach((section, si) => {
    let blocks: PnkPageBlock[] = []
    let cursor = 0
    const flush = () => {
      if (blocks.length > 0) {
        pages.push(blocks)
        pageSections.push(si)
        blocks = []
        cursor = 0
      }
    }

    for (let rowIndex = 0; rowIndex < section.rows.length; rowIndex++) {
      if (cursor + bodyRowH > pageCapacity() + FLOW_EPSILON_MM) flush()
      blocks.push({ kind: 'roster-row', sectionIndex: si, rowIndex })
      cursor += bodyRowH
    }

    if (section.organistRows.length > 0) {
      if (cursor + sectionLabelRowH > pageCapacity() + FLOW_EPSILON_MM) flush()
      blocks.push({ kind: 'organist-label', sectionIndex: si })
      cursor += sectionLabelRowH
      section.organistRows.forEach((_, rowIndex) => {
        if (cursor + bodyRowH > pageCapacity() + FLOW_EPSILON_MM) flush()
        blocks.push({ kind: 'organist-row', sectionIndex: si, rowIndex })
        cursor += bodyRowH
      })
    }

    blocks.push({ kind: 'sig-gap' }, { kind: 'sig-grid', sectionIndex: si })
    flush()
  })

  const metaLine = sections[0]?.metaLine ?? pnkMetaLine(suguan)
  const rowsPerPage = Math.max(
    1,
    Math.floor(pageCapacity() / bodyRowH),
  )

  return {
    fmt,
    paperWidthMm: dims.width,
    paperHeightMm: dims.height,
    margins,
    fs: baseFs,
    title: PNK_SHEET_TITLE,
    brand: PNK_DOC_BRAND,
    subtitle: PNK_DOC_SUBTITLE,
    metaLine,
    nameFontSizePt,
    numberFontSizePt,
    titleFontSizePt,
    subtitleFontSizePt,
    metaFontSizePt,
    headerFontSizePt,
    headerGroupFontSizePt,
    smallFontSizePt: metaFontSizePt,
    sigNameFontSizePt,
    sigRoleFontSizePt,
    colWidthsMm,
    tableWidthMm,
    titleRowH,
    metaRowH,
    metaBeforeGap,
    metaAfterGap,
    dateBandRowH,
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
    pageSections,
    pageCount: pages.length,
    rowsPerPage,
    headerFill: PNK_HEADER_FILL,
    dateRed: PNK_DATE_RED,
    accent: { scheduleFill: PNK_HEADER_FILL, pagtupadFill: PNK_HEADER_FILL },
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

/**
 * `#RRGGBB` to `[r, g, b]`; shared by the PDF, Word and Excel renderers so the
 * header fill and red date match in every export.
 */
export function pnkAccentRgb(hex: string): [number, number, number] {
  const normalized = hex.replace('#', '')
  return [
    Number.parseInt(normalized.slice(0, 2), 16),
    Number.parseInt(normalized.slice(2, 4), 16),
    Number.parseInt(normalized.slice(4, 6), 16),
  ]
}
