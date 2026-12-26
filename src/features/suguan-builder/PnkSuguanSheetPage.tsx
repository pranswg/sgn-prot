import { useMemo } from 'react'
import type { Suguan, SuguanDocFormat } from '@/core/types/suguan'
import {
  computePnkSuguanLayout,
  PNK_COLUMN_HEADERS,
  PNK_ORGANIST_LABEL,
  PNK_SIGNATURE_ROLES,
  pnkSignatureEntries,
  type PnkPageBlock,
  type PnkScheduleSection,
  type PnkSheetLayout,
  type PnkSheetMember,
} from '@/lib/pnkSuguanExport'
import { cn } from '@/lib/utils'

const BORDER = '#000000'
const PT_TO_PX = 96 / 72
const PNK_FONT_STACK =
  '"Times New Roman", Times, "Liberation Serif", Georgia, serif'

function headerLines(text: string): string[] {
  if (text === 'Lagda ng Pagtanggap') return ['Lagda ng', 'Pagtanggap']
  return [text]
}

interface PnkSuguanPageProps {
  layout: PnkSheetLayout
  section: PnkScheduleSection
  blocks: PnkPageBlock[]
  mmToPx: number
}

export function PnkSuguanPage({
  layout,
  section,
  blocks,
  mmToPx,
}: PnkSuguanPageProps) {
  const px = (mm: number) => mm * mmToPx
  const cellBorder = `0.8px solid ${BORDER}`
  const namePx = layout.nameFontSizePt * PT_TO_PX
  const numberPx = layout.numberFontSizePt * PT_TO_PX
  const titlePx = layout.titleFontSizePt * PT_TO_PX
  const subtitlePx = layout.subtitleFontSizePt * PT_TO_PX
  const metaPx = layout.metaFontSizePt * PT_TO_PX
  const headerPx = layout.headerFontSizePt * PT_TO_PX
  const groupHeaderPx = layout.headerGroupFontSizePt * PT_TO_PX
  const hasSignature = blocks.some((block) => block.kind === 'sig-grid')
  const entries = pnkSignatureEntries(section.signatures)

  const renderBlock = (block: PnkPageBlock) => {
    switch (block.kind) {
      case 'section-label':
        return null
      case 'roster-row': {
        const row = section.rows[block.rowIndex]
        return (
          <tr key={`row-${block.rowIndex}`}>
            <td
              className="text-center font-bold text-black"
              style={{
                height: px(layout.bodyRowH),
                fontSize: numberPx,
                lineHeight: 1,
                border: cellBorder,
                padding: '0 2px',
              }}
            >
              {row.girlsNo ?? ''}
            </td>
            <td
              className="overflow-hidden whitespace-nowrap text-black"
              style={{
                height: px(layout.bodyRowH),
                fontSize: namePx,
                lineHeight: 1,
                border: cellBorder,
                paddingLeft: px(2),
                paddingRight: px(1),
              }}
            >
              {row.girlsName}
            </td>
            <td style={{ height: px(layout.bodyRowH), border: cellBorder }} />
            <td
              className="text-center font-bold text-black"
              style={{
                height: px(layout.bodyRowH),
                fontSize: numberPx,
                lineHeight: 1,
                border: cellBorder,
                padding: '0 2px',
              }}
            >
              {row.boysNo ?? ''}
            </td>
            <td
              className="overflow-hidden whitespace-nowrap text-black"
              style={{
                height: px(layout.bodyRowH),
                fontSize: namePx,
                lineHeight: 1,
                border: cellBorder,
                paddingLeft: px(2),
                paddingRight: px(1),
              }}
            >
              {row.boysName}
            </td>
            <td style={{ height: px(layout.bodyRowH), border: cellBorder }} />
          </tr>
        )
      }
      case 'organist-label':
        return (
          <tr key="organist-label">
            <td style={{ height: px(layout.sectionLabelRowH), border: cellBorder }} />
            <td
              className="text-left font-bold text-black"
              style={{
                height: px(layout.sectionLabelRowH),
                fontSize: headerPx,
                border: cellBorder,
                paddingLeft: px(2),
                lineHeight: 1,
              }}
            >
              {PNK_ORGANIST_LABEL}
            </td>
            <td style={{ height: px(layout.sectionLabelRowH), border: cellBorder }} />
            <td style={{ height: px(layout.sectionLabelRowH), border: cellBorder }} />
            <td style={{ height: px(layout.sectionLabelRowH), border: cellBorder }} />
            <td style={{ height: px(layout.sectionLabelRowH), border: cellBorder }} />
          </tr>
        )
      case 'organist-row': {
        const row = section.organistRows[block.rowIndex]
        return (
          <tr key={`organist-${block.rowIndex}`}>
            <td
              className="text-center font-bold text-black"
              style={{
                height: px(layout.bodyRowH),
                fontSize: numberPx,
                border: cellBorder,
              }}
            >
              {row.no}
            </td>
            <td
              className="overflow-hidden whitespace-nowrap text-black"
              style={{
                height: px(layout.bodyRowH),
                fontSize: namePx,
                border: cellBorder,
                paddingLeft: px(2),
              }}
            >
              {row.name}
            </td>
            <td style={{ height: px(layout.bodyRowH), border: cellBorder }} />
            <td style={{ height: px(layout.bodyRowH), border: cellBorder }} />
            <td style={{ height: px(layout.bodyRowH), border: cellBorder }} />
            <td style={{ height: px(layout.bodyRowH), border: cellBorder }} />
          </tr>
        )
      }
      case 'sig-gap':
      case 'sig-grid':
        return null
      default: {
        const unreachable: never = block
        throw new Error(`Unhandled PNK sheet block: ${JSON.stringify(unreachable)}`)
      }
    }
  }

  return (
    <div
      className="relative overflow-hidden bg-white text-black"
      style={{
        width: px(layout.paperWidthMm),
        height: px(layout.paperHeightMm),
        fontFamily: PNK_FONT_STACK,
      }}
    >
      <div
        className="flex h-full flex-col"
        style={{
          paddingTop: px(layout.margins.top),
          paddingBottom: px(layout.margins.bottom),
          paddingLeft: px(layout.margins.left),
          paddingRight: px(layout.margins.right),
        }}
      >
        <div
          className="flex shrink-0 flex-col items-center justify-center text-center"
          style={{
            height: px(layout.titleRowH),
            lineHeight: 1.15,
          }}
        >
          <div style={{ fontSize: titlePx, fontWeight: 700 }}>{layout.brand}</div>
          <div style={{ fontSize: subtitlePx, fontStyle: 'italic' }}>
            {layout.subtitle}
          </div>
        </div>
        <div
          className="flex shrink-0 items-center justify-center whitespace-pre text-center"
          style={{
            height: px(layout.metaRowH),
            marginTop: px(layout.metaBeforeGap),
            marginBottom: px(layout.metaAfterGap),
            fontSize: metaPx,
            lineHeight: 1,
          }}
        >
          <span>PETSA : </span>
          <span style={{ color: layout.dateRed, fontWeight: 700 }}>
            {section.dateLabel || '—'}
          </span>
          <span> - </span>
          <span style={{ fontWeight: 700 }}>{section.dayLabel}</span>
          {section.timeLabel ? <span>{` ${section.timeLabel}`}</span> : null}
        </div>

        <table
          className="w-full shrink-0 border-collapse"
          style={{ tableLayout: 'fixed', borderCollapse: 'collapse' }}
        >
          <colgroup>
            {layout.colWidthsMm.map((width, i) => (
              <col key={i} style={{ width: px(width) }} />
            ))}
          </colgroup>
          <tbody>
            <tr>
              {PNK_COLUMN_HEADERS.map((header, i) => {
                const isGroup = header === 'Girls' || header === 'Boys'
                return (
                  <th
                    key={i}
                    className="text-center font-bold text-black"
                    style={{
                      height: px(layout.headerRowH),
                      fontSize: isGroup ? groupHeaderPx : headerPx,
                      background: layout.headerFill,
                      border: cellBorder,
                      lineHeight: 1.1,
                      padding: 0,
                    }}
                  >
                    {headerLines(header).map((line, lineIndex) => (
                      <span key={lineIndex}>
                        {lineIndex > 0 && <br />}
                        {line}
                      </span>
                    ))}
                  </th>
                )
              })}
            </tr>
            {blocks.map(renderBlock)}
          </tbody>
        </table>

        {hasSignature && (
          <>
            <div style={{ height: px(layout.sig.gapMm), flexShrink: 0 }} />
            {[0, 2].map((left, rowIndex) => (
              <div key={left} className="shrink-0">
                <div
                  className="flex w-full"
                  style={{ height: px(layout.sig.nameRowMm) }}
                >
                  {[entries[left], entries[left + 1]].map((name, c) => (
                    <div
                      key={c}
                      className="flex flex-1 items-end justify-center overflow-hidden whitespace-nowrap font-bold"
                      style={{
                        fontSize: layout.sigNameFontSizePt * PT_TO_PX,
                        lineHeight: 1,
                      }}
                    >
                      {name ? (
                        <span
                          style={{
                            display: 'inline-block',
                            borderBottom: `1.5px solid ${BORDER}`,
                            paddingBottom: 1,
                          }}
                        >
                          {name}
                        </span>
                      ) : null}
                    </div>
                  ))}
                </div>
                <div
                  className="flex w-full text-center"
                  style={{ height: px(layout.sig.roleRowMm) }}
                >
                  {[PNK_SIGNATURE_ROLES[left], PNK_SIGNATURE_ROLES[left + 1]].map(
                    (role, c) => (
                      <div
                        key={c}
                        className="flex flex-1 items-start justify-center"
                        style={{
                          fontSize: layout.sigRoleFontSizePt * PT_TO_PX,
                          lineHeight: 1,
                        }}
                      >
                        {role}
                      </div>
                    ),
                  )}
                </div>
                {rowIndex === 0 && (
                  <div style={{ height: px(layout.sig.rowGapMm), flexShrink: 0 }} />
                )}
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  )
}

const REFERENCE_PREVIEW_WIDTH_PX = 900
const REFERENCE_PAPER_WIDTH_MM = 215.9

interface PnkSuguanPreviewProps {
  suguan: Suguan
  members: PnkSheetMember[]
  docFormat?: SuguanDocFormat | null
  className?: string
}

export function PnkSuguanPreview({
  suguan,
  members,
  docFormat,
  className,
}: PnkSuguanPreviewProps) {
  const layout = useMemo(
    () => computePnkSuguanLayout(suguan, members, docFormat),
    [suguan, members, docFormat],
  )
  const previewWidth =
    (layout.paperWidthMm / REFERENCE_PAPER_WIDTH_MM) *
    REFERENCE_PREVIEW_WIDTH_PX
  const mmToPx = previewWidth / layout.paperWidthMm

  return (
    <div
      data-slot="sheet-preview"
      className={cn(
        'overflow-x-auto rounded-lg border border-border/60 bg-slate-200/60 p-3 dark:bg-slate-900/40',
        className,
      )}
    >
      <div className="mx-auto flex flex-col gap-4">
        {layout.pages.map((blocks, pageIdx) => (
          <div key={pageIdx} className="shrink-0">
            <div
              className="relative mx-auto overflow-hidden bg-white shadow-sm ring-1 ring-black/10"
              style={{ width: previewWidth, height: layout.paperHeightMm * mmToPx }}
            >
              <PnkSuguanPage
                layout={layout}
                section={layout.sections[layout.pageSections[pageIdx] ?? 0]}
                blocks={blocks}
                mmToPx={mmToPx}
              />
            </div>
            <p className="mt-1 text-center text-xs font-medium text-muted-foreground">
              Page {pageIdx + 1} of {layout.pageCount}
            </p>
          </div>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
        <span>
          Paper: {layout.paperWidthMm.toFixed(1)} × {layout.paperHeightMm.toFixed(1)}{' '}
          mm · {layout.fmt.paperSize === 'custom' ? 'Custom' : layout.fmt.paperSize} ·{' '}
          {layout.fmt.orientation}
        </span>
        <span>
          {layout.assignedCount} member{layout.assignedCount !== 1 ? 's' : ''} ·{' '}
          {layout.pageCount} page{layout.pageCount > 1 ? 's' : ''}
        </span>
        {layout.scale < 1 && (
          <span className="text-amber-600 dark:text-amber-400">
            Fit-to-page scale {Math.round(layout.scale * 100)}%
          </span>
        )}
      </div>
    </div>
  )
}
