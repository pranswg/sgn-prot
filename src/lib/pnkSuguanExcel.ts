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

const HEADER_FILL = 'F2F2F2'

function thinBorder() {
  return { style: 'thin' as const, color: { argb: 'FF000000' } }
}

function fullBorder() {
  const side = thinBorder()
  return { top: side, left: side, right: side, bottom: side }
}

export async function createPnkSuguanExcelBlob(
  suguan: Suguan,
  members: PnkSheetMember[],
  docFormat?: SuguanDocFormat | null,
): Promise<Blob> {
  const ExcelJS = (await import('exceljs')).default
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('PNK Choir Suguan')
  const layout = computePnkSuguanLayout(suguan, members, docFormat)
  const fmt = layout.fmt
  const margins = layout.margins
  const lastCol = layout.colWidthsMm.length

  const paperKey = fmt.paperSize === 'custom' ? 'letter' : fmt.paperSize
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

  const mmToExcel = (mm: number) => Math.max(3, Math.round((mm / 25.4) * 96 / 7))
  sheet.columns = layout.colWidthsMm.map((mm, i) => ({
    width: mmToExcel(mm),
    key: `c_${i + 1}`,
  }))

  const setMergedText = (
    row: number,
    firstCol: number,
    lastColIndex: number,
    value: string,
    options: { bold?: boolean; size?: number; align?: 'left' | 'center' },
  ) => {
    if (lastColIndex > firstCol) {
      sheet.mergeCells(row, firstCol, row, lastColIndex)
    }
    const cell = sheet.getCell(row, firstCol)
    cell.value = value
    cell.font = { size: options.size ?? 10, bold: options.bold }
    cell.alignment = {
      horizontal: options.align ?? 'center',
      vertical: 'middle',
      wrapText: true,
    }
  }

  // Title and the PETSA / ORAS meta line, each spanning the whole table.
  setMergedText(1, 1, lastCol, layout.title, { bold: true, size: 14 })
  sheet.getRow(1).height = layout.titleRowH / PT_TO_MM
  setMergedText(2, 1, lastCol, layout.metaLine, { size: 10 })
  sheet.getRow(2).height = layout.metaRowH / PT_TO_MM

  // Header row: Blg. | Girls | Lagda ng Pagtanggap | Blg. | Boys | Lagda ng Pagtanggap
  PNK_COLUMN_HEADERS.forEach((header, i) => {
    const cell = sheet.getCell(3, i + 1)
    cell.value = header
    cell.font = { size: 10, bold: true }
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: `FF${HEADER_FILL}` },
    }
    cell.border = fullBorder()
  })
  sheet.getRow(3).height = layout.headerRowH / PT_TO_MM

  const bandRow = (rn: number, text: string) => {
    setMergedText(rn, 1, lastCol, text, { bold: true, size: 10 })
    for (let col = 1; col <= lastCol; col++) {
      const cell = sheet.getCell(rn, col)
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: `FF${HEADER_FILL}` },
      }
      cell.border = fullBorder()
    }
    sheet.getRow(rn).height = layout.sectionLabelRowH / PT_TO_MM
  }

  let rn = 4
  for (const section of layout.sections) {
    bandRow(rn, section.label)
    rn++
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
        const cell = sheet.getCell(rn, i + 1)
        cell.value = value
        cell.font = {
          size: i === 1 || i === 4 ? layout.nameFontSizePt : 10,
          bold: i === 0 || i === 3,
        }
        cell.alignment = {
          horizontal: i === 1 || i === 4 ? 'left' : 'center',
          vertical: 'middle',
        }
        cell.border = fullBorder()
      })
      sheet.getRow(rn).height = layout.bodyRowH / PT_TO_MM
      rn++
    }
  }

  if (layout.organistRows.length > 0) {
    bandRow(rn, PNK_ORGANIST_LABEL)
    rn++
    for (const row of layout.organistRows) {
      const values = [row.no, row.name, '', '', '', '']
      values.forEach((value, i) => {
        const cell = sheet.getCell(rn, i + 1)
        cell.value = value
        cell.font = {
          size: i === 1 ? layout.nameFontSizePt : 10,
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

  // Signature grid: gap row, then name/role rows in two columns.
  const { sig } = layout
  sheet.getRow(rn).height = sig.gapMm / PT_TO_MM
  rn++
  const entries = pnkSignatureEntries(layout.signatures)
  for (let gridRow = 0; gridRow < 2; gridRow++) {
    const nameRow = rn
    const roleRow = rn + 1
    const left = gridRow * 2
    setMergedText(nameRow, 1, 3, entries[left], {
      bold: true,
      size: 11,
    })
    setMergedText(nameRow, 4, 6, entries[left + 1], {
      bold: true,
      size: 11,
    })
    sheet.getRow(nameRow).height = sig.nameRowMm / PT_TO_MM
    setMergedText(roleRow, 1, 3, PNK_SIGNATURE_ROLES[left], { size: 9 })
    setMergedText(roleRow, 4, 6, PNK_SIGNATURE_ROLES[left + 1], { size: 9 })
    sheet.getRow(roleRow).height = sig.roleRowMm / PT_TO_MM
    rn += 2
  }

  const lastRow = rn - 1
  const lastColLetter = String.fromCharCode(64 + lastCol)
  sheet.pageSetup.printArea = `A1:${lastColLetter}${lastRow}`

  const buffer = await workbook.xlsx.writeBuffer()
  return new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
}
