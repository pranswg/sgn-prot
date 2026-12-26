import type { FileChild } from 'docx'
import type { Suguan, SuguanDocFormat } from '@/core/types/suguan'
import {
  computePnkSuguanLayout,
  PNK_COLUMN_HEADERS,
  PNK_ORGANIST_LABEL,
  PNK_SIGNATURE_ROLES,
  pnkSignatureEntries,
  type PnkPageBlock,
  type PnkScheduleSection,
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
    UnderlineType,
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
  const headerFill = layout.headerFill.replace('#', '')
  const dateRed = layout.dateRed.replace('#', '')
  const FONT = 'Times New Roman'

  const makeCell = (
    text: string,
    width: number,
    options: {
      bold?: boolean
      italic?: boolean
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
      margins: { top: 30, bottom: 30, left: 60, right: 60 },
      shading: options.fill
        ? { type: ShadingType.CLEAR, fill: options.fill }
        : undefined,
      borders,
      children: text.split('\n').map(
        (line) =>
          new Paragraph({
            alignment: options.align ?? AlignmentType.CENTER,
            spacing: { before: 0, after: 0 },
            children: line
              ? [
                  new TextRun({
                    text: line,
                    font: FONT,
                    bold: options.bold,
                    italics: options.italic,
                    size: options.size ?? Math.round(layout.headerFontSizePt * 2),
                  }),
                ]
              : [],
          }),
      ),
    })

  const headerCellSize = Math.round(layout.headerFontSizePt * 2)
  const groupHeaderSize = Math.round(layout.headerGroupFontSizePt * 2)
  const numberCellSize = Math.round(layout.numberFontSizePt * 2)
  const nameCellSize = Math.round(layout.nameFontSizePt * 2)
  const metaSize = Math.round(layout.metaFontSizePt * 2)
  const titleSize = Math.round(layout.titleFontSizePt * 2)
  const subtitleSize = Math.round(layout.subtitleFontSizePt * 2)
  const sigNameSize = Math.round(layout.sigNameFontSizePt * 2)
  const sigRoleSize = Math.round(layout.sigRoleFontSizePt * 2)

  const makePage = (
    blocks: PnkPageBlock[],
    section: PnkScheduleSection,
    pageIndex: number,
  ): FileChild[] => {
    const children: FileChild[] = [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        pageBreakBefore: pageIndex > 0,
        spacing: { before: 0, after: 0 },
        children: [
          new TextRun({
            text: layout.brand,
            font: FONT,
            bold: true,
            size: titleSize,
          }),
        ],
      }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 0, after: 0 },
        children: [
          new TextRun({
            text: layout.subtitle,
            font: FONT,
            italics: true,
            size: subtitleSize,
          }),
        ],
      }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: {
          before: toTwips(layout.metaBeforeGap),
          after: toTwips(layout.metaAfterGap),
        },
        children: [
          new TextRun({
            text: 'PETSA : ',
            font: FONT,
            size: metaSize,
          }),
          new TextRun({
            text: section.dateLabel || '—',
            font: FONT,
            bold: true,
            color: dateRed,
            size: metaSize,
          }),
          new TextRun({
            text: ' - ',
            font: FONT,
            size: metaSize,
          }),
          new TextRun({
            text: section.dayLabel,
            font: FONT,
            bold: true,
            size: metaSize,
          }),
          ...(section.timeLabel
            ? [
                new TextRun({
                  text: ` ${section.timeLabel}`,
                  font: FONT,
                  size: metaSize,
                }),
              ]
            : []),
        ],
      }),
    ]

    const rows: InstanceType<typeof TableRow>[] = [
      new TableRow({
        tableHeader: true,
        cantSplit: true,
        height: { value: toTwips(layout.headerRowH), rule: 'atLeast' },
        children: PNK_COLUMN_HEADERS.map((text, i) => {
          const isGroup = text === 'Girls' || text === 'Boys'
          return makeCell(
            text.replace('Lagda ng Pagtanggap', 'Lagda ng\nPagtanggap'),
            columnWidths[i],
            {
              bold: true,
              fill: headerFill,
              size: isGroup ? groupHeaderSize : headerCellSize,
              align: AlignmentType.CENTER,
            },
          )
        }),
      }),
    ]

    let hasSignature = false
    for (const block of blocks) {
      switch (block.kind) {
        case 'section-label':
          break
        case 'roster-row': {
          const row = section.rows[block.rowIndex]
          rows.push(
            new TableRow({
              cantSplit: true,
              height: { value: toTwips(layout.bodyRowH), rule: 'atLeast' },
              children: [
                makeCell(
                  row.girlsNo != null ? String(row.girlsNo) : '',
                  columnWidths[0],
                  { bold: true, size: numberCellSize },
                ),
                makeCell(row.girlsName, columnWidths[1], {
                  align: AlignmentType.LEFT,
                  size: nameCellSize,
                }),
                makeCell('', columnWidths[2]),
                makeCell(
                  row.boysNo != null ? String(row.boysNo) : '',
                  columnWidths[3],
                  { bold: true, size: numberCellSize },
                ),
                makeCell(row.boysName, columnWidths[4], {
                  align: AlignmentType.LEFT,
                  size: nameCellSize,
                }),
                makeCell('', columnWidths[5]),
              ],
            }),
          )
          break
        }
        case 'organist-label':
          rows.push(
            new TableRow({
              cantSplit: true,
              height: {
                value: toTwips(layout.sectionLabelRowH),
                rule: 'atLeast',
              },
              children: [
                makeCell('', columnWidths[0]),
                makeCell(PNK_ORGANIST_LABEL, columnWidths[1], {
                  bold: true,
                  align: AlignmentType.LEFT,
                  size: headerCellSize,
                }),
                makeCell('', columnWidths[2]),
                makeCell('', columnWidths[3]),
                makeCell('', columnWidths[4]),
                makeCell('', columnWidths[5]),
              ],
            }),
          )
          break
        case 'organist-row': {
          const row = section.organistRows[block.rowIndex]
          rows.push(
            new TableRow({
              cantSplit: true,
              height: { value: toTwips(layout.bodyRowH), rule: 'atLeast' },
              children: [
                makeCell(String(row.no), columnWidths[0], {
                  bold: true,
                  size: numberCellSize,
                }),
                makeCell(row.name, columnWidths[1], {
                  align: AlignmentType.LEFT,
                  size: nameCellSize,
                }),
                makeCell('', columnWidths[2]),
                makeCell('', columnWidths[3]),
                makeCell('', columnWidths[4]),
                makeCell('', columnWidths[5]),
              ],
            }),
          )
          break
        }
        case 'sig-grid':
          hasSignature = true
          break
        case 'sig-gap':
          break
        default: {
          const unreachable: never = block
          throw new Error(
            `Unhandled PNK sheet block: ${JSON.stringify(unreachable)}`,
          )
        }
      }
    }

    children.push(
      new Table({
        width: { size: totalWidthTwips, type: WidthType.DXA },
        columnWidths,
        layout: TableLayoutType.FIXED,
        borders,
        rows,
      }),
    )

    if (hasSignature) {
      const entries = pnkSignatureEntries(section.signatures)
      const halfWidth = Math.floor(totalWidthTwips / 2)
      const signatureCell = (
        name: string,
        role: string,
        isLastRow: boolean,
      ) =>
        new TableCell({
          width: { size: halfWidth, type: WidthType.DXA },
          verticalAlign: VerticalAlign.TOP,
          margins: { top: 0, bottom: 0, left: 60, right: 60 },
          borders: {
            top: borderNone,
            bottom: borderNone,
            left: borderNone,
            right: borderNone,
          },
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 0, after: 20 },
              children: name
                ? [
                    new TextRun({
                      text: name,
                      font: FONT,
                      bold: true,
                      underline: { type: UnderlineType.SINGLE },
                      size: sigNameSize,
                    }),
                  ]
                : [],
            }),
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: {
                before: 0,
                after: isLastRow ? 0 : toTwips(layout.sig.rowGapMm),
              },
              children: role
                ? [
                    new TextRun({
                      text: role,
                      font: FONT,
                      size: sigRoleSize,
                    }),
                  ]
                : [],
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
        rows: [0, 2].map(
          (left, rowIndex) =>
            new TableRow({
              cantSplit: true,
              children: [
                signatureCell(
                  entries[left],
                  PNK_SIGNATURE_ROLES[left] ?? '',
                  rowIndex === 1,
                ),
                signatureCell(
                  entries[left + 1] ?? '',
                  PNK_SIGNATURE_ROLES[left + 1] ?? '',
                  rowIndex === 1,
                ),
              ],
            }),
        ),
      })
      children.push(
        new Paragraph({
          text: '',
          spacing: { before: 0, after: toTwips(layout.sig.gapMm) },
        }),
        signatureTable,
      )
    }

    return children
  }

  const children: FileChild[] = []
  layout.pages.forEach((blocks, pageIndex) => {
    const section = layout.sections[layout.pageSections[pageIndex] ?? 0]
    children.push(...makePage(blocks, section, pageIndex))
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
        children,
      },
    ],
  })
  return Packer.toBlob(doc)
}
