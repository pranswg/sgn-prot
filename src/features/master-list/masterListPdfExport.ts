import bookAntiquaRegularUrl from '@/assets/fonts/BookAntiqua-Regular.ttf?url'
import bookAntiquaBoldUrl from '@/assets/fonts/BookAntiqua-Bold.ttf?url'
import segoeScriptUrl from '@/assets/fonts/SegoeScript.ttf?url'
import {
  getVoiceName,
  UNASSIGNED_VOICE_ID,
} from '@/core/constants/voicePositions'
import type { Choir, Member, Trainee } from '@/core/types/member'
import type { VoicePosition } from '@/core/types/suguan'
import {
  groupMasterListPdfSections,
  inactiveMasterListPdfSections,
  masterListPdfChoirName,
  masterListPdfName,
  masterListPdfPosition,
  masterListPdfTocLabel,
  masterListPdfVoice,
  sortMasterListPdfMembers,
  splitMasterListPdfSections,
  summarizeMasterList,
} from '@/lib/masterListPdfData'
import type { DutyRole } from '@/core/types/suguan'
import {
  exportFileName,
  masterListExportDocumentName,
} from '@/lib/exportNaming'
import {
  MASTER_LIST_PAPER_SIZES,
  type MasterListPaperSize,
} from './masterListPaperSizes'
import {
  formatMasterListPdfTimestamp,
  paperSizePoints,
} from './masterListPdfUtils'

const PAGE_MARGIN = 38
const FOOTER_MARGIN = 28
const TABLE_HEADERS = ['Blg.', 'Pangalan', 'Voice', 'Status', 'Position']
const TABLE_COLUMN_SHARES = [60, 220, 96, 78, 120]
const TABLE_COLUMN_SHARE_TOTAL = TABLE_COLUMN_SHARES.reduce(
  (total, value) => total + value,
  0,
)

async function fontAsBase64(url: string): Promise<string> {
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`Could not load a PDF font asset (${response.status}).`)
  }
  const bytes = new Uint8Array(await response.arrayBuffer())
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
  }
  return btoa(binary)
}

function traineeVoiceName(
  trainee: Trainee,
  voices: VoicePosition[],
): string {
  return trainee.voicePosition === UNASSIGNED_VOICE_ID
    ? 'Unassigned'
    : getVoiceName(trainee.voicePosition, voices)
}

export async function exportMasterListPdf(
  members: Member[],
  trainees: Trainee[],
  voices: VoicePosition[],
  dutyRoles: DutyRole[],
  localeName: string,
  paperSize: MasterListPaperSize,
  filename?: string,
  choir: Choir = 'aws',
): Promise<void> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ])
  const [bookRegular, bookBold, segoeScript] = await Promise.all([
    fontAsBase64(bookAntiquaRegularUrl),
    fontAsBase64(bookAntiquaBoldUrl),
    fontAsBase64(segoeScriptUrl),
  ])
  const paper = MASTER_LIST_PAPER_SIZES.find((item) => item.id === paperSize)
  if (!paper) throw new Error('The selected paper size is not supported.')
  const { width: widthPt, height: heightPt } = paperSizePoints(
    paper.width,
    paper.height,
  )
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: [widthPt, heightPt],
  })
  doc.addFileToVFS('BookAntiqua-Regular.ttf', bookRegular)
  doc.addFont('BookAntiqua-Regular.ttf', 'BookAntiqua', 'normal')
  doc.addFileToVFS('BookAntiqua-Bold.ttf', bookBold)
  doc.addFont('BookAntiqua-Bold.ttf', 'BookAntiqua', 'bold')
  doc.addFileToVFS('SegoeScript.ttf', segoeScript)
  doc.addFont('SegoeScript.ttf', 'SegoeScript', 'normal')

  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()
  const timestamp = formatMasterListPdfTimestamp(new Date())
  const choirName = masterListPdfChoirName(localeName, choir)

  // Title page. The table of contents gets its own page right after it, and its
  // page numbers are only known once every table has been drawn, so it is
  // reserved here and filled in before the footer pass at the end.
  doc.setFont('SegoeScript', 'normal')
  doc.setFontSize(30)
  doc.text('MASTER LIST', pageWidth / 2, pageHeight * 0.36, {
    align: 'center',
  })
  doc.setFont('BookAntiqua', 'bold')
  doc.setFontSize(16)
  doc.text(choirName, pageWidth / 2, pageHeight * 0.36 + 40, {
    align: 'center',
  })
  doc.setFont('BookAntiqua', 'normal')
  doc.setFontSize(12)
  doc.text(timestamp, pageWidth / 2, pageHeight * 0.36 + 66, {
    align: 'center',
  })
  doc.addPage()
  doc.addPage()

  const tocEntries: { title: string; page: number }[] = []
  let nextY = PAGE_MARGIN
  const sections = groupMasterListPdfSections(
    members,
    trainees,
    localeName,
    dutyRoles,
    choir,
  )
  const inactiveSections = inactiveMasterListPdfSections(
    members,
    trainees,
    localeName,
    choir,
  )
  const { contentSections, hierarchySections } =
    splitMasterListPdfSections(sections)
  const tableWidth = pageWidth - PAGE_MARGIN * 2

  // The summary opens the document proper: title page (1), contents (2), then
  // the summary on page 3. The rosters start on the next page so the summary
  // never shares its page with a table.
  const summaryDetails = summarizeMasterList(
    members,
    trainees,
    voices,
    choir,
    dutyRoles,
  )
  const summaryRows = summaryDetails.map(
    (row) => [row.category, row.kind === 'item' ? String(row.count) : ''],
  )
  tocEntries.push({
    title: 'MASTER LIST SUMMARY',
    page: doc.getCurrentPageInfo().pageNumber,
  })
  autoTable(doc, {
    startY: PAGE_MARGIN,
    margin: {
      left: PAGE_MARGIN,
      right: PAGE_MARGIN,
      bottom: FOOTER_MARGIN,
    },
    head: [['MASTER LIST SUMMARY', 'COUNT']],
    body: summaryRows,
    showHead: 'everyPage',
    pageBreak: 'auto',
    rowPageBreak: 'avoid',
    theme: 'grid',
    columnStyles: {
      0: { cellWidth: tableWidth - 76, halign: 'left' },
      1: { cellWidth: 76, halign: 'center' },
    },
    styles: {
      font: 'BookAntiqua',
      fontStyle: 'normal',
      fontSize: 12,
      textColor: 0,
      lineColor: 0,
      lineWidth: 0.45,
      cellPadding: { top: 6, right: 8, bottom: 6, left: 8 },
    },
    headStyles: {
      font: 'BookAntiqua',
      fontStyle: 'bold',
      fontSize: 12,
      fillColor: [255, 255, 255],
      textColor: 0,
      halign: 'center',
      minCellHeight: 28,
    },
    didParseCell: (data) => {
      if (data.section === 'body') {
        const summaryRow = summaryDetails[data.row.index]
        if (summaryRow?.kind === 'section') {
          data.cell.styles.fontStyle = 'bold'
          data.cell.styles.fillColor = [242, 242, 242]
        }
      }
    },
  })
  doc.addPage()
  nextY = PAGE_MARGIN

  const renderSections = (renderedSections: typeof sections) => {
    for (const section of renderedSections) {
      const rows =
        section.kind === 'members'
          ? sortMasterListPdfMembers(section.members, voices, section.order).map(
              (member, index) => [
                `${index + 1}.`,
                masterListPdfName(member),
                masterListPdfVoice(member, voices, choir),
                member.isActive ? 'Active' : 'Inactive',
                masterListPdfPosition(member, dutyRoles),
              ],
            )
          : section.trainees.map((trainee, index) => [
              `${index + 1}.`,
              masterListPdfName(trainee),
              traineeVoiceName(trainee, voices),
              trainee.status === 'active' ? 'Active' : 'Inactive',
              'Nagsasanay',
            ])

      if (nextY > pageHeight - PAGE_MARGIN - FOOTER_MARGIN - 90) {
        doc.addPage()
        nextY = PAGE_MARGIN
      }
      let tableFinalY = nextY
      let tableStartPage = 0
      autoTable(doc, {
        startY: nextY,
        margin: {
          left: PAGE_MARGIN,
          right: PAGE_MARGIN,
          bottom: FOOTER_MARGIN,
        },
        head: [
          [{ content: section.title, colSpan: TABLE_HEADERS.length }],
          TABLE_HEADERS,
        ],
        body: rows,
        showHead: 'everyPage',
        pageBreak: 'auto',
        rowPageBreak: 'avoid',
        theme: 'grid',
        styles: {
          font: 'BookAntiqua',
          fontStyle: 'normal',
          fontSize: 10,
          textColor: 0,
          lineColor: 0,
          lineWidth: 0.45,
          cellPadding: { top: 4, right: 5, bottom: 4, left: 5 },
          overflow: 'linebreak',
        },
        headStyles: {
          font: 'BookAntiqua',
          fontStyle: 'bold',
          fillColor: [255, 255, 255],
          textColor: 0,
          halign: 'center',
          valign: 'middle',
        },
        columnStyles: {
          0: {
            cellWidth:
              (tableWidth * TABLE_COLUMN_SHARES[0]) / TABLE_COLUMN_SHARE_TOTAL,
            halign: 'center',
          },
          1: {
            cellWidth:
              (tableWidth * TABLE_COLUMN_SHARES[1]) / TABLE_COLUMN_SHARE_TOTAL,
            halign: 'left',
          },
          2: {
            cellWidth:
              (tableWidth * TABLE_COLUMN_SHARES[2]) / TABLE_COLUMN_SHARE_TOTAL,
            halign: 'center',
          },
          3: {
            cellWidth:
              (tableWidth * TABLE_COLUMN_SHARES[3]) / TABLE_COLUMN_SHARE_TOTAL,
            halign: 'center',
          },
          4: {
            cellWidth:
              (tableWidth * TABLE_COLUMN_SHARES[4]) / TABLE_COLUMN_SHARE_TOTAL,
            halign: 'center',
          },
        },
        didParseCell: (data) => {
          if (data.section === 'head' && data.row.index === 0) {
            data.cell.styles.fontSize = 11
            data.cell.styles.fillColor = [242, 242, 242]
          }
          if (data.section === 'body' && data.column.index === 3) {
            data.cell.styles.textColor =
              data.cell.text[0] === 'Active'
                ? [22, 101, 52]
                : [185, 28, 28]
          }
          if (data.section === 'body' && data.column.index === 1) {
            data.cell.styles.fontSize = 12
          }
        },
        didDrawPage: (data) => {
          // `HookData.pageNumber` counts pages within this one table, not the
          // document, so read the real page from jsPDF for the contents page.
          if (!tableStartPage) {
            tableStartPage = doc.getCurrentPageInfo().pageNumber
          }
          if (data.cursor) tableFinalY = data.cursor.y
        },
      })
      if (tableStartPage > 0) {
        tocEntries.push({
          title: masterListPdfTocLabel(section.title, choirName),
          page: tableStartPage,
        })
      }
      nextY = tableFinalY + 18
    }
  }

  renderSections(contentSections)
  if (inactiveSections.length > 0) {
    // The quick-reference inactive tables share one page, so the block always
    // starts on a fresh page instead of trailing the last roster table.
    doc.addPage()
    nextY = PAGE_MARGIN
    renderSections(inactiveSections)
  }
  if (choir === 'aws') {
    doc.addPage()
    tocEntries.push({
      title: 'PANGULUHAN',
      page: doc.getNumberOfPages(),
    })
    doc.setFont('SegoeScript', 'normal')
    doc.setFontSize(20)
    doc.text('PANGULUHAN', pageWidth / 2, 49, { align: 'center' })
    nextY = 70
    if (hierarchySections.length > 0) {
      renderSections(hierarchySections)
    } else {
      doc.setFont('BookAntiqua', 'normal')
      doc.setFontSize(11)
      doc.text('No assigned rankings', PAGE_MARGIN, nextY)
    }
  }

  doc.setPage(2)
  doc.setFont('SegoeScript', 'normal')
  doc.setFontSize(22)
  doc.text('TABLE OF CONTENTS', pageWidth / 2, 62, { align: 'center' })
  doc.setFont('BookAntiqua', 'normal')
  let tocY = 100
  for (const entry of tocEntries) {
    doc.setFontSize(11)
    doc.text(entry.title, PAGE_MARGIN + 6, tocY)
    const number = String(entry.page)
    const lineStart = PAGE_MARGIN + 6 + doc.getTextWidth(entry.title) + 8
    const lineEnd = pageWidth - PAGE_MARGIN - doc.getTextWidth(number) - 14
    if (lineEnd > lineStart) {
      doc.setDrawColor(120)
      doc.setLineWidth(0.5)
      doc.setLineDashPattern([0.6, 2.4], 0)
      doc.line(lineStart, tocY - 2.5, lineEnd, tocY - 2.5)
      doc.setLineDashPattern([], 0)
      doc.setDrawColor(0)
    }
    doc.text(number, pageWidth - PAGE_MARGIN, tocY, { align: 'right' })
    tocY += 19
  }

  // The title page carries its own date, so it gets no footer.
  for (let page = 2; page <= doc.getNumberOfPages(); page += 1) {
    doc.setPage(page)
    doc.setFont('BookAntiqua', 'normal')
    doc.setFontSize(8)
    const footerY = doc.internal.pageSize.getHeight() - 16
    doc.text(timestamp, PAGE_MARGIN, footerY, {
      align: 'left',
    })
    doc.text(
      `Page ${page} of ${doc.getNumberOfPages()}`,
      pageWidth - PAGE_MARGIN,
      footerY,
      { align: 'right' },
    )
  }

  doc.save(
    filename ?? exportFileName(masterListExportDocumentName('all', choir), 'pdf'),
  )
}
