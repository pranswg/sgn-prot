import type { Suguan, SuguanDocFormat } from '@/core/types/suguan'
import {
  computeSuguanLayout,
  EXTRA_OCCASION_HEADER_FONT_SIZE_PT,
  EXTRA_OCCASION_FILL,
  EXTRA_OCCASION_LOCALE_FONT_SIZE_PT,
  EXTRA_OCCASION_NUMBER_FONT_SIZE_PT,
  EXTRA_OCCASION_SCHEDULE_FONT_SIZE_PT,
  EXTRA_OCCASION_SUBTITLE_FONT_SIZE_PT,
  EXTRA_OCCASION_TITLE_FONT_SIZE_PT,
  EXTRA_OCCASION_VOICE_FONT_SIZE_PT,
  suguanSheetAccent,
  type SheetMembers,
} from '@/lib/suguanExport'
import {
  eventTypeLabel,
  extraOccasionSheetHeading,
  formatEventDate,
  isPnkSuguan,
  resolveSignatureNames,
  suguanFileName,
  suguanSheetTitle,
} from '@/lib/suguanUtils'
import { createPnkSuguanDocxBlob } from './pnkSuguanDocxExport'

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

export async function exportSuguanDocx(
  suguan: Suguan,
  members: SheetMembers[],
  docFormat?: SuguanDocFormat | null,
  filename?: string,
): Promise<void> {
  const blob = await createSuguanDocxBlob(suguan, members, docFormat)
  downloadBlob(blob, filename ?? suguanFileName(suguan, 'docx'))
}

export async function createSuguanDocxBlob(
  suguan: Suguan,
  members: SheetMembers[],
  docFormat?: SuguanDocFormat | null,
): Promise<Blob> {
  if (isPnkSuguan(suguan)) {
    return createPnkSuguanDocxBlob(suguan, members, docFormat)
  }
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
  const layout = computeSuguanLayout(suguan, members, docFormat)
  const totalWidth = layout.paperWidthMm - layout.margins.left - layout.margins.right
  const toTwips = (mm: number) => Math.max(1, Math.round((mm * 1440) / 25.4))
  const columnWidthsMm = [
    layout.noColWidthMm,
    layout.nameColWidthMm,
    ...layout.events.map(() => layout.eventColWidthMm),
  ]
  const columnWidths = columnWidthsMm.map(toTwips)
  const totalWidthTwips = toTwips(totalWidth)
  const isExtraOccasion = Boolean(suguan.extraOccasion)
  const paragraphSpacing = {
    before: Math.round((layout.fmt.tableSpacingBeforePt ?? 0) * 20),
    after: Math.round((layout.fmt.tableSpacingAfterPt ?? 0) * 20),
  }
  const occasionHeading = isExtraOccasion
    ? extraOccasionSheetHeading(suguan)
    : null
  const fontName = isExtraOccasion ? 'Book Antiqua' : undefined
  const border = {
    style: BorderStyle.SINGLE,
    size: 4,
    color: '000000',
  }
  const borders = {
    top: border,
    bottom: border,
    left: border,
    right: border,
    insideHorizontal: border,
    insideVertical: border,
  }
  const accent = suguanSheetAccent(suguan.group)
  const makeCell = (
    text: string,
    width: number,
    options: {
      bold?: boolean
      fill?: string
      align?: typeof AlignmentType[keyof typeof AlignmentType]
      size?: number
      compact?: boolean
      /** Starts this cell's text on a fresh page (a combined occasion's choir). */
      pageBreakBefore?: boolean
    } = {},
  ) =>
    new TableCell({
      width: { size: width, type: WidthType.DXA },
      verticalAlign: VerticalAlign.CENTER,
      margins: {
        top: options.compact ? 15 : 55,
        bottom: options.compact ? 15 : 55,
        left: 70,
        right: 70,
      },
      shading: options.fill
        ? { type: ShadingType.CLEAR, fill: options.fill }
        : undefined,
      children: text.split('\n').map(
        (line, index) =>
          new Paragraph({
            alignment: options.align ?? AlignmentType.CENTER,
            pageBreakBefore: index === 0 && options.pageBreakBefore === true,
            children: [
              new TextRun({
                text: line,
                bold: options.bold,
                size: options.size ?? 18,
                font: fontName,
              }),
            ],
          }),
      ),
    })
  const header = new TableRow({
    tableHeader: true,
    children: [
      makeCell(isExtraOccasion ? 'Blg.' : 'No.', columnWidths[0], {
        bold: true,
        fill: isExtraOccasion ? EXTRA_OCCASION_FILL.slice(1) : 'F2F2F2',
        size: isExtraOccasion ? EXTRA_OCCASION_HEADER_FONT_SIZE_PT * 2 : 18,
        compact: isExtraOccasion,
      }),
      makeCell(
        isExtraOccasion ? 'PANGALAN' : 'Pangalan',
        columnWidths[1],
        {
        bold: true,
        fill: isExtraOccasion ? EXTRA_OCCASION_FILL.slice(1) : 'F2F2F2',
        size: isExtraOccasion ? EXTRA_OCCASION_HEADER_FONT_SIZE_PT * 2 : 18,
        compact: isExtraOccasion,
        },
      ),
      ...layout.events.map((event, index) =>
        makeCell(
          `${eventTypeLabel(event.type, event.label)}\n${formatEventDate(event)}`,
          columnWidths[index + 2],
          {
            bold: true,
            size: isExtraOccasion ? EXTRA_OCCASION_HEADER_FONT_SIZE_PT * 2 : 18,
            compact: isExtraOccasion,
            fill:
              event.type === 'pagsasanay'
                ? EXTRA_OCCASION_FILL.slice(1)
                  : isExtraOccasion
                    ? EXTRA_OCCASION_FILL.slice(1)
                    : accent.pagtupadFill.slice(1),
          },
        ),
      ),
    ],
  })
  const rows = [header]
  layout.sections.forEach((section) => {
    const voiceHeading =
      isExtraOccasion && section.headingType === 'voice'
    rows.push(
      new TableRow({
        children: [
          makeCell('', columnWidths[0], {
            compact: isExtraOccasion,
            pageBreakBefore: section.pageBreakBefore === true,
            fill:
              !isExtraOccasion ||
              section.headingType === 'schedule' ||
              section.headingType === 'service'
                ? isExtraOccasion
                  ? EXTRA_OCCASION_FILL.slice(1)
                  : accent.scheduleFill.slice(1)
                : undefined,
          }),
          makeCell(
            isExtraOccasion &&
            (section.headingType === 'schedule' ||
              section.headingType === 'service')
              ? section.label.toLocaleUpperCase()
              : section.label,
            columnWidths[1],
            {
              bold: true,
              size: isExtraOccasion
                ? (voiceHeading
                    ? EXTRA_OCCASION_VOICE_FONT_SIZE_PT
                    : EXTRA_OCCASION_SCHEDULE_FONT_SIZE_PT) * 2
                : 18,
              compact: isExtraOccasion,
              fill:
                !isExtraOccasion ||
                section.headingType === 'schedule' ||
                section.headingType === 'service'
                  ? isExtraOccasion
                    ? EXTRA_OCCASION_FILL.slice(1)
                    : accent.scheduleFill.slice(1)
                  : undefined,
              align: voiceHeading ? AlignmentType.LEFT : AlignmentType.CENTER,
            },
          ),
          ...layout.events.map((_, index) =>
            makeCell('', columnWidths[index + 2], {
              compact: isExtraOccasion,
              fill:
                !isExtraOccasion ||
                section.headingType === 'schedule' ||
                section.headingType === 'service'
                  ? isExtraOccasion
                    ? EXTRA_OCCASION_FILL.slice(1)
                    : accent.scheduleFill.slice(1)
                  : undefined,
            }),
          ),
        ],
      }),
    )
    section.rows.forEach((row) => {
      rows.push(
        new TableRow({
          children: [
            makeCell(`${row.no}.`, columnWidths[0], {
              size: isExtraOccasion
                ? EXTRA_OCCASION_NUMBER_FONT_SIZE_PT * 2
                : 18,
            }),
            new TableCell({
              width: { size: columnWidths[1], type: WidthType.DXA },
              verticalAlign: VerticalAlign.CENTER,
              margins: { top: 55, bottom: 55, left: 70, right: 70 },
              children: [
                new Paragraph({
                  alignment: AlignmentType.LEFT,
                  spacing: paragraphSpacing,
                  children: [
                    new TextRun({
                      text: row.name,
                      size: Math.round(layout.bodyFontSizePt * 2),
                      font: fontName,
                    }),
                  ],
                }),
              ],
            }),
            ...layout.events.map((_, index) =>
              makeCell('', columnWidths[index + 2]),
            ),
          ],
        }),
      )
    })
  })

  const signatures = resolveSignatureNames(suguan, members)
  const signatureTable =
    suguan.extraOccasion?.showFooterSignatories === false
      ? null
      : new Table({
          width: { size: totalWidthTwips, type: WidthType.DXA },
          columnWidths: [
            Math.floor(totalWidthTwips / 2),
            Math.ceil(totalWidthTwips / 2),
          ],
          layout: TableLayoutType.FIXED,
          borders: {
            top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
            bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
            left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
            right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
            insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
            insideVertical: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
          },
          rows: [
            new TableRow({
              children: [
                { name: signatures.pmName, title: 'Pangulong Mang-aawit' },
                { name: signatures.destinadoName, title: 'Destinado' },
              ].map(
                ({ name, title }) =>
                  new TableCell({
                    width: {
                      size: Math.floor(totalWidthTwips / 2),
                      type: WidthType.DXA,
                    },
                    children: [
                      new Paragraph({ text: '' }),
                      new Paragraph({
                        alignment: AlignmentType.CENTER,
                        border: {
                          bottom: {
                            style: BorderStyle.SINGLE,
                            size: 6,
                            color: '000000',
                          },
                        },
                        children: [
                          new TextRun({
                            text: name,
                            bold: true,
                            size: 22,
                            font: fontName,
                          }),
                        ],
                      }),
                      new Paragraph({
                        alignment: AlignmentType.CENTER,
                        children: [
                          new TextRun({ text: title, size: 18, font: fontName }),
                        ],
                      }),
                    ],
                  }),
              ),
            }),
          ],
        })

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            size: {
              width: toTwips(layout.paperWidthMm),
              height: toTwips(layout.paperHeightMm),
              orientation:
                layout.fmt.orientation === 'landscape'
                  ? PageOrientation.LANDSCAPE
                  : PageOrientation.PORTRAIT,
            },
            margin: {
              top: toTwips(layout.margins.top),
              bottom: toTwips(layout.margins.bottom),
              left: toTwips(layout.margins.left),
              right: toTwips(layout.margins.right),
            },
          },
        },
        children: [
          ...(occasionHeading
            ? [
                ...(occasionHeading.locale
                  ? [
                      new Paragraph({
                        alignment: AlignmentType.CENTER,
                        spacing: { after: 60 },
                        children: [
                          new TextRun({
                            text: occasionHeading.locale,
                            size: EXTRA_OCCASION_LOCALE_FONT_SIZE_PT * 2,
                            font: fontName,
                          }),
                        ],
                      }),
                    ]
                  : []),
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { after: 20 },
                  children: [
                    new TextRun({
                      text: occasionHeading.title,
                      bold: true,
                      size: EXTRA_OCCASION_TITLE_FONT_SIZE_PT * 2,
                      font: fontName,
                    }),
                  ],
                }),
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { after: 60 },
                  children: [
                    new TextRun({
                      text: occasionHeading.subtitle,
                      size: EXTRA_OCCASION_SUBTITLE_FONT_SIZE_PT * 2,
                      font: fontName,
                    }),
                  ],
                }),
              ]
            : [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { after: 80 },
                  children: [
                    new TextRun({
                      text: suguanSheetTitle(suguan),
                      bold: true,
                      size: Math.round(layout.fs.titleFontSize * 2),
                    }),
                  ],
                }),
              ]),
          new Table({
            width: { size: totalWidthTwips, type: WidthType.DXA },
            columnWidths,
            layout: TableLayoutType.FIXED,
            borders,
            rows,
          }),
          ...(signatureTable
            ? [new Paragraph({ text: '', spacing: { after: 100 } }), signatureTable]
            : []),
        ],
      },
    ],
  })
  return Packer.toBlob(doc)
}
