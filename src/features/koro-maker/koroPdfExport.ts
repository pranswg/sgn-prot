import type { KoroDocument, KoroTable } from '@/core/types/koro'
import type { KoroRosterEntry, KoroSuguanVoiceSection } from '@/lib/koro'
import type { VoicePosition } from '@/core/types/suguan'
import {
  FONT_SIZE_PRESETS,
  docMarginsMm,
  docPaperDimensionsMm,
  resolveFontSizePreset,
} from '@/lib/suguanUtils'
import { fitFontSizePt, suguanSheetAccent } from '@/lib/suguanExport'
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
import {
  resolveSignatureNames,
  type SignatureNames,
} from '@/lib/suguanUtils'

function hexToRgb(hex: string): [number, number, number] {
  const normalized = hex.replace('#', '')
  return [
    Number.parseInt(normalized.slice(0, 2), 16),
    Number.parseInt(normalized.slice(2, 4), 16),
    Number.parseInt(normalized.slice(4, 6), 16),
  ]
}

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

type PanelRow =
  | { kind: 'voice'; section: KoroSuguanVoiceSection }
  | { kind: 'member'; name: string; number: number }

/**
 * The Koro printed as a Choir Suguan sheet. Every table is its own sheet — a
 * page with its own date band (the table's own date, day and time) and its own
 * voice sections — because each formation sings its own service.
 */
export async function exportKoroAsSuguanPdf(
  document: KoroDocument,
  members: KoroRosterEntry[],
  voices: VoicePosition[] = [],
  output: 'download' | 'preview' = 'download',
  filename?: string,
  signatureNames?: SignatureNames,
): Promise<Blob | void> {
  const { jsPDF } = await import('jspdf')
  const fmt = koroSuguanDocFormat(document)
  const dimensions = docPaperDimensionsMm(fmt)
  const margins = docMarginsMm(fmt)
  const pageWidth = dimensions.width
  const containerWidth = pageWidth - margins.left - margins.right
  const halfWidth = containerWidth / 2
  const numberWidth = 9
  const signatureWidth = 20
  const nameWidth = halfWidth - numberWidth - signatureWidth
  const title = document.title.trim() || 'SPECIAL OCCASION'
  const fontPreset = resolveFontSizePreset(fmt)
  const fontScale =
    fontPreset.bodyFontSize / FONT_SIZE_PRESETS.normal.bodyFontSize
  const spacingMm =
    (((fmt.tableSpacingBeforePt ?? 0) + (fmt.tableSpacingAfterPt ?? 0)) *
      25.4) /
    72
  const accent = suguanSheetAccent(document.group)
  const serviceFill = hexToRgb(accent.pagtupadFill)
  const organistForTable = (table: KoroTable) =>
    members.find(
      (member) =>
        member.id ===
        (table.organistMemberId ?? document.organistMemberId ?? ''),
    )

  const pdf = new jsPDF({
    orientation: fmt.orientation,
    unit: 'mm',
    format: [dimensions.width, dimensions.height],
  })
  pdf.setLineWidth(0.2)
  pdf.setDrawColor(0, 0, 0)

  // Match the AWS Choir Suguan sheet font: embed Inter when the assets are
  // reachable (browser), and fall back to jsPDF's built-ins otherwise (the
  // Node test runner has no asset server to fetch them from).
  let sheetFont: string | null = null
  try {
    const regularUrl = (
      await import('@/assets/fonts/Inter-Regular.ttf?url')
    ).default as string
    const boldUrl = (await import('@/assets/fonts/Inter-Bold.ttf?url'))
      .default as string
    const [regularB64, boldB64] = await Promise.all([
      fetchAsBase64(regularUrl),
      fetchAsBase64(boldUrl),
    ])
    pdf.addFileToVFS('Inter-Regular.ttf', regularB64)
    pdf.addFont('Inter-Regular.ttf', 'SuguanSheet', 'normal')
    pdf.addFileToVFS('Inter-Bold.ttf', boldB64)
    pdf.addFont('Inter-Bold.ttf', 'SuguanSheet', 'bold')
    sheetFont = 'SuguanSheet'
  } catch {
    sheetFont = null
  }
  const FONT = sheetFont ?? 'helvetica'
  const sig =
    signatureNames ??
    resolveSignatureNames(
      { dutyRoles: [], destinadoName: document.destinadoName },
      members,
    )
  const centerX = pageWidth / 2

  const rowsForSections = (sections: KoroSuguanVoiceSection[]): PanelRow[] =>
    sections.flatMap((section) => [
      { kind: 'voice' as const, section },
      ...section.members.map((name, index) => ({
        kind: 'member' as const,
        name,
        number: index + 1,
      })),
    ])

  const drawSheet = (table: KoroTable, firstPage: boolean) => {
    if (!firstPage)
      pdf.addPage([dimensions.width, dimensions.height], fmt.orientation)

    const choirTitle = (table.title ?? '').trim() || 'PRINCIPAL CHOIR'
    const dateLabel = table.date ? formatDateLongDate(table.date) : ''
    const serviceDay = koroDayLabel(table.date)
    const serviceTime =
      (table.time ?? '').trim() || document.serviceTime?.trim() || '06:00'
    const sections = buildKoroTableVoiceSections(table, members, voices)
    const [leftSections, rightSections] = balanceKoroVoiceSections(sections)
    const leftRows = rowsForSections(leftSections)
    const rightRows = rowsForSections(rightSections)
    const organist = organistForTable(table)

    const PT_TO_MM = 25.4 / 72
    const headingLineHeight = (pt: number, fit: number) =>
      Math.max(6, pt * fit) * PT_TO_MM * 1.2
    const titlePt = fontPreset.titleFontSize
    const choirTitlePt = fontPreset.headerFontSize
    /** Heading block at a given fit scale: the occasion title wraps instead of
     *  running over the choir (table) title line below it. */
    const measureHeading = (fit: number) => {
      pdf.setFont('times', 'italic')
      pdf.setFontSize(Math.max(6, titlePt * fit))
      const occasionLines = title
        ? (pdf.splitTextToSize(title.toUpperCase(), containerWidth - 8) as string[])
        : []
      const firstLineH = headingLineHeight(titlePt, fit)
      const occasionH = occasionLines.length * firstLineH
      const choirLineH = headingLineHeight(choirTitlePt, fit)
      return {
        occasionLines,
        firstLineH,
        choirLineH,
        height: firstLineH + occasionH + choirLineH + 1.5,
      }
    }
    const dateBandHeight = 10 * fontScale
    const columnHeaderHeight = 7 * fontScale
    const voiceRowHeight = 6 * fontScale
    const memberRowHeight = 5.8 * fontScale
    const signatureHeight = 17 * fontScale
    const organistHeight = organist
      ? voiceRowHeight + memberRowHeight + spacingMm * 2
      : 0
    const rowCount = Math.max(leftRows.length, rightRows.length, 1)
    // A Suguan sheet is one page per table by design, so it always fits to
    // the page (whatever the scaling option); spacing adds on top of the
    // scaled row heights, as in the Organist PDF.
    const nonHeadingHeight =
      dateBandHeight +
      columnHeaderHeight +
      rowCount * (Math.max(voiceRowHeight, memberRowHeight) + spacingMm) +
      organistHeight +
      signatureHeight
    const availableHeight = dimensions.height - margins.top - margins.bottom
    let headingGeom = measureHeading(1)
    let scale = Math.min(
      1,
      Math.max(0.4, availableHeight / (nonHeadingHeight + headingGeom.height)),
    )
    // Two passes so a title that wraps only after fitting still fits.
    for (let pass = 0; pass < 2; pass += 1) {
      headingGeom = measureHeading(scale)
      scale = Math.min(
        1,
        Math.max(
          0.4,
          (availableHeight - headingGeom.height) / nonHeadingHeight,
        ),
      )
    }
    headingGeom = measureHeading(scale)
    const scaledHeading = headingGeom.height
    const scaledDateBand = dateBandHeight * scale
    const scaledColumnHeader = columnHeaderHeight * scale
    const scaledVoiceRow = voiceRowHeight * scale + spacingMm
    const scaledMemberRow = memberRowHeight * scale + spacingMm
    const scaledSignature = signatureHeight * scale
    const scaledOrganistVoice = scaledVoiceRow
    const scaledOrganistMember = scaledMemberRow

    let y = margins.top

    // The title header keeps its own classic fonts (Helvetica bold +
    // Times italic) regardless of the body font below it. Each line advances
    // by its own scaled height, so the occasion title never runs into the
    // choir (table) title line above the date band.
    const headingTop = y
    let cursor = headingTop
    const drawHeadingLine = (text: string, pt: number, lineH: number) => {
      pdf.setFontSize(Math.max(6, pt * scale))
      pdf.text(text, centerX, cursor + lineH * 0.78, { align: 'center' })
      cursor += lineH
    }
    pdf.setFont('helvetica', 'bold')
    drawHeadingLine(
      'SUGUAN NG MGA MANG-AAWIT',
      titlePt,
      headingGeom.firstLineH,
    )
    pdf.setFont('times', 'italic')
    for (const line of headingGeom.occasionLines) {
      drawHeadingLine(line, titlePt, headingGeom.firstLineH)
    }
    pdf.setFont('helvetica', 'bold')
    drawHeadingLine(
      choirTitle.toUpperCase(),
      choirTitlePt,
      headingGeom.choirLineH,
    )
    y = headingTop + scaledHeading

    const drawCell = (
      x: number,
      width: number,
      height: number,
      fill: [number, number, number],
    ) => {
      pdf.setFillColor(...fill)
      pdf.rect(x, y, width, height, 'FD')
    }
    const drawPanelRow = (
      x: number,
      row: PanelRow | undefined,
      rowHeight: number,
    ) => {
      const fill: [number, number, number] = [255, 255, 255]
      const widths = [numberWidth, nameWidth, signatureWidth]
      let cellX = x
      for (const width of widths) {
        drawCell(cellX, width, rowHeight, fill)
        cellX += width
      }

      if (row?.kind === 'voice') {
        pdf.setFont(FONT, 'bold')
        pdf.setFontSize(Math.max(6, fontPreset.headerFontSize * scale))
        pdf.text(row.section.label, x + numberWidth + 2, y + rowHeight * 0.68)
      } else if (row?.kind === 'member') {
        pdf.setFont(FONT, 'normal')
        pdf.setFontSize(Math.max(6, fontPreset.bodyFontSize * scale))
        pdf.text(`${row.number}.`, x + numberWidth / 2, y + rowHeight * 0.68, {
          align: 'center',
        })
        const fittedSize = fitFontSizePt({
          text: row.name,
          startSizePt: fontPreset.bodyFontSize * scale,
          maxWidthMm: nameWidth - 4,
          measureMm: (text, sizePt) => {
            pdf.setFontSize(sizePt)
            return pdf.getTextWidth(text)
          },
        })
        pdf.setFontSize(fittedSize)
        pdf.text(row.name, x + numberWidth + 2, y + rowHeight * 0.68)
      }
    }

    drawCell(margins.left, containerWidth, scaledDateBand, serviceFill)
    pdf.setFont(FONT, 'bold')
    pdf.setFontSize(Math.max(6, fontPreset.headerFontSize * scale))
    pdf.text(`PETSA: ${dateLabel}`, margins.left + 3, y + scaledDateBand * 0.65)
    pdf.text(serviceDay.toUpperCase(), centerX, y + scaledDateBand * 0.65, {
      align: 'center',
    })
    pdf.text(
      formatKoroTime(serviceTime),
      pageWidth - margins.right - 3,
      y + scaledDateBand * 0.65,
      { align: 'right' },
    )
    y += scaledDateBand

    const drawPanelHeader = (x: number) => {
      const widths = [numberWidth, nameWidth, signatureWidth]
      const labels = ['Blg.', 'Pangalan', 'Lagda']
      let cellX = x
      for (let index = 0; index < widths.length; index++) {
        drawCell(cellX, widths[index], scaledColumnHeader, [255, 255, 255])
        pdf.setFont(FONT, 'bold')
        pdf.setFontSize(Math.max(6, fontPreset.headerFontSize * scale))
        pdf.text(
          labels[index],
          cellX + widths[index] / 2,
          y + scaledColumnHeader * 0.68,
          { align: 'center' },
        )
        cellX += widths[index]
      }
    }
    drawPanelHeader(margins.left)
    drawPanelHeader(margins.left + halfWidth)
    y += scaledColumnHeader

    for (let index = 0; index < rowCount; index++) {
      const left = leftRows[index]
      const right = rightRows[index]
      const rowHeight =
        left?.kind === 'voice' || right?.kind === 'voice'
          ? scaledVoiceRow
          : scaledMemberRow
      drawPanelRow(margins.left, left, rowHeight)
      drawPanelRow(margins.left + halfWidth, right, rowHeight)
      y += rowHeight
    }

    if (organist) {
      const organistHeader: PanelRow = {
        kind: 'voice',
        section: { voicePosition: '', label: 'ORGANISTA', members: [] },
      }
      drawPanelRow(margins.left, organistHeader, scaledOrganistVoice)
      drawPanelRow(margins.left + halfWidth, undefined, scaledOrganistVoice)
      y += scaledOrganistVoice
      drawPanelRow(
        margins.left,
        {
          kind: 'member',
          name: `${organist.lastName}, ${organist.firstName}`,
          number: 1,
        },
        scaledOrganistMember,
      )
      drawPanelRow(margins.left + halfWidth, undefined, scaledOrganistMember)
      y += scaledOrganistMember
    }

    const signatureHalf = containerWidth / 2
    const signatories = [
      { name: sig.pmName, label: 'PANGULONG MANG-AAWIT' },
      { name: sig.destinadoName, label: 'DESTINADO' },
    ]
    for (let index = 0; index < signatories.length; index++) {
      const x = margins.left + index * signatureHalf
      drawCell(x, signatureHalf, scaledSignature, [255, 255, 255])
      const { name, label } = signatories[index]
      if (name) {
        pdf.setFont(FONT, 'bold')
        const fittedSize = fitFontSizePt({
          text: name,
          startSizePt: fontPreset.bodyFontSize * scale,
          maxWidthMm: signatureHalf * 0.6 - 4,
          measureMm: (text, sizePt) => {
            pdf.setFontSize(sizePt)
            return pdf.getTextWidth(text)
          },
        })
        pdf.setFontSize(fittedSize)
        pdf.text(name, x + signatureHalf / 2, y + scaledSignature * 0.36, {
          align: 'center',
        })
      }
      pdf.setFont(FONT, 'normal')
      pdf.setFontSize(Math.max(6, fontPreset.smallFontSize * scale))
      pdf.text(label, x + signatureHalf / 2, y + scaledSignature * 0.72, {
        align: 'center',
      })
      pdf.line(
        x + signatureHalf * 0.2,
        y + scaledSignature * 0.44,
        x + signatureHalf * 0.8,
        y + scaledSignature * 0.44,
      )
    }
    pdf.rect(
      margins.left,
      margins.top,
      containerWidth,
      y + scaledSignature - margins.top,
    )
  }

  document.tables.forEach((table, index) => drawSheet(table, index === 0))

  if (output === 'preview') return pdf.output('blob')
  pdf.save(
    filename ?? exportFileName(koroExportDocumentName(title, 'suguan'), 'pdf'),
  )
}
