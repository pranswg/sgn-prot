import type { FileChild } from 'docx'
import type { KoroDocument, KoroTable } from '@/core/types/koro'
import type { KoroRosterEntry, KoroSuguanVoiceSection } from '@/lib/koro'
import type { VoicePosition } from '@/core/types/suguan'
import {
  FONT_SIZE_PRESETS,
  docMarginsMm,
  docPaperDimensionsMm,
  resolveFontSizePreset,
  resolveSignatureNames,
  type SignatureNames,
} from '@/lib/suguanUtils'
import { suguanSheetAccent } from '@/lib/suguanExport'
import {
  balanceKoroVoiceSections,
  buildKoroTableVoiceSections,
  formatKoroTime,
  koroDayLabel,
  koroSuguanDocFormat,
} from '@/lib/koro'
import { formatDateLongDate } from '@/lib/format'
import {
  exportFileName,
  koroExportDocumentName,
} from '@/lib/exportNaming'

type PanelRow =
  | { kind: 'voice'; section: KoroSuguanVoiceSection }
  | { kind: 'member'; name: string; number: number }

const toTwips = (mm: number) => Math.max(1, Math.round((mm * 1440) / 25.4))

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

/**
 * The Koro printed as a Choir Suguan sheet, in Word — the editable twin of
 * `exportKoroAsSuguanPdf`: every table is its own sheet with its own date
 * band and balanced voice panels, followed by the organist row and the
 * signatory line.
 */
export async function exportKoroAsSuguanDocx(
  document: KoroDocument,
  members: KoroRosterEntry[],
  voices: VoicePosition[] = [],
  filename?: string,
  signatureNames?: SignatureNames,
): Promise<void> {
  const blob = await createKoroSuguanDocxBlob(
    document,
    members,
    voices,
    signatureNames,
  )
  downloadBlob(
    blob,
    filename ??
      exportFileName(
        koroExportDocumentName(document.title, 'suguan'),
        'docx',
      ),
  )
}

export async function createKoroSuguanDocxBlob(
  document: KoroDocument,
  members: KoroRosterEntry[],
  voices: VoicePosition[] = [],
  signatureNames?: SignatureNames,
): Promise<Blob> {
  const {
    AlignmentType,
    BorderStyle,
    Document,
    Packer,
    PageOrientation,
    Paragraph,
    ShadingType,
    Table,
    TableCell,
    TableLayoutType,
    TableRow,
    TextRun,
    VerticalAlign,
    WidthType,
  } = await import('docx')

  const fmt = koroSuguanDocFormat(document)
  const dimensions = docPaperDimensionsMm(fmt)
  const margins = docMarginsMm(fmt)
  const contentWidthTwips = toTwips(
    dimensions.width - margins.left - margins.right,
  )
  const halfTwips = Math.floor(contentWidthTwips / 2)
  const numberTwips = toTwips(9)
  const signatureTwips = toTwips(20)
  const nameTwips = halfTwips - numberTwips - signatureTwips
  const columnWidths = [
    numberTwips,
    nameTwips,
    signatureTwips,
    numberTwips,
    nameTwips,
    signatureTwips,
  ]

  const title = document.title.trim() || 'SPECIAL OCCASION'
  const fontPreset = resolveFontSizePreset(fmt)
  const fontScale =
    fontPreset.bodyFontSize / FONT_SIZE_PRESETS.normal.bodyFontSize
  const spacingMm =
    (((fmt.tableSpacingBeforePt ?? 0) + (fmt.tableSpacingAfterPt ?? 0)) *
      25.4) /
    72
  const accent = suguanSheetAccent(document.group)
  const organistForTable = (table: KoroTable) =>
    members.find(
      (member) =>
        member.id ===
        (table.organistMemberId ?? document.organistMemberId ?? ''),
    )
  const sig =
    signatureNames ??
    resolveSignatureNames(
      { dutyRoles: [], destinadoName: document.destinadoName },
      members,
    )

  const line = { style: BorderStyle.SINGLE, size: 4, color: '000000' }
  const borders = {
    top: line,
    bottom: line,
    left: line,
    right: line,
    insideHorizontal: line,
    insideVertical: line,
  }

  const makeCell = (
    text: string,
    widthTwips: number,
    settings: {
      bold?: boolean
      fill?: string
      sizePt?: number
      align?: 'left' | 'center' | 'right'
      columnSpan?: number
    } = {},
  ) =>
    new TableCell({
      width: { size: widthTwips, type: WidthType.DXA },
      columnSpan: settings.columnSpan,
      verticalAlign: VerticalAlign.CENTER,
      margins: { top: 30, bottom: 30, left: 60, right: 60 },
      shading: settings.fill
        ? { type: ShadingType.CLEAR, fill: settings.fill.replace('#', '') }
        : undefined,
      borders,
      children: [
        new Paragraph({
          alignment:
            settings.align === 'left'
              ? AlignmentType.LEFT
              : settings.align === 'right'
                ? AlignmentType.RIGHT
                : AlignmentType.CENTER,
          spacing: { before: 0, after: 0 },
          children: text
            ? [
                new TextRun({
                  text,
                  bold: settings.bold,
                  size: Math.round(
                    (settings.sizePt ?? fontPreset.bodyFontSize) * 2,
                  ),
                }),
              ]
            : [],
        }),
      ],
    })

  type PanelCell = { text: string; bold?: boolean; align?: 'left' | 'center' }
  const panelRow = (
    left: PanelRow | undefined,
    right: PanelRow | undefined,
    rowHeightMm: number,
  ) => {
    const cellsFor = (row: PanelRow | undefined): PanelCell[] => {
      if (row?.kind === 'voice') {
        return [
          { text: '' },
          { text: row.section.label, bold: true, align: 'left' },
          { text: '' },
        ]
      }
      if (row?.kind === 'member') {
        return [
          { text: `${row.number}.` },
          { text: row.name, align: 'left' },
          { text: '' },
        ]
      }
      return [{ text: '' }, { text: '' }, { text: '' }]
    }
    const widths = [numberTwips, nameTwips, signatureTwips]
    return new TableRow({
      cantSplit: true,
      height: { value: toTwips(rowHeightMm + spacingMm), rule: 'atLeast' },
      children: [...cellsFor(left), ...cellsFor(right)].map((cell, index) =>
        makeCell(cell.text, widths[index % 3], {
          bold: cell.bold,
          align: cell.align,
          sizePt: cell.bold
            ? fontPreset.headerFontSize
            : fontPreset.bodyFontSize,
        }),
      ),
    })
  }

  const makeSheet = (table: KoroTable, firstPage: boolean): FileChild[] => {
    const choirTitle = (table.title ?? '').trim() || 'PRINCIPAL CHOIR'
    const dateLabel = table.date ? formatDateLongDate(table.date) : ''
    const serviceDay = koroDayLabel(table.date)
    const serviceTime =
      (table.time ?? '').trim() || document.serviceTime?.trim() || '06:00'
    const sections = buildKoroTableVoiceSections(table, members, voices)
    const [leftSections, rightSections] = balanceKoroVoiceSections(sections)
    const rowsForSections = (list: KoroSuguanVoiceSection[]): PanelRow[] =>
      list.flatMap((section) => [
        { kind: 'voice' as const, section },
        ...section.members.map((name, index) => ({
          kind: 'member' as const,
          name,
          number: index + 1,
        })),
      ])
    const leftRows = rowsForSections(leftSections)
    const rightRows = rowsForSections(rightSections)
    const rowCount = Math.max(leftRows.length, rightRows.length, 1)
    const organist = organistForTable(table)

    // The title header keeps its own classic fonts (Arial bold headings,
    // Times italic occasion) while the body uses the Word default font.
    const heading = (text: string, sizePt: number, opts: { italic?: boolean; font?: string; pageBreakBefore?: boolean }) =>
      new Paragraph({
        alignment: AlignmentType.CENTER,
        pageBreakBefore: opts.pageBreakBefore,
        spacing: { before: 0, after: 40 },
        children: [
          new TextRun({
            text,
            bold: true,
            italics: opts.italic,
            size: Math.round(sizePt * 2),
            font: opts.font,
          }),
        ],
      })

    const children: FileChild[] = [
      heading('SUGUAN NG MGA MANG-AAWIT', fontPreset.titleFontSize, {
        font: 'Arial',
        pageBreakBefore: !firstPage,
      }),
      heading(title.toUpperCase(), fontPreset.titleFontSize, {
        italic: true,
        font: 'Times New Roman',
      }),
      heading(choirTitle.toUpperCase(), fontPreset.headerFontSize, {
        font: 'Arial',
      }),
    ]

    const dateBandWidths = [
      Math.floor(contentWidthTwips * 0.4),
      Math.floor(contentWidthTwips * 0.2),
      contentWidthTwips -
        Math.floor(contentWidthTwips * 0.4) -
        Math.floor(contentWidthTwips * 0.2),
    ]
    children.push(
      new Table({
        width: { size: contentWidthTwips, type: WidthType.DXA },
        columnWidths: dateBandWidths,
        layout: TableLayoutType.FIXED,
        borders,
        rows: [
          new TableRow({
            cantSplit: true,
            height: { value: toTwips(10 * fontScale), rule: 'atLeast' },
            children: [
              makeCell(`PETSA: ${dateLabel}`, dateBandWidths[0], {
                bold: true,
                fill: accent.pagtupadFill,
                sizePt: fontPreset.headerFontSize,
                align: 'left',
              }),
              makeCell(serviceDay.toUpperCase(), dateBandWidths[1], {
                bold: true,
                fill: accent.pagtupadFill,
                sizePt: fontPreset.headerFontSize,
              }),
              makeCell(formatKoroTime(serviceTime), dateBandWidths[2], {
                bold: true,
                fill: accent.pagtupadFill,
                sizePt: fontPreset.headerFontSize,
                align: 'right',
              }),
            ],
          }),
        ],
      }),
    )

    const headerLabels = ['Blg.', 'Pangalan', 'Lagda']
    const rows: InstanceType<typeof TableRow>[] = [
      new TableRow({
        cantSplit: true,
        height: { value: toTwips(7 * fontScale), rule: 'atLeast' },
        children: [...headerLabels, ...headerLabels].map((label, index) =>
          makeCell(label, columnWidths[index], {
            bold: true,
            sizePt: fontPreset.headerFontSize,
          }),
        ),
      }),
    ]
    for (let index = 0; index < rowCount; index += 1) {
      const left = leftRows[index]
      const right = rightRows[index]
      const isVoiceRow =
        left?.kind === 'voice' || right?.kind === 'voice'
      rows.push(
        panelRow(left, right, (isVoiceRow ? 6 : 5.8) * fontScale),
      )
    }
    if (organist) {
      rows.push(
        panelRow(
          {
            kind: 'voice',
            section: { voicePosition: '', label: 'ORGANISTA', members: [] },
          },
          undefined,
          6 * fontScale,
        ),
      )
      rows.push(
        panelRow(
          {
            kind: 'member',
            name: `${organist.lastName}, ${organist.firstName}`,
            number: 1,
          },
          undefined,
          5.8 * fontScale,
        ),
      )
    }

    const signatureCell = (label: string, name: string) =>
      new TableCell({
        width: { size: halfTwips, type: WidthType.DXA },
        columnSpan: 3,
        verticalAlign: VerticalAlign.BOTTOM,
        margins: { top: 60, bottom: 60, left: 80, right: 80 },
        borders,
        children: [
          ...(name
            ? [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: {
                    before: Math.round(7 * fontScale * 20),
                    after: 40,
                  },
                  children: [
                    new TextRun({
                      text: name,
                      bold: true,
                      size: Math.round(fontPreset.bodyFontSize * 2),
                    }),
                  ],
                }),
              ]
            : []),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: {
              before: Math.round((name ? 7 : 14) * fontScale * 20),
              after: 40,
            },
            border: {
              top: { style: BorderStyle.SINGLE, size: 4, color: '000000' },
            },
            children: [
              new TextRun({
                text: label,
                size: Math.round(fontPreset.smallFontSize * 2),
              }),
            ],
          }),
        ],
      })
    rows.push(
      new TableRow({
        cantSplit: true,
        height: { value: toTwips(17 * fontScale), rule: 'atLeast' },
        children: [
          signatureCell('PANGULONG MANG-AAWIT', sig.pmName),
          signatureCell('DESTINADO', sig.destinadoName),
        ],
      }),
    )

    children.push(
      new Table({
        width: { size: contentWidthTwips, type: WidthType.DXA },
        columnWidths,
        layout: TableLayoutType.FIXED,
        borders,
        rows,
      }),
    )
    return children
  }

  const children: FileChild[] = []
  document.tables.forEach((table, index) => {
    children.push(...makeSheet(table, index === 0))
  })

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            size:
              fmt.orientation === 'landscape'
                ? {
                    width: toTwips(
                      Math.min(dimensions.width, dimensions.height),
                    ),
                    height: toTwips(
                      Math.max(dimensions.width, dimensions.height),
                    ),
                    orientation: PageOrientation.LANDSCAPE,
                  }
                : {
                    width: toTwips(dimensions.width),
                    height: toTwips(dimensions.height),
                    orientation: PageOrientation.PORTRAIT,
                  },
            margin: {
              top: toTwips(margins.top),
              bottom: toTwips(margins.bottom),
              left: toTwips(margins.left),
              right: toTwips(margins.right),
            },
          },
        },
        children,
      },
    ],
  })

  return Packer.toBlob(doc)
}
