import type {
  Suguan,
  SuguanEvent,
  SuguanEventType,
  SuguanDocFormat,
  SuguanGroup,
} from '@/core/types/suguan'
import {
  assignmentDisplayName,
  docMarginsMm,
  docPaperDimensionsMm,
  extraOccasionNameHeader,
  extraOccasionSheetHeading,
  eventTypeLabel,
  formatEventDate,
  groupLabel,
  isPnkSuguan,
  normalizeDocFormat,
  normalizeWriteInRows,
  resolveFontSizePreset,
  resolveSignatureNames,
  suguanFileName,
  suguanSheetTitle,
  type FontSizePreset,
} from '@/lib/suguanUtils'
import { createPnkSuguanExcelBlob } from '@/lib/pnkSuguanExcel'

export const EXTRA_OCCASION_FILL = '#FFF2CC'
const PAGSASANAY_FILL = EXTRA_OCCASION_FILL.slice(1)
const HEADER_FILL = 'F2F2F2'

/**
 * Choir sheets use group-specific accents; Extra Occasion sheets use the
 * Pagsasanay fill throughout. Preview, PDF, and Excel share these values.
 */
export interface SuguanSheetAccent {
  scheduleFill: string
  pagtupadFill: string
}

export const SUGUAN_SHEET_ACCENTS: Record<SuguanGroup, SuguanSheetAccent> = {
  babae: { scheduleFill: '#C6EFCE', pagtupadFill: '#D9EAD3' },
  lalaki: { scheduleFill: '#C2E1FA', pagtupadFill: '#D2E6F8' },
  mixed: { scheduleFill: '#F8E7C0', pagtupadFill: '#FAF0D8' },
}

export const EXTRA_OCCASION_HEADER_FONT_SIZE_PT = 12
export const EXTRA_OCCASION_VOICE_FONT_SIZE_PT = 12
export const EXTRA_OCCASION_SCHEDULE_FONT_SIZE_PT = 11
export const EXTRA_OCCASION_NUMBER_FONT_SIZE_PT = 9
export const EXTRA_OCCASION_LOCALE_FONT_SIZE_PT = 9
export const EXTRA_OCCASION_SUBTITLE_FONT_SIZE_PT = 10
export const EXTRA_OCCASION_TITLE_FONT_SIZE_PT = 13

export function suguanSheetAccent(group: SuguanGroup): SuguanSheetAccent {
  return SUGUAN_SHEET_ACCENTS[group] ?? SUGUAN_SHEET_ACCENTS.babae
}

/** Points to millimetres; shared so every renderer converts units identically. */
export const PT_TO_MM = 25.4 / 72

const EXCEL_PAPER_SIZE: Record<'letter' | 'a4' | 'legal' | 'folio', number> = {
  letter: 1,
  legal: 5,
  a4: 9,
  folio: 14,
}

function colLetter(n: number): string {
  let s = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    s = String.fromCharCode(65 + rem) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

function eventFill(type: SuguanEventType, pagtupadFill: string): string {
  return type === 'pagsasanay' ? PAGSASANAY_FILL : pagtupadFill
}

function thinBorder(): {
  style: 'thin'
  color: { argb: string }
} {
  return { style: 'thin', color: { argb: 'FF000000' } }
}

function fullBorder(): {
  top: { style: 'thin'; color: { argb: string } }
  left: { style: 'thin'; color: { argb: string } }
  right: { style: 'thin'; color: { argb: string } }
  bottom: { style: 'thin'; color: { argb: string } }
} {
  return { top: thinBorder(), left: thinBorder(), right: thinBorder(), bottom: thinBorder() }
}

export interface SheetMembers {
  id: string
  firstName: string
  lastName: string
}

export interface SuguanSheetSection {
  sectionId: string
  label: string
  headingType: 'schedule' | 'service' | 'voice'
  /** Starts this section on a fresh page (a combined Extra Occasion's choir). */
  pageBreakBefore?: boolean
  rows: { no: number; name: string }[]
}

const FEMALE_VOICE_GROUP = new Map<string, number>([
  ['soprano-1', 0],
  ['soprano-2', 0],
  ['alto', 1],
])
const MALE_VOICE_GROUP = new Map<string, number>([
  ['tenor', 0],
  ['bass', 1],
])

export function sortAssignmentsByHiddenVoice(
  assignments: Suguan['assignments'],
  members: SheetMembers[],
  group: SuguanGroup,
): Suguan['assignments'] {
  const rankOf = (voicePosition: string): number => {
    const ranks = group === 'lalaki' ? MALE_VOICE_GROUP : FEMALE_VOICE_GROUP
    return ranks.get(voicePosition) ?? 2
  }
  const nameOf = (a: Suguan['assignments'][number]) =>
    assignmentDisplayName(a.memberName, a.memberId, members)
  return [...assignments].sort((a, b) => {
    const ar = rankOf(a.voicePosition)
    const br = rankOf(b.voicePosition)
    if (ar !== br) return ar - br
    return nameOf(a).localeCompare(nameOf(b), undefined, { sensitivity: 'base' })
  })
}

export function buildSections(
  suguan: Suguan,
  members: SheetMembers[],
): SuguanSheetSection[] {
  const schedules =
    Array.isArray(suguan.schedules) && suguan.schedules.length > 0
      ? suguan.schedules
      : []
  const dutyRoles = Array.isArray(suguan.dutyRoles) ? suguan.dutyRoles : []
  // The OIC is set per schedule. A record saved before duties were scoped keeps
  // one global entry, which still marks the holder wherever they are assigned.
  const oicForSection = (sectionId: string) =>
    dutyRoles.find((d) => d.dutyRoleId === 'oic' && d.scheduleId === sectionId)
      ?.memberId ??
    dutyRoles.find((d) => d.dutyRoleId === 'oic' && !d.scheduleId)?.memberId ??
    ''
  const writeInRows = suguan.extraOccasion
    ? 0
    : normalizeWriteInRows(suguan.writeInRows)
  let extraOccasionNumber = 0
  const mapRows = (
    assignments: Suguan['assignments'],
    oicMemberId: string,
  ) => {
    const rows = sortAssignmentsByHiddenVoice(assignments, members, suguan.group).map(
      (a, i) => {
        const name =
          a.displayName ?? assignmentDisplayName(a.memberName, a.memberId, members)
        return {
          no: suguan.extraOccasion ? ++extraOccasionNumber : i + 1,
          name: a.memberId === oicMemberId ? `${name} - OIC` : name,
        }
      },
    )
    return [
      ...rows,
      ...Array.from({ length: writeInRows }, (_, i) => ({
        no: rows.length + i + 1,
        name: '',
      })),
    ]
  }
  if (schedules.length > 0) {
    return schedules.map((sec) => ({
      sectionId: sec.id,
      label: sec.scheduleLabel || 'SUGUAN',
      headingType: sec.headingType ?? 'schedule',
      pageBreakBefore: sec.pageBreakBefore === true,
      rows: mapRows(sec.assignments, oicForSection(sec.id)),
    }))
  }
  return [
    {
      sectionId: 'single',
      label: groupLabel(suguan.group),
      headingType: 'schedule',
      rows: mapRows(suguan.assignments, oicForSection('single')),
    },
  ]
}

export interface NameLayout {
  nameColWidth: number
  nameFontSize: number
}

const MAX_NAME_COL_WIDTH = 40
const MIN_NAME_FONT_SIZE = 6

export function computeNameLayout(
  fs: FontSizePreset,
  names: string[],
): NameLayout {
  const longest = names.reduce((m, n) => Math.max(m, n.length), 0)
  const base = Math.round(longest * (fs.bodyFontSize / 11) * 0.95) + 2
  if (base <= MAX_NAME_COL_WIDTH) {
    return {
      nameColWidth: Math.max(fs.nameColWidth, base),
      nameFontSize: fs.bodyFontSize,
    }
  }
  return {
    nameColWidth: MAX_NAME_COL_WIDTH,
    nameFontSize: Math.max(
      MIN_NAME_FONT_SIZE,
      Math.round((fs.bodyFontSize * MAX_NAME_COL_WIDTH) / base),
    ),
  }
}

/**
 * Signature block geometry, shared by the on-screen preview and the PDF export.
 *
 * Both renderers read these numbers instead of computing their own, which is what
 * keeps "Preview = Export PDF" true. Offsets are in millimetres, font sizes in
 * points, and the two `*CenterMm` offsets are measured from the top edge of the
 * row they belong to. `leftCenterMm` / `rightCenterMm` are measured from the
 * table's left edge.
 */
export interface SignatureGeometry {
  /** Clear space above the signature text within its bottom-anchored overlay. */
  gapMm: number
  /** Height of the row holding the names and their signature rules. */
  nameRowMm: number
  /** Height of the row holding the role titles. */
  roleRowMm: number
  /** `gapMm + nameRowMm + roleRowMm`; height of the signature overlay. */
  totalMm: number
  nameFontSizePt: number
  roleFontSizePt: number
  /** From the name row's top edge to the centre of the name text. */
  nameCenterMm: number
  /** From the name text centre down to its signature rule. */
  ruleOffsetMm: number
  /** From the role row's top edge to the centre of the role text. */
  roleCenterMm: number
  tableWidthMm: number
  /** Width available to each signature column. */
  columnWidthMm: number
  leftCenterMm: number
  rightCenterMm: number
}

/** Line height for signature text; the preview and PDF must both use this. */
const SIG_LINE_HEIGHT = 1.2
/** Blank space on each side of a name, so the rule overhangs the text. */
const SIG_RULE_PAD_MM = 2.15
/** Clearance between the name's text box and its rule. */
const SIG_RULE_GAP_MM = 0.5
/** Body-row heights of blank space kept above the signature block. */
const SIG_GAP_ROWS = 2.5

interface SignatureGeometryInput {
  fs: FontSizePreset
  tableWidthMm: number
  /** Unscaled body row height, so fit-page scaling cannot move the signatures. */
  baseBodyRowMm: number
  hasRows: boolean
}

function computeSignatureGeometry(
  input: SignatureGeometryInput,
): SignatureGeometry {
  const { fs, tableWidthMm, baseBodyRowMm, hasRows } = input

  // Signature text is deliberately exempt from fit-page scaling so it never
  // shrinks below a legible size.
  const nameFontSizePt = fs.sigFontSize
  const roleFontSizePt = Math.max(fs.smallFontSize, nameFontSizePt - 1)
  const nameRowMm = Math.max(fs.sigRowHeight, nameFontSizePt * 1.9) * PT_TO_MM
  const roleRowMm = Math.max(fs.sigRowHeight, roleFontSizePt * 1.9) * PT_TO_MM

  const gapMm = hasRows
    ? Math.max(baseBodyRowMm * SIG_GAP_ROWS, nameRowMm * 0.75)
    : 0

  const columnWidthMm = tableWidthMm / 2
  return {
    gapMm,
    nameRowMm,
    roleRowMm,
    totalMm: gapMm + nameRowMm + roleRowMm,
    nameFontSizePt,
    roleFontSizePt,
    nameCenterMm: nameRowMm / 2,
    // Half a line box below the text centre, plus the clearance above the rule.
    ruleOffsetMm:
      nameFontSizePt * 0.5 * SIG_LINE_HEIGHT * PT_TO_MM + SIG_RULE_GAP_MM,
    roleCenterMm: roleFontSizePt * 0.5 * SIG_LINE_HEIGHT * PT_TO_MM,
    tableWidthMm,
    columnWidthMm,
    leftCenterMm: columnWidthMm * 0.5,
    rightCenterMm: tableWidthMm * 0.75,
  }
}

/**
 * Shrinks a font size until `text` fits `maxWidthMm`.
 *
 * Shared so the preview and the PDF shrink a long name by the same amount. Each
 * renderer passes its own `measureMm` because only it knows its font metrics.
 */
export function fitFontSizePt(args: {
  text: string
  startSizePt: number
  maxWidthMm: number
  minSizePt?: number
  measureMm: (text: string, sizePt: number) => number
}): number {
  const { text, startSizePt, maxWidthMm, measureMm } = args
  const minSizePt = args.minSizePt ?? 6
  if (!text) return startSizePt
  let size = startSizePt
  while (size > minSizePt && measureMm(text, size) > maxWidthMm) {
    size -= 0.5
  }
  return size
}

/**
 * Tightest row compaction allowed when a roster already fits one page but its
 * signature block would spill onto a second. Rows tighten, never the text, so
 * this floor only guards against a sheet that would look cramped; a roster that
 * needs more than this still paginates at full size.
 */
export const MIN_ONE_PAGE_ROW_SCALE = 0.8

/** Padding on each side of a name's rule, exported for the renderers. */
export const SIG_RULE_PAD = SIG_RULE_PAD_MM
/** Line height for signature text, exported for the renderers. */
export const SIG_LINE = SIG_LINE_HEIGHT
/** Rule thickness in mm; the preview's border-bottom matches the PDF's line. */
export const SIG_RULE_BORDER = 0.3
/** Clearance from a name's text box down to its rule, exported for the renderers. */
export const SIG_RULE_GAP = SIG_RULE_GAP_MM

export interface SuguanSheetLayout {
  fmt: SuguanDocFormat
  paperWidthMm: number
  paperHeightMm: number
  margins: { top: number; bottom: number; left: number; right: number }
  fs: FontSizePreset
  events: SuguanEvent[]
  totalCols: number
  assignedCount: number
  rowCount: number
  noColWidthMm: number
  nameColWidthMm: number
  eventColWidthMm: number
  nameFontSize: number
  titleRowH: number
  headerRowH: number
  globalHeaderBlockH: number
  sectionLabelRowH: number
  bodyRowH: number
  /** Selected member-name font size in pt; shared by every sheet renderer. */
  bodyFontSizePt: number
  /**
   * Signature block geometry, shared by the on-screen preview and the PDF export.
   * Neither renderer may recompute these values locally.
   */
  sig: SignatureGeometry
  headerTopY: number
  topBlockH: number
  usableTableH: number
  rowsPerPage: number
  pageCount: number
  /**
   * Row compaction applied so a single-page roster and its signature block
   * share that page. `1` means rows are at their configured height; a smaller
   * value means only `sectionLabelRowH` / `bodyRowH` were tightened — every
   * font size, including the signatures, is untouched.
   */
  scale: number
  sections: SuguanSheetSection[]
  pages: SheetPageBlock[][]
}

export type SheetPageBlock =
  | { kind: 'section-label'; sectionIndex: number }
  | { kind: 'member'; sectionIndex: number; rowIndex: number }
  | { kind: 'sig-gap' }
  | { kind: 'sig-name' }
  | { kind: 'sig-title' }

interface FlowOptions {
  usableTableH: number
  continuationExtraMm: number
  sectionLabelRowH: number
  bodyRowH: number
  sig: SignatureGeometry
  sections: SuguanSheetSection[]
  showSignatures: boolean
}

/**
 * Millimetre tolerance for the page-capacity comparison. A one-page fit makes
 * the rows land exactly on the capacity, and accumulated floating point error
 * would otherwise reject the final row and add a page.
 */
const FLOW_EPSILON_MM = 1e-6

function buildPageFlow(opts: FlowOptions): SheetPageBlock[][] {
  const pages: SheetPageBlock[][] = []
  let blocks: SheetPageBlock[] = []
  let cursor = 0
  let contentCapacity = Math.max(0, opts.usableTableH - opts.sig.totalMm)

  const breakPage = () => {
    if (blocks.length > 0) {
      pages.push(blocks)
      contentCapacity = Math.max(
        0,
        opts.usableTableH + opts.continuationExtraMm - opts.sig.totalMm,
      )
    }
    blocks = []
    cursor = 0
  }

  opts.sections.forEach((section, si) => {
    // A choir group of a combined Extra Occasion always starts its own page, so
    // AWS and PNK singers are never mixed onto one sheet page.
    if (section.pageBreakBefore) breakPage()
    let rowIndex = 0
    let needsLabel = true

    do {
      if (needsLabel) {
        if (cursor + opts.sectionLabelRowH > contentCapacity + FLOW_EPSILON_MM)
          breakPage()
        blocks.push({ kind: 'section-label', sectionIndex: si })
        cursor += opts.sectionLabelRowH
        needsLabel = false
      }

      while (
        rowIndex < section.rows.length &&
        cursor + opts.bodyRowH <= contentCapacity + FLOW_EPSILON_MM
      ) {
        blocks.push({ kind: 'member', sectionIndex: si, rowIndex })
        cursor += opts.bodyRowH
        rowIndex++
      }

      if (rowIndex < section.rows.length) {
        breakPage()
        needsLabel = section.headingType !== 'voice'
      }
    } while (rowIndex < section.rows.length)
  })

  if (opts.showSignatures) {
    blocks.push({ kind: 'sig-gap' }, { kind: 'sig-name' }, { kind: 'sig-title' })
  }

  if (blocks.length > 0) pages.push(blocks)
  return pages
}

export function computeSuguanLayout(
  suguan: Suguan,
  members: SheetMembers[],
  docFormat?: SuguanDocFormat | null,
): SuguanSheetLayout {
  const fmt = normalizeDocFormat(docFormat)
  const dims = docPaperDimensionsMm(fmt)
  const margins = docMarginsMm(fmt)
  const selectedFs = resolveFontSizePreset(fmt)
  const fs = suguan.extraOccasion
    ? selectedFs
    : resolveFontSizePreset({ ...fmt, fontSize: 'normal' })
  const signatureFs = suguan.extraOccasion
    ? resolveFontSizePreset({ ...fmt, fontSize: 'normal' })
    : fs
  const events = suguan.events ?? []
  const totalCols = 2 + events.length

  const sections = buildSections(suguan, members)
  const showSignatures = suguan.extraOccasion?.showFooterSignatories !== false
  const allNames = sections.flatMap((s) => s.rows.map((r) => r.name))
  const rowCount = allNames.length
  const assignedCount = allNames.filter((name) => name.length > 0).length
  const nameLayoutFs = suguan.extraOccasion
    ? fs
    : { ...fs, bodyFontSize: selectedFs.bodyFontSize }
  const nameLayout = computeNameLayout(nameLayoutFs, allNames)

  const usableWidthMm = dims.width - margins.left - margins.right
  const totalUnits = fs.noColWidth + nameLayout.nameColWidth + events.length * fs.eventColWidth
  const noColWidthMm = (fs.noColWidth / totalUnits) * usableWidthMm
  const nameColWidthMm = (nameLayout.nameColWidth / totalUnits) * usableWidthMm
  const eventColWidthMm = events.length > 0
    ? (fs.eventColWidth / totalUnits) * usableWidthMm
    : 0

  const titleRowH = suguan.extraOccasion
    ? (
        EXTRA_OCCASION_LOCALE_FONT_SIZE_PT * 1.2 +
      EXTRA_OCCASION_TITLE_FONT_SIZE_PT * 1.2 +
      EXTRA_OCCASION_SUBTITLE_FONT_SIZE_PT * 1.2 +
      9 * 0.6 * 2 +
      6
    ) * PT_TO_MM
    : fs.titleRowHeight * PT_TO_MM
  const spacingMm =
    ((fmt.tableSpacingBeforePt ?? 0) + (fmt.tableSpacingAfterPt ?? 0)) *
    PT_TO_MM
  const headerRowH = (suguan.extraOccasion ? 15 : fs.headerRowHeight) * PT_TO_MM
  const globalHeaderBlockH = headerRowH * 2
  let sectionLabelRowH = headerRowH
  const baseBodyFontSizePt = suguan.extraOccasion
    ? fs.bodyFontSize
    : nameLayout.nameFontSize
  const baseBodyRowMm = Math.max(
    fs.rowHeight * PT_TO_MM,
    baseBodyFontSizePt * PT_TO_MM * 1.5,
  )
  let bodyRowH = baseBodyRowMm + spacingMm

  // Signature geometry is derived from the preset and the usable width only, so
  // it stays identical between the preview and the PDF and is never affected by
  // fit-page scaling.
  const calculatedSig = computeSignatureGeometry({
    fs: signatureFs,
    tableWidthMm: usableWidthMm,
    baseBodyRowMm: suguan.extraOccasion
      ? Math.max(
          signatureFs.rowHeight * PT_TO_MM,
          signatureFs.bodyFontSize * PT_TO_MM * 1.5,
        )
      : baseBodyRowMm,
    hasRows: rowCount > 0 && showSignatures,
  })
  const sig = showSignatures
    ? calculatedSig
    : {
        ...calculatedSig,
        gapMm: 0,
        nameRowMm: 0,
        roleRowMm: 0,
        totalMm: 0,
      }

  const headerTopY = margins.top + titleRowH
  const topBlockH = titleRowH + globalHeaderBlockH
  const usableTableH =
    Math.max(0, dims.height - margins.top - margins.bottom - topBlockH)

  const bodyFontSizePt = nameLayout.nameFontSize

  // A roster whose table already fits one page must not spill onto a second one
  // only to make room for the signature block. Compacting the rows by the small
  // factor needed keeps every name at its selected size (only rows tighten)
  // while the signatures ride on the same page. A roster that needs more than
  // one page for the table itself still paginates at full size.
  const baseSectionLabelRowH = sectionLabelRowH
  const baseBodyRowH = bodyRowH
  let scale = 1
  const tableContentH = sections.reduce(
    (height, section) =>
      height + baseSectionLabelRowH + section.rows.length * baseBodyRowH,
    0,
  )
  const signatureReserveMm = showSignatures ? sig.totalMm : 0
  if (
    tableContentH > usableTableH - signatureReserveMm &&
    tableContentH <= usableTableH
  ) {
    const fit = (usableTableH - signatureReserveMm) / tableContentH
    if (fit >= MIN_ONE_PAGE_ROW_SCALE) {
      scale = fit
      sectionLabelRowH = baseSectionLabelRowH * fit
      bodyRowH = baseBodyRowH * fit
    }
  }

  const flowPages = () =>
    buildPageFlow({
      usableTableH,
      continuationExtraMm: suguan.extraOccasion ? titleRowH : 0,
      sectionLabelRowH,
      bodyRowH,
      sig,
      sections,
      showSignatures,
    })

  let pages = flowPages()
  if (scale < 1 && pages.length > 1) {
    // Floating-point guard: if the tightened flow still spills, keep the
    // full-size pagination instead of a page a hair too tall.
    scale = 1
    sectionLabelRowH = baseSectionLabelRowH
    bodyRowH = baseBodyRowH
    pages = flowPages()
  }

  const pageCount = pages.length
  const rowsPerPage = Math.max(
    1,
    Math.floor((usableTableH - sig.totalMm) / bodyRowH),
  )

  return {
    fmt,
    paperWidthMm: dims.width,
    paperHeightMm: dims.height,
    margins,
    fs,
    events,
    totalCols,
    assignedCount,
    rowCount,
    noColWidthMm,
    nameColWidthMm,
    eventColWidthMm,
    nameFontSize: nameLayout.nameFontSize,
    titleRowH,
    headerRowH,
    globalHeaderBlockH,
    sectionLabelRowH,
    bodyRowH,
    bodyFontSizePt,
    sig,
    headerTopY,
    topBlockH,
    usableTableH,
    rowsPerPage,
    pageCount,
    scale,
    sections,
    pages,
  }
}

export async function createSuguanExcelBlob(
  suguan: Suguan,
  members: SheetMembers[],
  docFormat?: SuguanDocFormat | null,
) {
  if (isPnkSuguan(suguan)) {
    return createPnkSuguanExcelBlob(suguan, members, docFormat)
  }
  const ExcelJS = (await import('exceljs')).default
  const workbook = new ExcelJS.Workbook()
  const period =
    suguan.coverage?.template === 'midweek-2w' ? 'MID WEEK' : 'WEEKEND'
  const sheetName = `${groupLabel(suguan.group).replace(/[()]/g, '')} - ${period}`
  const sheet = workbook.addWorksheet(sheetName ?? 'SUGUAN')

  const fmt = normalizeDocFormat(docFormat)
  const marginsMm = docMarginsMm(fmt)
  const layout = computeSuguanLayout(suguan, members, docFormat)
  const fs = layout.fs
  const events = suguan.events
  const accent = suguanSheetAccent(suguan.group)
  const totalCols = 2 + events.length
  const lastCol = totalCols

  const paperKey =
    fmt.paperSize === 'custom' ? 'letter' : fmt.paperSize

  sheet.pageSetup.orientation = fmt.orientation
  sheet.pageSetup.paperSize = EXCEL_PAPER_SIZE[paperKey]
  sheet.pageSetup.margins = {
    left: +(marginsMm.left / 25.4).toFixed(3),
    right: +(marginsMm.right / 25.4).toFixed(3),
    top: +(marginsMm.top / 25.4).toFixed(3),
    bottom: +(marginsMm.bottom / 25.4).toFixed(3),
    header: 0.2,
    footer: 0.2,
  }
  sheet.pageSetup.horizontalCentered = true
  const isExtraOccasion = Boolean(suguan.extraOccasion)
  sheet.pageSetup.fitToPage = true
  sheet.pageSetup.fitToWidth = 1
  sheet.pageSetup.fitToHeight = 0

  const mmToExcel = (mm: number) => Math.max(3, Math.round((mm / 25.4) * 96 / 7))
  const widths = [
    mmToExcel(layout.noColWidthMm),
    mmToExcel(layout.nameColWidthMm),
    ...events.map(() => mmToExcel(layout.eventColWidthMm)),
  ]
  sheet.columns = widths.map((w, i) => ({
    width: w,
    key: `c_${i + 1}`,
  }))

  const firstTableHeaderRow = isExtraOccasion ? 4 : 2
  const secondTableHeaderRow = firstTableHeaderRow + 1
  const headerRow1 = firstTableHeaderRow
  const headerRow2 = secondTableHeaderRow
  const fontName = isExtraOccasion ? 'Book Antiqua' : undefined
  const font = (size: number, bold = false) => ({
    ...(fontName ? { name: fontName } : {}),
    size,
    bold,
  })

  if (isExtraOccasion) {
    const heading = extraOccasionSheetHeading(suguan)
    const headingRows = [
      {
        text: heading.locale,
        size: EXTRA_OCCASION_LOCALE_FONT_SIZE_PT,
        bold: false,
        height:
          EXTRA_OCCASION_LOCALE_FONT_SIZE_PT * 1.2 +
          EXTRA_OCCASION_LOCALE_FONT_SIZE_PT * 0.6,
      },
      {
        text: heading.title,
        size: EXTRA_OCCASION_TITLE_FONT_SIZE_PT,
        bold: true,
        height:
          EXTRA_OCCASION_TITLE_FONT_SIZE_PT * 1.2 +
          EXTRA_OCCASION_LOCALE_FONT_SIZE_PT * 0.6,
      },
      {
        text: heading.subtitle,
        size: EXTRA_OCCASION_SUBTITLE_FONT_SIZE_PT,
        bold: false,
        height: EXTRA_OCCASION_SUBTITLE_FONT_SIZE_PT * 1.2 + 6,
      },
    ]
    headingRows.forEach((row, index) => {
      const excelRow = index + 1
      sheet.mergeCells(excelRow, 1, excelRow, lastCol)
      const cell = sheet.getCell(excelRow, 1)
      cell.value = row.text
      cell.font = font(row.size, row.bold)
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
      sheet.getRow(excelRow).height = row.height
    })
  } else {
    sheet.mergeCells(1, 1, 1, lastCol)
    const titleCell = sheet.getCell(1, 1)
    titleCell.value = suguanSheetTitle(suguan)
    titleCell.font = { bold: true, size: fs.titleFontSize, family: 2 }
    titleCell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
    titleCell.border = fullBorder()
    sheet.getRow(1).height = fs.titleRowHeight
  }

  sheet.pageSetup.printTitlesRow = isExtraOccasion
    ? `${firstTableHeaderRow}:${secondTableHeaderRow}`
    : '1:3'

  events.forEach((event, i) => {
    const labelCell = sheet.getCell(headerRow1, 3 + i)
    labelCell.value = isExtraOccasion
      ? `${eventTypeLabel(event.type, event.label)}\n${formatEventDate(event)}`
      : eventTypeLabel(event.type, event.label)
    labelCell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: {
        argb: `FF${
          isExtraOccasion
            ? PAGSASANAY_FILL
            : eventFill(event.type, accent.pagtupadFill.slice(1))
        }`,
      },
    }
    labelCell.font = font(
      isExtraOccasion ? EXTRA_OCCASION_HEADER_FONT_SIZE_PT : fs.headerFontSize,
      true,
    )
    labelCell.alignment = {
      horizontal: 'center',
      vertical: 'middle',
      wrapText: isExtraOccasion,
    }
    labelCell.border = fullBorder()
    if (isExtraOccasion) {
      sheet.mergeCells(headerRow1, 3 + i, headerRow2, 3 + i)
    } else {
      const dateCell = sheet.getCell(headerRow2, 3 + i)
      dateCell.value = formatEventDate(event)
      dateCell.font = { bold: true, size: fs.headerFontSize }
      dateCell.alignment = { horizontal: 'center', vertical: 'middle' }
      dateCell.fill = labelCell.fill
      dateCell.border = fullBorder()
    }
  })

  for (const col of [1, 2]) {
    const cell = sheet.getCell(headerRow1, col)
    cell.font = isExtraOccasion
      ? font(fs.headerFontSize, true)
      : { bold: true }
    cell.alignment = { horizontal: 'center', vertical: 'middle' }
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: {
        argb: `FF${isExtraOccasion ? PAGSASANAY_FILL : HEADER_FILL}`,
      },
    }
    cell.border = fullBorder()
    sheet.mergeCells(headerRow1, col, headerRow2, col)
    sheet.getCell(headerRow2, col).border = fullBorder()
  }

  sheet.getRow(headerRow1).height = isExtraOccasion ? 15 : fs.headerRowHeight
  sheet.getRow(headerRow2).height = isExtraOccasion ? 15 : fs.headerRowHeight
  sheet.getCell(headerRow1, 1).value = isExtraOccasion ? 'Blg.' : 'No.'
  sheet.getCell(headerRow1, 2).value = isExtraOccasion
    ? extraOccasionNameHeader(suguan)
    : 'Pangalan'

  let rn = secondTableHeaderRow + 1
  const sections = layout.sections
  for (let si = 0; si < sections.length; si++) {
    const section = sections[si]

    // A combined Extra Occasion's second choir starts a fresh printed page.
    // ExcelJS breaks *below* the row it is called on, so it goes on the last row
    // of the previous choir, leaving this heading at the top of the new page.
    if (section.pageBreakBefore && rn > 1) sheet.getRow(rn - 1).addPageBreak()

    const labelCell = sheet.getCell(rn, 2)
    labelCell.value =
      isExtraOccasion &&
      (section.headingType === 'schedule' || section.headingType === 'service')
        ? section.label.toLocaleUpperCase()
        : section.label
    labelCell.font = isExtraOccasion
      ? font(
          section.headingType === 'voice'
            ? EXTRA_OCCASION_VOICE_FONT_SIZE_PT
            : 11,
          true,
        )
      : { bold: true, size: fs.headerFontSize, family: 2 }
    labelCell.alignment = {
      horizontal:
        isExtraOccasion && section.headingType === 'voice'
          ? 'left'
          : 'center',
      vertical: 'middle',
    }
    if (
      isExtraOccasion &&
      (section.headingType === 'schedule' || section.headingType === 'service')
    ) {
      for (let col = 1; col <= lastCol; col++) {
        sheet.getCell(rn, col).fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: `FF${PAGSASANAY_FILL}` },
        }
      }
    } else if (!isExtraOccasion) {
      labelCell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: `FF${accent.scheduleFill.slice(1)}` },
      }
    }
    for (let col = 1; col <= lastCol; col++) {
      sheet.getCell(rn, col).border = fullBorder()
    }
    sheet.getRow(rn).height = layout.sectionLabelRowH / PT_TO_MM
    rn++

    for (const row of section.rows) {
      const noCell = sheet.getCell(rn, 1)
      noCell.value = row.no
      noCell.font = font(
        isExtraOccasion
          ? EXTRA_OCCASION_NUMBER_FONT_SIZE_PT
          : fs.headerFontSize,
      )
      noCell.alignment = { horizontal: 'center', vertical: 'middle' }
      const nameCell = sheet.getCell(rn, 2)
      if (
        typeof row.name === 'string' &&
        row.name.endsWith(' - OIC')
      ) {
        nameCell.value = {
          richText: [
            {
              text: row.name.slice(0, -6),
              font: font(layout.nameFontSize),
            },
            {
              text: row.name.slice(-6),
              font: font(layout.nameFontSize, true),
            },
          ],
        }
      } else {
        nameCell.value = row.name
        nameCell.font = font(layout.nameFontSize)
      }
      nameCell.alignment = { horizontal: 'left', vertical: 'middle' }
      for (let col = 1; col <= lastCol; col++) {
        sheet.getCell(rn, col).border = {
          top: thinBorder(),
          left: thinBorder(),
          right: thinBorder(),
          bottom: thinBorder(),
        }
      }
      sheet.getRow(rn).height = layout.bodyRowH / PT_TO_MM
      rn++
    }
  }

  const { pmName, destinadoName } = resolveSignatureNames(suguan, members)
  const { sig } = layout
  // Excel row heights are in points, so convert the shared millimetre geometry.
  const sigGapPt = sig.gapMm / PT_TO_MM
  const sigNameRowPt = sig.nameRowMm / PT_TO_MM
  const sigRoleRowPt = sig.roleRowMm / PT_TO_MM

  let lastContentRow = rn - 1
  if (suguan.extraOccasion?.showFooterSignatories !== false) {
    // Breathing room so the signature block is not flush against the table above.
    sheet.getRow(rn).height = sigGapPt
    const sigRow = rn + 1
    const pmCell = sheet.getCell(sigRow, 2)
    pmCell.value = pmName || ''
    pmCell.font = font(sig.nameFontSizePt, true)
    pmCell.alignment = { horizontal: 'center', vertical: 'middle' }
    const destCell = sheet.getCell(sigRow, lastCol)
    destCell.value = destinadoName || ''
    destCell.font = font(sig.nameFontSizePt, true)
    destCell.alignment = { horizontal: 'center', vertical: 'middle' }
    sheet.getRow(sigRow).height = sigNameRowPt

    const pmRole = sheet.getCell(sigRow + 1, 2)
    pmRole.value = 'PANGULONG MANG-AAWIT'
    pmRole.font = font(sig.roleFontSizePt)
    pmRole.alignment = { horizontal: 'center', vertical: 'top' }
    const destRole = sheet.getCell(sigRow + 1, lastCol)
    destRole.value = 'DESTINADO'
    destRole.font = font(sig.roleFontSizePt)
    destRole.alignment = { horizontal: 'center', vertical: 'top' }
    sheet.getRow(sigRow + 1).height = sigRoleRowPt
    lastContentRow = sigRow + 1
  }

  sheet.pageSetup.printArea = `A1:${colLetter(lastCol)}${lastContentRow}`

  const buffer = await workbook.xlsx.writeBuffer()
  return new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
}

export async function exportSuguanExcel(
  suguan: Suguan,
  members: SheetMembers[],
  docFormat?: SuguanDocFormat | null,
  filename?: string,
): Promise<void> {
  const blob = await createSuguanExcelBlob(suguan, members, docFormat)
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename ?? suguanFileName(suguan, 'xlsx')
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

export interface SuguanPageEstimate {
  pages: number
  rowsPerPage: number
}

export function estimateSuguanPages(
  suguan: Suguan,
  members: SheetMembers[],
  docFormat?: SuguanDocFormat | null,
): SuguanPageEstimate {
  const layout = computeSuguanLayout(suguan, members, docFormat)
  return { pages: layout.pageCount, rowsPerPage: layout.rowsPerPage }
}