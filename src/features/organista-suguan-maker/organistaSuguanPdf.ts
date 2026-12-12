import type { SuguanDocFormat } from '@/core/types/suguan'
import type { OrganistaSuguanService } from '@/core/types/organistaSuguan'
import {
  docMarginsMm,
  docPaperDimensionsMm,
  normalizeDocFormat,
  resolveFontSizePreset,
} from '@/lib/suguanUtils'
import { organistaDateLabel } from './organistaDateLabel'
import segoeScriptUrl from '@/assets/fonts/SegoeScript.ttf'

let segoeScriptBase64: string | null = null
async function segoeScriptBase64Once(): Promise<string> {
  if (segoeScriptBase64) return segoeScriptBase64
  const bytes = new Uint8Array(await (await fetch(segoeScriptUrl)).arrayBuffer())
  let binary = ''
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
  }
  segoeScriptBase64 = btoa(binary)
  return segoeScriptBase64
}

type OrganistaService = OrganistaSuguanService

export async function buildOrganistaSuguanPdf(
  churchName: string,
  pagsasanayDate: string,
  services: OrganistaService[],
  format: SuguanDocFormat,
  pmName: string,
  destinadoName: string,
): Promise<Blob> {
  const { jsPDF } = await import('jspdf')

  const normalizedFormat = normalizeDocFormat(format)
  const dimensions = docPaperDimensionsMm(normalizedFormat)
  const margins = docMarginsMm(normalizedFormat)
  const fontPreset = resolveFontSizePreset(normalizedFormat)
  const dateLine = organistaDateLabel(pagsasanayDate)
  const scriptFontSizePt = fontPreset.headerFontSize * 1.4
  const churchFontSizePt = fontPreset.headerFontSize * 1.25
  const dateFontSizePt = fontPreset.headerFontSize * 1.05
  const ptToMm = 25.4 / 72
  const spacingBeforeMm =
    (normalizedFormat.tableSpacingBeforePt ?? 0) * ptToMm
  const spacingAfterMm =
    (normalizedFormat.tableSpacingAfterPt ?? 0) * ptToMm
  const tableSpacingMm = spacingBeforeMm + spacingAfterMm
  const churchLineHeight = churchFontSizePt * ptToMm * 1.1
  const scriptLineHeight = scriptFontSizePt * ptToMm * 1.1
  const dateLineHeight = dateLine ? dateFontSizePt * ptToMm * 1.1 : 0
  const headingGap = 0.4
  const headingHeight =
    churchLineHeight +
    scriptLineHeight +
    dateLineHeight +
    headingGap * (dateLine ? 2 : 1)
  const serviceHeadingBaseHeight = fontPreset.headerFontSize * 0.42 + 2
  const headerRowBaseHeight = Math.max(
    8.5,
    fontPreset.smallFontSize * 0.42 * 2 + 1,
  )
  const rowBaseHeight = Math.max(8, fontPreset.bodyFontSize * 0.72)
  const serviceGap = 2.5
  const signatureNameHeight = Math.max(8, fontPreset.bodyFontSize * 0.8)
  const signatureRoleHeight = Math.max(5, fontPreset.smallFontSize * 0.5)
  const signatureHeight = signatureNameHeight + signatureRoleHeight + 4
  const signatureGapMm = 16
  const contentHeight =
    headingHeight +
    3 +
    services.length *
      (serviceHeadingBaseHeight +
        headerRowBaseHeight +
        rowBaseHeight * 2 +
        serviceGap) +
    signatureGapMm +
    signatureHeight
  const availableHeight =
    dimensions.height - margins.top - margins.bottom
  const autoScale =
    contentHeight <= availableHeight ? 1 : availableHeight / contentHeight
  const scale =
    normalizedFormat.scaling === 'fit-page'
      ? Math.min(1, autoScale)
      : normalizedFormat.scaling === 'auto' && autoScale >= 0.62
        ? autoScale
        : 1

  const pdf = new jsPDF({
    orientation: normalizedFormat.orientation,
    unit: 'mm',
    format: [dimensions.width, dimensions.height],
  })

  // The script heading is real text, not a raster. Register the same
  // Segoe Script the preview would use; if the file cannot be fetched,
  // fall back to a built-in serif rather than dropping the heading.
  let scriptFontName = 'times'
  let scriptFontStyle = 'bold'
  try {
    pdf.addFileToVFS('SegoeScript.ttf', await segoeScriptBase64Once())
    pdf.addFont('SegoeScript.ttf', 'SegoeScript', 'normal')
    scriptFontName = 'SegoeScript'
    scriptFontStyle = 'normal'
  } catch {
    // keep the built-in fallback
  }

  const pageWidth = dimensions.width
  const pageHeight = dimensions.height
  const contentWidth = pageWidth - margins.left - margins.right
  const centerX = pageWidth / 2
  let y = margins.top

  pdf.setDrawColor(0, 0, 0)
  pdf.setTextColor(0, 0, 0)
  pdf.setLineWidth(0.2)
  const drawPageHeading = () => {
    let headingY = margins.top + churchLineHeight * scale / 2
    pdf.setFont('times', 'normal')
    pdf.setFontSize(churchFontSizePt * scale)
    const churchLine = churchName.trim()
    if (churchLine) {
      pdf.text(`Lokal ng ${churchLine}`, centerX, headingY, {
        align: 'center',
        baseline: 'middle',
      })
    }
    headingY +=
      (churchLineHeight / 2 + headingGap + scriptLineHeight / 2) * scale

    pdf.setFont(scriptFontName, scriptFontStyle)
    pdf.setFontSize(scriptFontSizePt * scale)
    pdf.text('SUGUAN NG MGA ORGANISTA', centerX, headingY, {
      align: 'center',
      baseline: 'middle',
      maxWidth: contentWidth,
    })
    headingY +=
      (scriptLineHeight / 2 + headingGap + dateLineHeight / 2) * scale

    if (dateLine) {
      pdf.setFont('times', 'normal')
      pdf.setFontSize(dateFontSizePt * scale)
      pdf.text(dateLine, centerX, headingY, {
        align: 'center',
        baseline: 'middle',
        maxWidth: contentWidth,
      })
      headingY += dateLineHeight / 2 * scale
    }
    return headingY + 3 * scale
  }
  y = drawPageHeading()

  const topRowHeight = headerRowBaseHeight * scale
  const scaledRowHeight = rowBaseHeight * scale + tableSpacingMm
  const scaledServiceHeadingHeight = serviceHeadingBaseHeight * scale
  const columnWidths = [0.12, 0.28, 0.2, 0.2, 0.2].map(
    (ratio) => contentWidth * ratio,
  )
  const headers = [
    '',
    'Pangalan',
    'Contact Number',
    'Lagda sa Pagtanggap',
    'Lagda sa Pagtupad',
  ]

  const drawHeaders = (top: number) => {
    let x = margins.left
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(fontPreset.smallFontSize * scale)
    const lineHeight = fontPreset.smallFontSize * 0.42 * scale
    for (let index = 0; index < headers.length; index++) {
      const width = columnWidths[index]
      pdf.rect(x, top, width, topRowHeight)
      const lines = pdf.splitTextToSize(headers[index].toUpperCase(), width - 2)
      if (lines.length > 0 && lines[0] !== '') {
        const textHeight = lines.length * lineHeight
        pdf.text(lines, x + width / 2, top + (topRowHeight - textHeight) / 2 + lineHeight * 0.8, {
          align: 'center',
        })
      }
      x += width
    }
  }

  const serviceHeight =
    scaledServiceHeadingHeight +
    topRowHeight +
    scaledRowHeight * 2 +
    serviceGap * scale
  const scaledSignatureHeight = signatureHeight * scale

  for (const service of services) {
    if (y + serviceHeight > pageHeight - margins.bottom) {
      pdf.addPage([dimensions.width, dimensions.height], normalizedFormat.orientation)
      y = await drawPageHeading()
    }

    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(fontPreset.headerFontSize * scale)
    pdf.text(
      (service.heading || 'Service').toUpperCase(),
      margins.left,
      y + scaledServiceHeadingHeight * 0.7,
    )
    y += scaledServiceHeadingHeight
    drawHeaders(y)
    y += topRowHeight

    const rows = [
      { label: 'Organista', value: service.organist },
      { label: 'Reserba', value: service.reserve },
    ]

    for (const row of rows) {
      const rowTop = y
      let cellX = margins.left
      for (let index = 0; index < columnWidths.length; index++) {
        const width = columnWidths[index]
        pdf.rect(cellX, rowTop, width, scaledRowHeight)
        pdf.setFont('helvetica', 'bold')
        pdf.setFontSize(fontPreset.smallFontSize * scale)
        if (index === 0) {
          pdf.setFont('helvetica', 'normal')
          pdf.text(
            row.label.toUpperCase(),
            cellX + 2,
            rowTop + scaledRowHeight * 0.67,
            { maxWidth: width - 4 },
          )
        } else if (index === 1 && row.value.trim()) {
          pdf.setFont('helvetica', 'bold')
          pdf.setFontSize(fontPreset.bodyFontSize * scale)
          pdf.text(
            row.value,
            cellX + 2,
            rowTop +
              rowBaseHeight * scale * 0.67 +
              spacingBeforeMm,
            { maxWidth: width - 4 },
          )
        }
        cellX += width
      }
      y += scaledRowHeight
    }
    y += serviceGap * scale
  }

  if (
    y + signatureGapMm * scale + scaledSignatureHeight >
    pageHeight - margins.bottom
  ) {
    pdf.addPage([dimensions.width, dimensions.height], normalizedFormat.orientation)
    y = await drawPageHeading()
  }

  const signatureColumnWidth = contentWidth / 2
  const signatureCenters = [
    margins.left + signatureColumnWidth / 2,
    margins.left + signatureColumnWidth * 1.5,
  ]
  const signatureNames = [pmName, destinadoName]
  const signatureRoles = ['PANGULONG MANG-AAWIT', 'DESTINADO']
  const nameY = y + signatureGapMm * scale

  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(fontPreset.bodyFontSize * scale)
  for (let index = 0; index < signatureNames.length; index++) {
    const center = signatureCenters[index]
    const name = signatureNames[index].trim()
    pdf.text(name, center, nameY, {
      align: 'center',
      baseline: 'middle',
      maxWidth: signatureColumnWidth - 8,
    })
    const nameWidth = name
      ? Math.min(pdf.getTextWidth(name), signatureColumnWidth - 8)
      : 34 * scale
    pdf.setLineWidth(0.25)
    pdf.line(
      center - nameWidth / 2 - 2 * scale,
      nameY + signatureNameHeight * scale / 2,
      center + nameWidth / 2 + 2 * scale,
      nameY + signatureNameHeight * scale / 2,
    )
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(fontPreset.smallFontSize * scale)
    pdf.text(signatureRoles[index], center, nameY + signatureNameHeight * scale + signatureRoleHeight * scale / 2, {
      align: 'center',
      baseline: 'middle',
    })
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(fontPreset.bodyFontSize * scale)
  }

  return pdf.output('blob')
}
