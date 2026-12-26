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
  fitFontSizePt,
  PT_TO_MM,
  SIG_RULE_BORDER,
  SIG_RULE_PAD,
  suguanSheetAccent,
  type SheetMembers,
  type SheetPageBlock,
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
import { exportPnkSuguanPdf } from './pnkSuguanPdfExport'
import sheetRegularUrl from '@/assets/fonts/Inter-Regular.ttf?url'
import sheetBoldUrl from '@/assets/fonts/Inter-Bold.ttf?url'
import bookAntiquaRegularUrl from '@/assets/fonts/BookAntiqua-Regular.ttf?url'
import bookAntiquaBoldUrl from '@/assets/fonts/BookAntiqua-Bold.ttf?url'

const BORDER = { r: 0, g: 0, b: 0 }
const HEADER_FILL = { r: 242, g: 242, b: 242 }

const hexRgb = (hex: string): { r: number; g: number; b: number } => ({
  r: parseInt(hex.slice(1, 3), 16),
  g: parseInt(hex.slice(3, 5), 16),
  b: parseInt(hex.slice(5, 7), 16),
})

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

export async function exportSuguanPdf(
  suguan: Suguan,
  members: SheetMembers[],
  docFormat?: SuguanDocFormat | null,
  titleOverride?: string,
  output: 'download' | 'preview' = 'download',
  filename?: string,
): Promise<Blob | void> {
  if (isPnkSuguan(suguan)) {
    return exportPnkSuguanPdf(suguan, members, docFormat, output, filename)
  }
  const { jsPDF } = await import('jspdf')
  const layout = computeSuguanLayout(suguan, members, docFormat)
  const { fmt, fs } = layout
  const m = layout.margins
  const sigGeo = layout.sig
  const accent = suguanSheetAccent(suguan.group)
  const isExtraOccasion = Boolean(suguan.extraOccasion)
  const paragraphOffsetMm =
    (((layout.fmt.tableSpacingBeforePt ?? 0) -
      (layout.fmt.tableSpacingAfterPt ?? 0)) *
      PT_TO_MM) /
    2
  const extraHeading = isExtraOccasion
    ? extraOccasionSheetHeading(suguan)
    : null
  const sheetFont = isExtraOccasion ? 'ExtraOccasionSheet' : 'SuguanSheet'
  const extraOccasionRgb = hexRgb(EXTRA_OCCASION_FILL)
  const scheduleRgb = hexRgb(accent.scheduleFill)

  // `layout.scale` tightens rows only; every font size stays as configured.
  const titleSz = fs.titleFontSize
  const headerSz = fs.headerFontSize
  const bodySz = layout.bodyFontSizePt

  const x0 = m.left
  const tableW = layout.paperWidthMm - m.left - m.right
  const xName = x0 + layout.noColWidthMm
  const eventXs = layout.events.map(
    (_, i) => xName + layout.nameColWidthMm + i * layout.eventColWidthMm,
  )
  const x1 = xName + layout.nameColWidthMm + layout.events.length * layout.eventColWidthMm

  // These are the same Inter files the preview registers as `SuguanSheet`, so the
  // export and the on-screen preview render an identical typeface.
  const [regularB64, boldB64] = await Promise.all([
    fetchAsBase64(isExtraOccasion ? bookAntiquaRegularUrl : sheetRegularUrl),
    fetchAsBase64(isExtraOccasion ? bookAntiquaBoldUrl : sheetBoldUrl),
  ])

  const doc = new jsPDF({
    orientation: fmt.orientation as 'landscape' | 'portrait',
    unit: 'mm',
    format: [layout.paperWidthMm, layout.paperHeightMm],
  })
  doc.setLineWidth(0.13)
  doc.setTextColor(0, 0, 0)
  const regularFontFile = isExtraOccasion
    ? 'BookAntiqua-Regular.ttf'
    : 'Inter-Regular.ttf'
  const boldFontFile = isExtraOccasion
    ? 'BookAntiqua-Bold.ttf'
    : 'Inter-Bold.ttf'
  doc.addFileToVFS(regularFontFile, regularB64)
  doc.addFont(regularFontFile, sheetFont, 'normal')
  doc.addFileToVFS(boldFontFile, boldB64)
  doc.addFont(boldFontFile, sheetFont, 'bold')

  const applyFont = (style: 'normal' | 'bold', sizePt: number) => {
    doc.setFont(sheetFont, style)
    doc.setFontSize(sizePt)
  }
  const textWidth = (text: string) => doc.getTextWidth(text)
  const centerText = (text: string, x: number, y: number) =>
    doc.text(text, x, y, { align: 'center', baseline: 'middle' })
  const leftText = (text: string, x: number, y: number) =>
    doc.text(text, x, y, { align: 'left', baseline: 'middle' })

  const drawTop = (firstPage: boolean) => {
    const headerTopY =
      layout.headerTopY -
      (isExtraOccasion && !firstPage ? layout.titleRowH : 0)

    if (extraHeading && firstPage) {
      const centerX = x0 + tableW / 2
      const localeSize = EXTRA_OCCASION_LOCALE_FONT_SIZE_PT
      const occasionTitleSize = EXTRA_OCCASION_TITLE_FONT_SIZE_PT
      const subtitleSize = EXTRA_OCCASION_SUBTITLE_FONT_SIZE_PT
      const localeH = localeSize * 1.2 * PT_TO_MM
      const titleH = occasionTitleSize * 1.2 * PT_TO_MM
      const subtitleH = subtitleSize * 1.2 * PT_TO_MM
      const gap = EXTRA_OCCASION_LOCALE_FONT_SIZE_PT * 0.6 * PT_TO_MM
      const textH = localeH + titleH + subtitleH + gap * 2
      let textY = m.top + Math.max(0, (layout.titleRowH - textH) / 2)
      if (extraHeading.locale) {
        applyFont('normal', localeSize)
        centerText(extraHeading.locale, centerX, textY + localeH / 2)
      }
      textY += localeH + gap
      applyFont('bold', occasionTitleSize)
      centerText(extraHeading.title, centerX, textY + titleH / 2)
      textY += titleH + gap
      applyFont('normal', subtitleSize)
      centerText(extraHeading.subtitle, centerX, textY + subtitleH / 2)
    } else if (!extraHeading) {
      doc.setDrawColor(BORDER.r, BORDER.g, BORDER.b)
      doc.line(x0, m.top, x1, m.top)
      doc.line(x0, headerTopY, x1, headerTopY)
      doc.line(x0, m.top, x0, headerTopY)
      doc.line(x1, m.top, x1, headerTopY)

      applyFont('bold', titleSz)
      const titleLines = doc.splitTextToSize(
        titleOverride?.trim() || suguanSheetTitle(suguan),
        tableW - 1.1,
      )
      const titleLineH = titleSz * 1.15 * PT_TO_MM
      const titleBlockH = titleLines.length * titleLineH
      let titleY = m.top + Math.max(0.5, (layout.titleRowH - titleBlockH) / 2)
      for (const line of titleLines) {
        centerText(line, x0 + tableW / 2, titleY + titleLineH / 2)
        titleY += titleLineH
      }
    }

    const headerFill = isExtraOccasion ? extraOccasionRgb : HEADER_FILL
    doc.setFillColor(headerFill.r, headerFill.g, headerFill.b)
    doc.rect(x0, headerTopY, layout.noColWidthMm, layout.headerRowH * 2, 'F')
    doc.rect(xName, headerTopY, layout.nameColWidthMm, layout.headerRowH * 2, 'F')

    layout.events.forEach((e, i) => {
      const fill = isExtraOccasion
        ? extraOccasionRgb
        : e.type === 'pagsasanay'
          ? extraOccasionRgb
          : hexRgb(accent.pagtupadFill)
      doc.setFillColor(fill.r, fill.g, fill.b)
      doc.rect(
        eventXs[i],
        headerTopY,
        layout.eventColWidthMm,
        layout.headerRowH * (isExtraOccasion ? 2 : 1),
        'F',
      )
      if (!isExtraOccasion) {
        doc.rect(
          eventXs[i],
          headerTopY + layout.headerRowH,
          layout.eventColWidthMm,
          layout.headerRowH,
          'F',
        )
      }
    })

    const headerBottom = headerTopY + layout.headerRowH * 2
    doc.setDrawColor(BORDER.r, BORDER.g, BORDER.b)
    doc.line(x0, headerTopY, x1, headerTopY)
    if (layout.events.length > 0 && !isExtraOccasion) {
      doc.line(eventXs[0], headerTopY + layout.headerRowH, x1, headerTopY + layout.headerRowH)
    }
    doc.line(x0, headerBottom, x1, headerBottom)
    ;[x0, xName, ...eventXs, x1].forEach((vx) => {
      doc.line(vx, headerTopY, vx, headerBottom)
    })

    applyFont(
      'bold',
      isExtraOccasion ? EXTRA_OCCASION_HEADER_FONT_SIZE_PT : headerSz,
    )
    centerText(
      isExtraOccasion ? 'Blg.' : 'No.',
      x0 + layout.noColWidthMm / 2,
      headerTopY + layout.headerRowH,
    )
    centerText(
      isExtraOccasion ? 'PANGALAN' : 'Pangalan',
      xName + layout.nameColWidthMm / 2,
      headerTopY + layout.headerRowH,
    )
    applyFont('bold', headerSz)
    layout.events.forEach((e, i) => {
      const cx = eventXs[i] + layout.eventColWidthMm / 2
      if (isExtraOccasion) {
        applyFont('bold', EXTRA_OCCASION_HEADER_FONT_SIZE_PT)
        centerText(
          eventTypeLabel(e.type, e.label),
          cx,
          headerTopY + layout.headerRowH / 2,
        )
        centerText(
          formatEventDate(e),
          cx,
          headerTopY + layout.headerRowH * 1.5,
        )
      } else {
        centerText(
          eventTypeLabel(e.type, e.label),
          cx,
          headerTopY + layout.headerRowH / 2,
        )
        applyFont('bold', headerSz * 0.95)
        centerText(
          formatEventDate(e),
          cx,
          headerTopY + layout.headerRowH * 1.5,
        )
      }
      applyFont('bold', headerSz)
    })
  }

  layout.pages.forEach((blocks, pi) => {
    if (pi > 0) doc.addPage()
    const firstPage = pi === 0
    drawTop(firstPage)

    let y =
      layout.headerTopY -
      (isExtraOccasion && !firstPage ? layout.titleRowH : 0) +
      layout.headerRowH * 2
    const cols = [
      { x: x0, w: layout.noColWidthMm },
      { x: xName, w: layout.nameColWidthMm },
      ...eventXs.map((x, i) => ({ x, w: layout.eventColWidthMm, i })),
    ]

    const renderBlock = (block: SheetPageBlock) => {
      switch (block.kind) {
        case 'section-label': {
          const section = layout.sections[block.sectionIndex]
          const isBandHeading =
            section.headingType === 'schedule' ||
            section.headingType === 'service'
          if (!isExtraOccasion || isBandHeading) {
            const sectionFill = isExtraOccasion ? extraOccasionRgb : scheduleRgb
            doc.setFillColor(sectionFill.r, sectionFill.g, sectionFill.b)
            if (isExtraOccasion) {
              doc.rect(x0, y, tableW, layout.sectionLabelRowH, 'F')
            } else {
              doc.rect(
                xName,
                y,
                layout.nameColWidthMm,
                layout.sectionLabelRowH,
                'F',
              )
            }
          }
          doc.rect(x0, y, layout.noColWidthMm, layout.sectionLabelRowH, 'S')
          doc.rect(xName, y, layout.nameColWidthMm, layout.sectionLabelRowH, 'S')
          for (const ev of eventXs) {
            doc.rect(ev, y, layout.eventColWidthMm, layout.sectionLabelRowH, 'S')
          }
          applyFont(
            'bold',
            section.headingType === 'voice'
              ? EXTRA_OCCASION_VOICE_FONT_SIZE_PT
              : isExtraOccasion
                ? EXTRA_OCCASION_SCHEDULE_FONT_SIZE_PT
                : headerSz,
          )
          centerText(
            isExtraOccasion && isBandHeading
              ? section.label.toLocaleUpperCase()
              : section.label,
            section.headingType === 'voice'
              ? xName + 0.79 + textWidth(section.label) / 2
              : xName + layout.nameColWidthMm / 2,
            y + layout.sectionLabelRowH / 2,
          )
          y += layout.sectionLabelRowH
          return
        }
        case 'member': {
          const section = layout.sections[block.sectionIndex]
          const row = section.rows[block.rowIndex]
          const isOic = row.name.endsWith(' - OIC')
          const nameSize = fitFontSizePt({
            text: row.name,
            startSizePt: bodySz,
            maxWidthMm: layout.nameColWidthMm - 1.6,
            measureMm: (t, s) => {
              if (isOic) {
                // The marker renders bold, so the fitted size must reserve the
                // wider bold glyphs or the marker overflows the name column.
                applyFont('normal', s)
                const baseW = textWidth(t.slice(0, -6))
                applyFont('bold', s)
                return baseW + textWidth(t.slice(-6))
              }
              applyFont('normal', s)
              return textWidth(t)
            },
          })
          for (const col of cols) {
            doc.rect(col.x, y, col.w, layout.bodyRowH, 'S')
          }
          applyFont(
            'normal',
            isExtraOccasion
              ? EXTRA_OCCASION_NUMBER_FONT_SIZE_PT
              : layout.fs.headerFontSize,
          )
          centerText(
            String(row.no),
            x0 + layout.noColWidthMm / 2,
            y + layout.bodyRowH / 2,
          )
          // The number is drawn at header size, so the name size has to be
          // re-applied before the name or every roster prints at header size.
          applyFont('normal', nameSize)
          if (isOic) {
            const baseName = row.name.slice(0, -6)
            leftText(
              baseName,
              xName + 0.79,
              y + layout.bodyRowH / 2 + paragraphOffsetMm,
            )
            const baseW = textWidth(baseName)
            applyFont('bold', nameSize)
            leftText(
              row.name.slice(-6),
              xName + 0.79 + baseW,
              y + layout.bodyRowH / 2 + paragraphOffsetMm,
            )
          } else {
            leftText(
              row.name,
              xName + 0.79,
              y + layout.bodyRowH / 2 + paragraphOffsetMm,
            )
          }
          y += layout.bodyRowH
          return
        }
        case 'sig-gap': {
          y += sigGeo.gapMm
          return
        }
        case 'sig-name': {
          const { pmName, destinadoName } = resolveSignatureNames(suguan, members)
          const maxWidthMm = sigGeo.columnWidthMm - 2 * SIG_RULE_PAD
          const measure = (t: string, s: number) => {
            applyFont('bold', s)
            return textWidth(t)
          }
          const entries = [
            { name: pmName, cx: x0 + sigGeo.leftCenterMm },
            { name: destinadoName, cx: x0 + sigGeo.rightCenterMm },
          ].map(({ name, cx }) => ({
            name,
            cx,
            sizePt: fitFontSizePt({
              text: name,
              startSizePt: sigGeo.nameFontSizePt,
              maxWidthMm,
              measureMm: measure,
            }),
          }))

          const nameCenterY = y + sigGeo.nameCenterMm
          doc.setDrawColor(0, 0, 0)
          doc.setLineWidth(SIG_RULE_BORDER)
          for (const { name, cx, sizePt } of entries) {
            applyFont('bold', sizePt)
            centerText(name, cx, nameCenterY)
            const half = textWidth(name) / 2 + SIG_RULE_PAD
            const ruleY = nameCenterY + sigGeo.ruleOffsetMm
            doc.line(cx - half, ruleY, cx + half, ruleY)
          }
          doc.setDrawColor(BORDER.r, BORDER.g, BORDER.b)
          doc.setLineWidth(0.13)
          y += sigGeo.nameRowMm
          return
        }
        case 'sig-title': {
          applyFont('normal', sigGeo.roleFontSizePt)
          const roleY = y + sigGeo.roleCenterMm
          centerText('PANGULONG MANG-AAWIT', x0 + sigGeo.leftCenterMm, roleY)
          centerText('DESTINADO', x0 + sigGeo.rightCenterMm, roleY)
          y += sigGeo.roleRowMm
          return
        }
        default: {
          // Exhaustiveness guard: a new block kind must not be silently dropped.
          const unreachable: never = block
          throw new Error(`Unhandled sheet block: ${JSON.stringify(unreachable)}`)
        }
      }
    }

    for (const block of blocks) renderBlock(block)
  })

  if (output === 'preview') return doc.output('blob')
  downloadBlob(doc.output('blob'), filename ?? suguanFileName(suguan, 'pdf'))
}