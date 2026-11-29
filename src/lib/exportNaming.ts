/**
 * One filename convention for every export-compatible feature in the app.
 *
 *   {Document Name} - {YYYYMMDD}_{hh-mmAMPM}.{extension}
 *
 * e.g. `Women Choir Suguan - Midweek - Pagsamba - 20261008_07-00PM.pdf`
 *
 * The document name comes first because it is what the user recognises in a
 * download folder; the timestamp only disambiguates two exports of the same
 * document and therefore sits last. Every name also states the module it came
 * from, and the choir tag where both choirs can export the same kind of
 * document.
 *
 * The timestamp is Philippine time on purpose (like every date in the app) and
 * the document name is sanitised so the generated file never trips an
 * operating-system filename rule. Every export that downloads a file builds its
 * name through `exportFileName` — never a hand-rolled stamp — so a new export
 * follows the convention by construction.
 */
import type { SuguanCoverageTemplate, SuguanGroup } from '@/core/types/suguan'
import type { Choir } from '@/core/types/member'
import { CHOIR_LABELS } from './choirs'
import { filenameTimestampPHT, formatDateKey, isDateKey } from './phDate'

/** Characters Windows and other platforms reject inside a filename. */
const UNSAFE_FILENAME_CHARS = /[<>:"/\\|?*]+/g

/**
 * Keeps the human-readable document name but strips the characters a file
 * system would reject (`<>:"/\|?*`). Consecutive collapsed spaces avoid
 * doubled gaps around a removed character.
 */
export function sanitizeExportName(name: string): string {
  return name.replace(UNSAFE_FILENAME_CHARS, ' ').replace(/\s+/g, ' ').trim()
}

/**
 * Builds a fully-formed export filename:
 * `{Document Name} - {timestamp}.{ext}`.
 *
 * `timestamp` defaults to the PHT stamp captured when the name is built, so a
 * preview dialog can build the name up front and re-use the same value when
 * the export actually downloads (the saved file then matches what the user
 * confirmed).
 */
export function exportFileName(
  documentName: string,
  ext: string,
  timestamp = filenameTimestampPHT(),
): string {
  const extension = ext.replace(/^\./, '').toLowerCase()
  return `${sanitizeExportName(documentName)} - ${timestamp}.${extension}`
}

/**
 * The coverage word in a Choir Suguan filename: the printed sheet covers a
 * midweek pair, a weekend pair, or one full week, and two exports of the same
 * service type are otherwise indistinguishable. An unknown template yields an
 * empty label so the segment is simply omitted.
 */
export function coverageExportLabel(
  template: SuguanCoverageTemplate | null | undefined,
): string {
  if (template === 'midweek-2w') return 'Midweek'
  if (template === 'weekend-2w') return 'Weekend'
  if (template === 'one-week') return 'One Week'
  return ''
}

/**
 * `AWS Attendance - Sunday Service` — the attendance sheet's module-first
 * document name. The title is optional; a blank one leaves the choir tag.
 */
export function attendanceExportDocumentName(
  title: string,
  choir: Choir = 'aws',
): string {
  const base = `${CHOIR_LABELS[choir]} Attendance`
  const name = title.trim()
  return name ? `${base} - ${name}` : base
}

/** `AWS Nagsasanay Attendance`, `PNK Nagsasanay Attendance`. */
export function traineeAttendanceExportDocumentName(
  choir: Choir = 'aws',
): string {
  return `${CHOIR_LABELS[choir]} Nagsasanay Attendance`
}

/**
 * `Koro Seating - {title}` / `Koro Suguan - {title}` — a Koro document is one
 * saved chart, so the chart's title is the part that tells two exports apart.
 */
export function koroExportDocumentName(
  title: string,
  kind: 'seating' | 'suguan',
): string {
  const base = kind === 'seating' ? 'Koro Seating' : 'Koro Suguan'
  const name = title.trim()
  return name ? `${base} - ${name}` : base
}

/**
 * `Dec 12, 2026 Wedding Suguan` — an Extra Occasion is a one-off event, so its
 * Pagtupad date leads the name. A blank name falls back to the generic
 * `Extra Occasion Suguan`, and an absent date drops the prefix entirely.
 */
export function extraOccasionExportDocumentName(
  occasionName: string,
  pagtupadDate?: string,
): string {
  const name = occasionName.trim()
  const document = name ? `${name} Suguan` : 'Extra Occasion Suguan'
  return isDateKey(pagtupadDate)
    ? `${formatDateKey(pagtupadDate)} ${document}`
    : document
}

/**
 * The gender word used in Suguan document names, e.g. `Women Choir` for the
 * singing sheet's group. Reads the same `babae` / `lalaki` / `mixed` values
 * the rest of the app maps Chromatically to sheet accents.
 */
export function suguanExportGroupLabel(group: SuguanGroup): string {
  if (group === 'lalaki') return 'Men Choir'
  if (group === 'mixed') return 'Mixed Choir'
  return 'Women Choir'
}

/**
 * The gender word for a Master List spreadsheet that exports one gender; an
 * "everyone" export returns an empty label so the name becomes plain
 * `{AWS|PNK} Master List` (no "Mixed Choir" — the directory is the full
 * roster).
 */
export function masterListExportGroupLabel(
  gender: 'all' | 'male' | 'female',
): string {
  if (gender === 'female') return 'Women Choir'
  if (gender === 'male') return 'Men Choir'
  return ''
}

/**
 * `AWS Master List`, `PNK Women Choir Master List`, … — the full human-readable
 * document name for a directory spreadsheet.
 *
 * The choir prefix is not decoration: both choirs export a Master List, and an
 * untagged file could not be told apart once it left the app.
 */
export function masterListExportDocumentName(
  gender: 'all' | 'male' | 'female',
  choir: Choir = 'aws',
): string {
  const group = masterListExportGroupLabel(gender)
  const base = group ? `${group} Master List` : 'Master List'
  return `${CHOIR_LABELS[choir]} ${base}`
}