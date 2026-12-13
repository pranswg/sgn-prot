import type { DocFontSize, SuguanDocFormat, SuguanGroup } from './suguan'

export interface KoroCell {
  memberId: string | null
  firstName: string
  voicePosition: string
  /**
   * A reserved, non-member seat such as "Organ". It prints in place of a name
   * and is never filled by a member; blank means an ordinary seat.
   */
  label?: string
}

export interface KoroRow {
  id: string
  cells: KoroCell[]
}

export interface KoroTable {
  id: string
  title: string
  /** This table's own service date (`YYYY-MM-DD`) and time; the weekday is derived from the date. */
  date: string
  time: string
  /**
   * This table's own organist. Empty/absent prints no Organista section on
   * this table's exported Suguan sheet. Legacy documents without the field
   * fall back to the document-level `organistMemberId` (seeded per table by
   * `normalizeKoroDocument`).
   */
  organistMemberId?: string
  rows: KoroRow[]
}

export interface KoroDocument {
  id: string
  title: string
  date: string
  serviceDay?: string
  serviceTime?: string
  /**
   * Legacy document-wide organist, superseded by each table's own
   * `organistMemberId`. Kept so documents saved before per-table organists
   * still resolve one (see `normalizeKoroDocument`).
   */
  organistMemberId?: string
  /** Destinado name printed on exported Suguan sheets (signature block). */
  destinadoName?: string
  exportFontSize?: Exclude<DocFontSize, 'custom'>
  /**
   * Document-setup formats (paper size, orientation, margins, scaling,
   * font) for the seating-chart and Suguan-sheet exports. Absent on legacy
   * documents: the resolvers in `lib/koro` derive them from the historical
   * Legal defaults plus `exportFontSize`.
   */
  seatingDocFormat?: SuguanDocFormat
  suguanDocFormat?: SuguanDocFormat
  group: SuguanGroup
  tables: KoroTable[]
  createdAt: string
  updatedAt: string
}
