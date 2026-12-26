import type { Suguan, SuguanDocFormat } from '@/core/types/suguan'
import {
  computePnkSuguanLayout,
  PNK_COLUMN_HEADERS,
  PNK_ORGANIST_LABEL,
  PNK_SIGNATURE_ROLES,
  PNK_TITLE_FONT_SIZE_PT,
  pnkSignatureEntries,
  PT_TO_MM,
  type PnkSheetMember,
} from '@/lib/pnkSuguanExport'

export async function createPnkSuguanDocxBlob(
  suguan: Suguan,
  members: PnkSheetMember[],
  docFormat?: SuguanDocFormat | null,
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
  const layout = computePnkSuguanLayout(suguan, members, docFormat)
  const totalWidth = layout.tableWidthMm
  const toTwips = (mm: number) => Math.max(1, Math.round((mm * 1440) / 25.4))
  const columnWidths = layout.colWidthsMm.map(toTwips)
  const totalWidthTwips = toTwips(totalWidth)
  const border = { style: BorderStyle.SINGLE, size: 4, color: '000000' }
  const borders = {
    top: border,
    bottom: border,
    left: border,
    right: border,
    insideHorizontal: border,
    insideVertical: border,
  }
  const borderNone = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }

  const makeCell = (
    text: string,
    width: number,
    options: {
      bold?: boolean
      fill?: string
      align?: (typeof AlignmentType)[keyof typeof AlignmentType]
      size?: number
      columnSpan?: number
    } = {},
  ) =>
    new TableCell({
      width: { size: width, type: WidthType.DXA },
      columnSpan: options.columnSpan,
      verticalAlign: VerticalAlign.CENTER,
      margins: { top: 40, bottom: 40, left: 70, right: 70 },
      shading: options.fill
        ? { type: ShadingType.CLEAR, fill: options.fill }
        : undefined,
      children: text.split('\n').map(
        (line) =>
          new Paragraph({
            alignment: options.align ?? AlignmentType.CENTER,
            children: [
              new TextRun({
                text: line,
                bold: options.bold,
                size: options.size ?? 20,
              }),
            ],
          }),
      ),
    })

  const header = new TableRow({
    tableHeader: true,
    children: PNK_COLUMN_HEADERS.map((text, i) =>
      makeCell(text.replace('Lagda ng Pagtanggap', 'Lagda ng\nPagtanggap'), columnWidths[i], {
        bold: true,
        fill: 'F2F2F2',
        size: 20,
      }),
    ),
  })

  const rows = [header]
  const spanWidth = columnWidths.reduce((a, b) => a + b, 0)
  for (const section of layout.sections) {
    rows.push(
      new TableRow({
        children: [
          makeCell(section.label, spanWidth, {
            bold: true,
            fill: 'F2F2F2',
            size: 20,
            columnSpan: 6,
          }),
        ],
      }),
    )
    for (const row of section.rows) {
      rows.push(
        new TableRow({
          children: [
            makeCell(row.girlsNo != null ? String(row.girlsNo) : '', columnWidths[0], {
              bold: true,
              size: 20,
            }),
            makeCell(row.girlsName, columnWidths[1], {
              align: AlignmentType.LEFT,
              size: Math.round(layout.nameFontSizePt * 2),
            }),
            makeCell('', columnWidths[2]),
            makeCell(row.boysNo != null ? String(row.boysNo) : '', columnWidths[3], {
              bold: true,
              size: 20,
            }),
            makeCell(row.boysName, columnWidths[4], {
              align: AlignmentType.LEFT,
              size: Math.round(layout.nameFontSizePt * 2),
            }),
            makeCell('', columnWidths[5]),
          ],
        }),
      )
    }
  }

  if (layout.organistRows.length > 0) {
    rows.push(
      new TableRow({
        children: [
          makeCell(PNK_ORGANIST_LABEL, spanWidth, {
            bold: true,
            fill: 'F2F2F2',
            size: 20,
            columnSpan: 6,
          }),
        ],
      }),
    )
    for (const row of layout.organistRows) {
      rows.push(
        new TableRow({
          children: [
            makeCell(String(row.no), columnWidths[0], { bold: true, size: 20 }),
            makeCell(row.name, columnWidths[1], {
              align: AlignmentType.LEFT,
              size: Math.round(layout.nameFontSizePt * 2),
            }),
            makeCell('', columnWidths[2]),
            makeCell('', columnWidths[3]),
            makeCell('', columnWidths[4]),
            makeCell('', columnWidths[5]),
          ],
        }),
      )
    }
  }

  const entries = pnkSignatureEntries(layout.signatures)
  const halfWidth = Math.floor(totalWidthTwips / 2)
  const sigCell = (text: string, bold: boolean, size: number) =>
    new TableCell({
      width: { size: halfWidth, type: WidthType.DXA },
      children: [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 120, after: 60 },
          children: [new TextRun({ text, bold, size })],
        }),
      ],
    })
  const signatureTable = new Table({
    width: { size: totalWidthTwips, type: WidthType.DXA },
    columnWidths: [halfWidth, Math.ceil(totalWidthTwips / 2)],
    layout: TableLayoutType.FIXED,
    borders: {
      top: borderNone,
      bottom: borderNone,
      left: borderNone,
      right: borderNone,
      insideHorizontal: borderNone,
      insideVertical: borderNone,
    },
    rows: [0, 2].flatMap((left) => [
      new TableRow({
        children: [
          sigCell(entries[left], true, 22),
          sigCell(entries[left + 1], true, 22),
        ],
      }),
      new TableRow({
        children: [
          sigCell(PNK_SIGNATURE_ROLES[left], false, 18),
          sigCell(PNK_SIGNATURE_ROLES[left + 1], false, 18),
        ],
      }),
    ]),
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
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 60 },
            children: [
              new TextRun({
                text: layout.title,
                bold: true,
                size: PNK_TITLE_FONT_SIZE_PT * 2,
              }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 120 },
            children: [new TextRun({ text: layout.metaLine, size: 20 })],
          }),
          new Table({
            width: { size: totalWidthTwips, type: WidthType.DXA },
            columnWidths,
            layout: TableLayoutType.FIXED,
            borders,
            rows,
          }),
          new Paragraph({ text: '', spacing: { after: Math.round(layout.sig.gapMm / PT_TO_MM * 20) } }),
          signatureTable,
        ],
      },
    ],
  })
  return Packer.toBlob(doc)
}
