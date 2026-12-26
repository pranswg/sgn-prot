import type { Suguan, SuguanDocFormat } from '@/core/types/suguan'
import { fitFontSizePt } from '@/lib/suguanExport'
import {
  computePnkSuguanLayout,
  PNK_COLUMN_HEADERS,
  PNK_META_FONT_SIZE_PT,
  PNK_ORGANIST_LABEL,
  PNK_SECTION_FONT_SIZE_PT,
  PNK_SIG_NAME_FONT_SIZE_PT,
  PNK_SIG_ROLE_FONT_SIZE_PT,
  PNK_SIGNATURE_ROLES,
  PNK_TITLE_FONT_SIZE_PT,
  pnkSignatureEntries,
  type PnkPageBlock,
  type PnkSheetMember,
} from '@/lib/pnkSuguanExport'
import { suguanFileName } from '@/lib/suguanUtils'
import sheetRegularUrl from '@/assets/fonts/Inter-Regular.ttf?url'
import sheetBoldUrl from '@/assets/fonts/Inter-Bold.ttf?url'

const HEADER_FILL = { r: 242, g: 242, b: 242 }

async function fetchAsBase64(url: string): Promise<string> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Failed to load font asset (${res.status})`)
  const data = new Uint8Array(await res.arrayBuffer())
  let binary = ''
  for (let i = 0; i < data.length; i += 0x8000) {
    const chunk = data.subarray(i, i + 0x8000)
    binary += Array.from(chunk, (c) => String.fromCharCode(c)).join('')
  }
  return btoa(binary)
}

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

  const [regularB64, boldB64] = await Promise.all([
    fetchAsBase64(sheetRegularUrl),
    fetchAsBase64(sheetBoldUrl),
  ])
  const doc = new jsPDF({
    orientation: layout.fmt.orientation as 'landscape' | 'portrait',
    unit: 'mm',
    format: [layout.paperWidthMm, layout.paperHeightMm],
  })
  doc.setLineWidth(0.13)
  doc.setTextColor(0, 0, 0)
  doc.addFileToVFS('Inter-Regular.ttf', regularB64)
  doc.addFont('Inter-Regular.ttf', 'SuguanSheet', 'normal')
  doc.addFileToVFS('Inter-Bold.ttf', boldB64)
  doc.addFont('Inter-Bold.ttf', 'SuguanSheet', 'bold')

  const applyFont = (style: 'normal' | 'bold', sizePt: number) => {
    doc.setFont('SuguanSheet', style)
    doc.setFontSize(sizePt)
  }
  const textWidth = (text: string) => doc.getTextWidth(text)
  const centerText = (text: string, x: number, y: number) =>
    doc.text(text, x, y, { align: 'center', baseline: 'middle' })
  const leftText = (text: string, x: number, y: number) =>
    doc.text(text, x, y, { align: 'left', baseline: 'middle' })

  layout.pages.forEach((blocks, pi) => {
    if (pi > 0) doc.addPage()
    const firstPage = pi === 0

    if (firstPage) {
      applyFont('bold', PNK_TITLE_FONT_SIZE_PT)
      centerText(layout.title, x0 + tableW / 2, m.top + layout.titleRowH / 2)
      applyFont('normal', PNK_META_FONT_SIZE_PT)
      centerText(
        layout.metaLine,
        x0 + tableW / 2,
        m.top + layout.titleRowH + layout.metaRowH / 2,
      )
    }
    const headerTopY =
      m.top + (firstPage ? layout.titleRowH + layout.metaRowH : 0)
    const headerBottom = headerTopY + layout.headerRowH

    doc.setFillColor(HEADER_FILL.r, HEADER_FILL.g, HEADER_FILL.b)
    doc.rect(x0, headerTopY, tableW, layout.headerRowH, 'F')
    doc.setDrawColor(0, 0, 0)
    for (let i = 0; i < xEdges.length - 1; i++) {
      doc.rect(
        xEdges[i],
        headerTopY,
        xEdges[i + 1] - xEdges[i],
        layout.headerRowH,
        'S',
      )
    }
    applyFont('bold', 10)
    PNK_COLUMN_HEADERS.forEach((header, i) => {
      const cx = (xEdges[i] + xEdges[i + 1]) / 2
      const lines = headerLines(header)
      if (lines.length === 1) {
        centerText(lines[0], cx, headerTopY + layout.headerRowH / 2)
      } else {
        centerText(lines[0], cx, headerTopY + layout.headerRowH * 0.3)
        centerText(lines[1], cx, headerTopY + layout.headerRowH * 0.72)
      }
    })

    let y = headerBottom
    const drawCells = (rowH: number) => {
      for (let i = 0; i < xEdges.length - 1; i++) {
        doc.rect(xEdges[i], y, xEdges[i + 1] - xEdges[i], rowH, 'S')
      }
    }
    const drawBand = (text: string, rowH: number) => {
      doc.setFillColor(HEADER_FILL.r, HEADER_FILL.g, HEADER_FILL.b)
      doc.rect(x0, y, tableW, rowH, 'F')
      drawCells(rowH)
      applyFont('bold', PNK_SECTION_FONT_SIZE_PT)
      centerText(text, x0 + tableW / 2, y + rowH / 2)
    }
    const drawName = (name: string, colIndex: number, rowH: number) => {
      if (!name) return
      const maxWidthMm = layout.colWidthsMm[colIndex] - 1.8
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
      leftText(name, xEdges[colIndex] + 0.8, y + rowH / 2)
    }
    const drawNumber = (value: number | null | undefined, colIndex: number, rowH: number) => {
      if (value == null) return
      applyFont('bold', 10)
      centerText(
        String(value),
        (xEdges[colIndex] + xEdges[colIndex + 1]) / 2,
        y + rowH / 2,
      )
    }

    const renderBlock = (block: PnkPageBlock) => {
      switch (block.kind) {
        case 'section-label': {
          drawBand(layout.sections[block.sectionIndex].label, layout.sectionLabelRowH)
          y += layout.sectionLabelRowH
          return
        }
        case 'roster-row': {
          const row = layout.sections[block.sectionIndex].rows[block.rowIndex]
          drawCells(layout.bodyRowH)
          drawNumber(row.girlsNo, 0, layout.bodyRowH)
          drawName(row.girlsName, 1, layout.bodyRowH)
          drawNumber(row.boysNo, 3, layout.bodyRowH)
          drawName(row.boysName, 4, layout.bodyRowH)
          y += layout.bodyRowH
          return
        }
        case 'organist-label': {
          drawBand(PNK_ORGANIST_LABEL, layout.sectionLabelRowH)
          y += layout.sectionLabelRowH
          return
        }
        case 'organist-row': {
          const row = layout.organistRows[block.rowIndex]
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
          const entries = pnkSignatureEntries(layout.signatures)
          const maxWidthMm = layout.sig.columnWidthMm - 4
          for (let gridRow = 0; gridRow < 2; gridRow++) {
            const rowTop = y + gridRow * layout.sig.gridRowHMm
            for (let c = 0; c < 2; c++) {
              const idx = gridRow * 2 + c
              const cx =
                x0 + (c === 0 ? layout.sig.leftCenterMm : layout.sig.rightCenterMm)
              const name = entries[idx]
              const role = PNK_SIGNATURE_ROLES[idx]
              applyFont('bold', PNK_SIG_NAME_FONT_SIZE_PT)
              const size = fitFontSizePt({
                text: name,
                startSizePt: PNK_SIG_NAME_FONT_SIZE_PT,
                maxWidthMm,
                measureMm: (t, s) => {
                  applyFont('bold', s)
                  return textWidth(t)
                },
              })
              if (name) {
                applyFont('bold', size)
                centerText(name, cx, rowTop + layout.sig.nameCenterMm)
              }
              if (role) {
                applyFont('normal', PNK_SIG_ROLE_FONT_SIZE_PT)
                centerText(role, cx, rowTop + layout.sig.nameRowMm + layout.sig.roleCenterMm)
              }
            }
          }
          y += layout.sig.gridRowHMm * 2
          return
        }
        default: {
          const unreachable: never = block
          throw new Error(`Unhandled PNK sheet block: ${JSON.stringify(unreachable)}`)
        }
      }
    }

    for (const block of blocks) renderBlock(block)
  })

  if (output === 'preview') return doc.output('blob')
  downloadBlob(doc.output('blob'), filename ?? suguanFileName(suguan, 'pdf'))
}

