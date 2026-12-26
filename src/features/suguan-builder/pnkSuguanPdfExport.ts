import type { Suguan, SuguanDocFormat } from '@/core/types/suguan'
import { fitFontSizePt } from '@/lib/suguanExport'
import {
  computePnkSuguanLayout,
  PNK_COLUMN_HEADERS,
  PNK_ORGANIST_LABEL,
  PNK_SIGNATURE_ROLES,
  pnkAccentRgb,
  pnkSignatureEntries,
  type PnkPageBlock,
  type PnkScheduleSection,
  type PnkSheetMember,
} from '@/lib/pnkSuguanExport'
import { suguanFileName } from '@/lib/suguanUtils'

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

function headerLines(text: string): string[] {
  if (text === 'Lagda ng Pagtanggap') return ['Lagda ng', 'Pagtanggap']
  return [text]
}

export async function exportPnkSuguanPdf(
  suguan: Suguan,
  members: PnkSheetMember[],
  docFormat?: SuguanDocFormat | null,
  output: 'download' | 'preview' = 'download',
  filename?: string,
): Promise<Blob | void> {
  const { jsPDF } = await import('jspdf')
  const layout = computePnkSuguanLayout(suguan, members, docFormat)
  const m = layout.margins
  const x0 = m.left
  const tableW = layout.tableWidthMm
  const xEdges = [x0]
  for (const width of layout.colWidthsMm) {
    xEdges.push(xEdges[xEdges.length - 1] + width)
  }

  const doc = new jsPDF({
    orientation: layout.fmt.orientation as 'landscape' | 'portrait',
    unit: 'mm',
    format: [layout.paperWidthMm, layout.paperHeightMm],
  })
  const borderWidth = 0.18
  doc.setLineWidth(borderWidth)
  doc.setDrawColor(0, 0, 0)
  doc.setTextColor(0, 0, 0)

  const headerFill = pnkAccentRgb(layout.headerFill)
  const dateRed = pnkAccentRgb(layout.dateRed)

  const applyFont = (
    style: 'normal' | 'bold' | 'italic',
    sizePt: number,
  ) => {
    doc.setFont('times', style)
    doc.setFontSize(sizePt)
  }
  const textWidth = (text: string) => doc.getTextWidth(text)
  const centerText = (text: string, x: number, y: number) =>
    doc.text(text, x, y, { align: 'center', baseline: 'middle' })
  const leftText = (text: string, x: number, y: number) =>
    doc.text(text, x, y, { align: 'left', baseline: 'middle' })

  layout.pages.forEach((pageBlocks, pi) => {
    if (pi > 0)
      doc.addPage(
        [layout.paperWidthMm, layout.paperHeightMm],
        layout.fmt.orientation,
      )
    const section: PnkScheduleSection =
      layout.sections[layout.pageSections[pi] ?? 0]
    let y = m.top

    // Heading: the two-line centred brand/subtitle block.
    applyFont('bold', layout.titleFontSizePt)
    centerText(
      layout.brand,
      x0 + tableW / 2,
      y + layout.titleRowH * 0.25,
    )
    applyFont('italic', layout.subtitleFontSizePt)
    centerText(
      layout.subtitle,
      x0 + tableW / 2,
      y + layout.titleRowH * 0.75,
    )
    y += layout.titleRowH

    // PETSA line: plain label, bold red date, plain dash, bold weekday, plain time.
    y += layout.metaBeforeGap
    const metaParts: {
      text: string
      style: 'normal' | 'bold'
      color?: [number, number, number]
    }[] = [
      { text: 'PETSA : ', style: 'normal' },
      {
        text: section.dateLabel || '—',
        style: 'bold',
        color: dateRed,
      },
      { text: ' - ', style: 'normal' },
      { text: section.dayLabel, style: 'bold' },
    ]
    if (section.timeLabel) {
      metaParts.push({ text: ` ${section.timeLabel}`, style: 'normal' })
    }
    let metaWidth = 0
    for (const part of metaParts) {
      applyFont(part.style, layout.metaFontSizePt)
      metaWidth += textWidth(part.text)
    }
    let metaX = x0 + (tableW - metaWidth) / 2
    const metaY = y + layout.metaRowH / 2
    for (const part of metaParts) {
      applyFont(part.style, layout.metaFontSizePt)
      if (part.color) doc.setTextColor(...part.color)
      else doc.setTextColor(0, 0, 0)
      doc.text(part.text, metaX, metaY, {
        align: 'left',
        baseline: 'middle',
      })
      metaX += textWidth(part.text)
    }
    doc.setTextColor(0, 0, 0)
    y += layout.metaRowH + layout.metaAfterGap

    // Yellow header row with the six column headings. Fill once first: drawing
    // text changes jsPDF's fill colour to the text colour.
    doc.setFillColor(...headerFill)
    doc.rect(x0, y, tableW, layout.headerRowH, 'F')
    doc.setDrawColor(0, 0, 0)
    PNK_COLUMN_HEADERS.forEach((header, i) => {
      doc.rect(xEdges[i], y, xEdges[i + 1] - xEdges[i], layout.headerRowH, 'S')
      const cx = (xEdges[i] + xEdges[i + 1]) / 2
      const lines = headerLines(header)
      const isGroup = header === 'Girls' || header === 'Boys'
      applyFont(
        'bold',
        isGroup ? layout.headerGroupFontSizePt : layout.headerFontSizePt,
      )
      if (lines.length === 1) {
        centerText(lines[0], cx, y + layout.headerRowH / 2)
      } else {
        centerText(lines[0], cx, y + layout.headerRowH * 0.3)
        centerText(lines[1], cx, y + layout.headerRowH * 0.72)
      }
    })
    doc.setTextColor(0, 0, 0)
    y += layout.headerRowH

    const drawCells = (rowH: number) => {
      for (let i = 0; i < xEdges.length - 1; i++) {
        doc.rect(xEdges[i], y, xEdges[i + 1] - xEdges[i], rowH, 'S')
      }
    }
    const drawNumber = (
      value: number | string | null | undefined,
      colIndex: number,
      rowH: number,
    ) => {
      if (value == null || value === '') return
      applyFont('bold', layout.numberFontSizePt)
      centerText(
        String(value),
        (xEdges[colIndex] + xEdges[colIndex + 1]) / 2,
        y + rowH / 2,
      )
    }
    const drawName = (name: string, colIndex: number, rowH: number) => {
      if (!name) return
      const maxWidthMm = layout.colWidthsMm[colIndex] - 2.8
      const size = fitFontSizePt({
        text: name,
        startSizePt: layout.nameFontSizePt,
        maxWidthMm,
        measureMm: (t, s) => {
          applyFont('normal', s)
          return textWidth(t)
        },
      })
      applyFont('normal', size)
      leftText(name, xEdges[colIndex] + 2, y + rowH / 2)
    }

    const renderBlock = (block: PnkPageBlock) => {
      switch (block.kind) {
        case 'section-label':
          return
        case 'roster-row': {
          const row = section.rows[block.rowIndex]
          drawCells(layout.bodyRowH)
          drawNumber(row.girlsNo, 0, layout.bodyRowH)
          drawName(row.girlsName, 1, layout.bodyRowH)
          drawNumber(row.boysNo, 3, layout.bodyRowH)
          drawName(row.boysName, 4, layout.bodyRowH)
          y += layout.bodyRowH
          return
        }
        case 'organist-label': {
          drawCells(layout.sectionLabelRowH)
          applyFont('bold', layout.headerFontSizePt)
          leftText(
            PNK_ORGANIST_LABEL,
            xEdges[1] + 2,
            y + layout.sectionLabelRowH / 2,
          )
          y += layout.sectionLabelRowH
          return
        }
        case 'organist-row': {
          const row = section.organistRows[block.rowIndex]
          drawCells(layout.bodyRowH)
          drawNumber(row.no, 0, layout.bodyRowH)
          drawName(row.name, 1, layout.bodyRowH)
          y += layout.bodyRowH
          return
        }
        case 'sig-gap': {
          y += layout.sig.gapMm
          return
        }
        case 'sig-grid': {
          const entries = pnkSignatureEntries(section.signatures)
          const maxWidthMm = layout.sig.columnWidthMm - 4
          for (let gridRow = 0; gridRow < 2; gridRow++) {
            const rowTop =
              y + gridRow * (layout.sig.gridRowHMm + layout.sig.rowGapMm)
            for (let c = 0; c < 2; c++) {
              const idx = gridRow * 2 + c
              const cx =
                x0 +
                (c === 0
                  ? layout.sig.leftCenterMm
                  : layout.sig.rightCenterMm)
              const name = entries[idx]
              const role = PNK_SIGNATURE_ROLES[idx]
              if (name) {
                applyFont('bold', layout.sigNameFontSizePt)
                const size = fitFontSizePt({
                  text: name,
                  startSizePt: layout.sigNameFontSizePt,
                  maxWidthMm,
                  measureMm: (t, s) => {
                    applyFont('bold', s)
                    return textWidth(t)
                  },
                })
                applyFont('bold', size)
                centerText(name, cx, rowTop + layout.sig.nameRowMm * 0.42)
                const lineY = rowTop + layout.sig.nameRowMm - 0.3
                const nameWidth = textWidth(name)
                doc.setLineWidth(0.45)
                doc.line(cx - nameWidth / 2, lineY, cx + nameWidth / 2, lineY)
                doc.setLineWidth(borderWidth)
              }
              if (role) {
                applyFont('normal', layout.sigRoleFontSizePt)
                centerText(
                  role,
                  cx,
                  rowTop + layout.sig.nameRowMm + layout.sig.roleRowMm * 0.5,
                )
              }
            }
          }
          y += layout.sig.gridRowHMm * 2 + layout.sig.rowGapMm
          return
        }
        default: {
          const unreachable: never = block
          throw new Error(`Unhandled PNK sheet block: ${JSON.stringify(unreachable)}`)
        }
      }
    }

    for (const block of pageBlocks) renderBlock(block)
  })

  if (output === 'preview') return doc.output('blob')
  downloadBlob(doc.output('blob'), filename ?? suguanFileName(suguan, 'pdf'))
}
