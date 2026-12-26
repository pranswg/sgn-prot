import type { Suguan, SuguanDocFormat } from '@/core/types/suguan'
import {
  computePnkSuguanLayout,
  PNK_COLUMN_HEADERS,
  PNK_ORGANIST_LABEL,
  PNK_SIGNATURE_ROLES,
  pnkSignatureEntries,
  PT_TO_MM,
  type PnkSheetMember,
} from '@/lib/pnkSuguanExport'

const EXCEL_PAPER_SIZE: Record<'letter' | 'a4' | 'legal' | 'folio', number> = {
  letter: 1,
  legal: 5,
  a4: 9,
  folio: 14,
}

const FONT = 'Times New Roman'

function thinBorder() {
  return { style: 'thin' as const, color: { argb: 'FF000000' } }
}

function fullBorder() {
  const side = thinBorder()
  return { top: side, left: side, right: side, bottom: side }
}

function sheetNameFor(label: string, index: number, taken: Set<string>): string {
  const base = (label || `PNK ${index + 1}`)
    .replace(/[\\/?*[\]:]/g, ' ')
    .trim()
    .slice(0, 31) || `PNK ${index + 1}`
  let name = base
  let suffix = 2
  while (taken.has(name)) {
    const suffixText = ` (${suffix})`
    name = `${base.slice(0, 31 - suffixText.length)}${suffixText}`
    suffix++
  }
  taken.add(name)
  return name
}

export async function createPnkSuguanExcelBlob(
  suguan: Suguan,
  members: PnkSheetMember[],
  docFormat?: SuguanDocFormat | null,
): Promise<Blob> {
  const ExcelJS = (await import('exceljs')).default
  const workbook = new ExcelJS.Workbook()
  const layout = computePnkSuguanLayout(suguan, members, docFormat)
  const fmt = layout.fmt
  const margins = layout.margins
  const lastCol = layout.colWidthsMm.length
  const headerFillArgb = `FF${layout.headerFill.replace('#', '')}`
  const dateRedArgb = `FF${layout.dateRed.replace('#', '')}`

  const paperKey = fmt.paperSize === 'custom' ? 'letter' : fmt.paperSize
  const mmToExcel = (mm: number) => Math.max(3, Math.round((mm / 25.4) * 96 / 7))
  const takenNames = new Set<string>()

  layout.sections.forEach((section, sectionIndex) => {
    const sheet = workbook.addWorksheet(
      layout.sections.length === 1
        ? sheetNameFor('PNK Choir Suguan', sectionIndex, takenNames)
        : sheetNameFor(section.dateLabel || section.label, sectionIndex, takenNames),
    )

    sheet.pageSetup.orientation = fmt.orientation
    sheet.pageSetup.paperSize = EXCEL_PAPER_SIZE[paperKey]
    sheet.pageSetup.margins = {
      left: +(margins.left / 25.4).toFixed(3),
      right: +(margins.right / 25.4).toFixed(3),
      top: +(margins.top / 25.4).toFixed(3),
      bottom: +(margins.bottom / 25.4).toFixed(3),
      header: 0.2,
      footer: 0.2,
    }
    sheet.pageSetup.horizontalCentered = true
    sheet.pageSetup.fitToPage = true
    sheet.pageSetup.fitToWidth = 1
    sheet.pageSetup.fitToHeight = 0

    sheet.columns = layout.colWidthsMm.map((mm, i) => ({
      width: mmToExcel(mm),
      key: `c_${i + 1}`,
    }))

    const setMergedText = (
      row: number,
      firstCol: number,
      lastColIndex: number,
      value: string | number,
      options: {
        bold?: boolean
        italic?: boolean
        size?: number
        align?: 'left' | 'center' | 'right'
        fontName?: string
      },
    ) => {
      if (lastColIndex > firstCol) {
        sheet.mergeCells(row, firstCol, row, lastColIndex)
      }
      const cell = sheet.getCell(row, firstCol)
      cell.value = value
      cell.font = {
        name: options.fontName ?? FONT,
        size: options.size ?? layout.headerFontSizePt,
        bold: options.bold,
        italic: options.italic,
      }
      cell.alignment = {
        horizontal: options.align ?? 'center',
        vertical: 'middle',
        wrapText: true,
      }
    }

    // Two centred heading lines, matching the reference sheet.
    setMergedText(1, 1, lastCol, layout.brand, {
      bold: true,
      size: layout.titleFontSizePt,
    })
    sheet.getRow(1).height = layout.titleRowH / 2 / PT_TO_MM
    setMergedText(2, 1, lastCol, layout.subtitle, {
      italic: true,
      size: layout.subtitleFontSizePt,
    })
    sheet.getRow(2).height = layout.titleRowH / 2 / PT_TO_MM

    // PETSA line as rich text: red bold date, bold weekday, plain label/time.
    const metaCell = sheet.getCell(3, 1)
    sheet.mergeCells(3, 1, 3, lastCol)
    metaCell.value = {
      richText: [
        {
          font: { name: FONT, size: layout.metaFontSizePt },
          text: 'PETSA : ',
        },
        {
          font: {
            name: FONT,
            size: layout.metaFontSizePt,
            bold: true,
            color: { argb: dateRedArgb },
          },
          text: section.dateLabel || '—',
        },
        {
          font: { name: FONT, size: layout.metaFontSizePt },
          text: ' - ',
        },
        {
          font: {
            name: FONT,
            size: layout.metaFontSizePt,
            bold: true,
          },
          text: section.dayLabel,
        },
        ...(section.timeLabel
          ? [
              {
                font: { name: FONT, size: layout.metaFontSizePt },
                text: ` ${section.timeLabel}`,
              },
            ]
          : []),
      ],
    }
    metaCell.alignment = { horizontal: 'center', vertical: 'middle' }
    sheet.getRow(3).height =
      (layout.metaBeforeGap + layout.metaRowH + layout.metaAfterGap) /
      PT_TO_MM

    // Yellow column header row.
    PNK_COLUMN_HEADERS.forEach((header, i) => {
      const cell = sheet.getCell(4, i + 1)
      const isGroup = header === 'Girls' || header === 'Boys'
      cell.value = header
      cell.font = {
        name: FONT,
        size: isGroup ? layout.headerGroupFontSizePt : layout.headerFontSizePt,
        bold: true,
      }
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: headerFillArgb },
      }
      cell.alignment = {
        horizontal: 'center',
        vertical: 'middle',
        wrapText: true,
      }
      cell.border = fullBorder()
    })
    sheet.getRow(4).height = layout.headerRowH / PT_TO_MM

    let rn = 5
    for (const row of section.rows) {
      const values = [
        row.girlsNo ?? '',
        row.girlsName,
        '',
        row.boysNo ?? '',
        row.boysName,
        '',
      ]
      values.forEach((value, i) => {
        const isName = i === 1 || i === 4
        const isNumber = i === 0 || i === 3
        const cell = sheet.getCell(rn, i + 1)
        cell.value = value
        cell.font = {
          name: FONT,
          size: isName ? layout.nameFontSizePt : layout.numberFontSizePt,
          bold: isNumber,
        }
        cell.alignment = {
          horizontal: isName ? 'left' : 'center',
          vertical: 'middle',
        }
        cell.border = fullBorder()
      })
      sheet.getRow(rn).height = layout.bodyRowH / PT_TO_MM
      rn++
    }

    // ORGANIST section only when this schedule has organists assigned.
    if (section.organistRows.length > 0) {
      const values = ['', PNK_ORGANIST_LABEL, '', '', '', '']
      values.forEach((value, i) => {
        const cell = sheet.getCell(rn, i + 1)
        cell.value = value
        cell.font = {
          name: FONT,
          size: layout.headerFontSizePt,
          bold: i === 1,
        }
        cell.alignment = {
          horizontal: i === 1 ? 'left' : 'center',
          vertical: 'middle',
        }
        cell.border = fullBorder()
      })
      sheet.getRow(rn).height = layout.sectionLabelRowH / PT_TO_MM
      rn++
      for (const row of section.organistRows) {
        const organistValues = [row.no, row.name, '', '', '', '']
        organistValues.forEach((value, i) => {
          const cell = sheet.getCell(rn, i + 1)
          cell.value = value
          cell.font = {
            name: FONT,
            size: i === 1 ? layout.nameFontSizePt : layout.numberFontSizePt,
            bold: i === 0,
          }
          cell.alignment = {
            horizontal: i === 1 ? 'left' : 'center',
            vertical: 'middle',
          }
          cell.border = fullBorder()
        })
        sheet.getRow(rn).height = layout.bodyRowH / PT_TO_MM
        rn++
      }
    }

    // Signature grid: gap, then two rows of underlined names over roles.
    const { sig } = layout
    sheet.getRow(rn).height = sig.gapMm / PT_TO_MM
    rn++
    const entries = pnkSignatureEntries(section.signatures)
    for (let gridRow = 0; gridRow < 2; gridRow++) {
      const nameRow = rn
      const roleRow = rn + 1
      const left = gridRow * 2
      const leftName = entries[left]
      const rightName = entries[left + 1]
      setMergedText(nameRow, 1, 3, leftName, {
        bold: true,
        size: layout.sigNameFontSizePt,
      })
      if (leftName) {
        for (let col = 1; col <= 3; col++) {
          const cell = sheet.getCell(nameRow, col)
          cell.font = { ...cell.font, underline: true }
        }
      }
      setMergedText(nameRow, 4, 6, rightName, {
        bold: true,
        size: layout.sigNameFontSizePt,
      })
      if (rightName) {
        for (let col = 4; col <= 6; col++) {
          const cell = sheet.getCell(nameRow, col)
          cell.font = { ...cell.font, underline: true }
        }
      }
      sheet.getRow(nameRow).height = sig.nameRowMm / PT_TO_MM
      setMergedText(roleRow, 1, 3, PNK_SIGNATURE_ROLES[left], {
        size: layout.sigRoleFontSizePt,
      })
      setMergedText(roleRow, 4, 6, PNK_SIGNATURE_ROLES[left + 1], {
        size: layout.sigRoleFontSizePt,
      })
      sheet.getRow(roleRow).height = sig.roleRowMm / PT_TO_MM
      rn += 2
      if (gridRow === 0) {
        sheet.getRow(rn).height = sig.rowGapMm / PT_TO_MM
        rn++
      }
    }

    const lastRow = Math.max(1, rn - 1)
    const lastColLetter = String.fromCharCode(64 + lastCol)
    sheet.pageSetup.printArea = `A1:${lastColLetter}${lastRow}`
    void sectionIndex
  })

  const buffer = await workbook.xlsx.writeBuffer()
  return new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
}
