import { useMemo } from 'react'
import type { Suguan, SuguanDocFormat } from '@/core/types/suguan'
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
  type PnkSheetLayout,
  type PnkSheetMember,
} from '@/lib/pnkSuguanExport'
import { cn } from '@/lib/utils'

const BORDER = '#000000'
const BAND_BG = '#F2F2F2'
const PT_TO_PX = 96 / 72
const PNK_FONT_STACK =
  '"SuguanSheet", "Inter", "Segoe UI Variable Text", "Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, "Noto Sans", sans-serif'

function headerLines(text: string): string[] {
  if (text === 'Lagda ng Pagtanggap') return ['Lagda ng', 'Pagtanggap']
  return [text]
}

interface PnkSuguanPageProps {
  layout: PnkSheetLayout
  blocks: PnkPageBlock[]
  firstPage: boolean
  mmToPx: number
}

export function PnkSuguanPage({
  layout,
  blocks,
  firstPage,
  mmToPx,
}: PnkSuguanPageProps) {
  const px = (mm: number) => mm * mmToPx
  const cellBorder = `0.5px solid ${BORDER}`
  const namePx = layout.nameFontSizePt * PT_TO_PX
  const hasSignature = blocks.some((block) => block.kind === 'sig-grid')
  const entries = pnkSignatureEntries(layout.signatures)

  const renderBlock = (block: PnkPageBlock) => {
    switch (block.kind) {
      case 'section-label':
        return (
          <tr key={`label-${block.sectionIndex}`}>
            <td
              colSpan={6}
              className="text-center font-bold text-black"
              style={{
                height: px(layout.sectionLabelRowH),
                fontSize: PNK_SECTION_FONT_SIZE_PT * PT_TO_PX,
                background: BAND_BG,
                border: cellBorder,
                lineHeight: 1,
              }}
            >
              {layout.sections[block.sectionIndex].label}
            </td>
          </tr>
        )
      case 'roster-row': {
        const row = layout.sections[block.sectionIndex].rows[block.rowIndex]
        return (
          <tr key={`row-${block.sectionIndex}-${block.rowIndex}`}>
            <td
              className="text-center font-bold text-black"
              style={{
                height: px(layout.bodyRowH),
                fontSize: 10 * PT_TO_PX,
                border: cellBorder,
              }}
            >
              {row.girlsNo ?? ''}
            </td>
            <td
              className="overflow-hidden whitespace-nowrap text-black"
              style={{
                height: px(layout.bodyRowH),
                fontSize: namePx,
                border: cellBorder,
                paddingLeft: 3,
              }}
            >
              {row.girlsName}
            </td>
            <td style={{ height: px(layout.bodyRowH), border: cellBorder }} />
            <td
              className="text-center font-bold text-black"
              style={{
                height: px(layout.bodyRowH),
                fontSize: 10 * PT_TO_PX,
                border: cellBorder,
              }}
            >
              {row.boysNo ?? ''}
            </td>
            <td
              className="overflow-hidden whitespace-nowrap text-black"
              style={{
                height: px(layout.bodyRowH),
                fontSize: namePx,
                border: cellBorder,
                paddingLeft: 3,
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
            <td
              colSpan={6}
              className="text-center font-bold text-black"
              style={{
                height: px(layout.sectionLabelRowH),
                fontSize: PNK_SECTION_FONT_SIZE_PT * PT_TO_PX,
                background: BAND_BG,
                border: cellBorder,
                lineHeight: 1,
              }}
            >
              {PNK_ORGANIST_LABEL}
            </td>
          </tr>
        )
      case 'organist-row': {
        const row = layout.organistRows[block.rowIndex]
        return (
          <tr key={`organist-${block.rowIndex}`}>
            <td
              className="text-center font-bold text-black"
              style={{
                height: px(layout.bodyRowH),
                fontSize: 10 * PT_TO_PX,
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
                paddingLeft: 3,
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
        {firstPage && (
          <>
            <div
              className="flex shrink-0 items-center justify-center text-center font-bold"
              style={{
                height: px(layout.titleRowH),
                fontSize: PNK_TITLE_FONT_SIZE_PT * PT_TO_PX,
                lineHeight: 1.2,
              }}
            >
              {layout.title}
            </div>
            <div
              className="flex shrink-0 items-center justify-center whitespace-nowrap text-center"
              style={{
                height: px(layout.metaRowH),
                fontSize: PNK_META_FONT_SIZE_PT * PT_TO_PX,
                lineHeight: 1.2,
              }}
            >
              {layout.metaLine}
            </div>
          </>
        )}
        <table
          className="w-full border-collapse"
          style={{ tableLayout: 'fixed', borderCollapse: 'collapse' }}
        >
          <colgroup>
            {layout.colWidthsMm.map((width, i) => (
              <col key={i} style={{ width: px(width) }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              {PNK_COLUMN_HEADERS.map((header, i) => (
                <th
                  key={i}
                  className="text-center font-bold text-black"
                  style={{
                    height: px(layout.headerRowH),
                    fontSize: 10 * PT_TO_PX,
                    background: BAND_BG,
                    border: cellBorder,
                    lineHeight: 1.15,
                  }}
                >
                  {headerLines(header).map((line, lineIndex) => (
                    <span key={lineIndex}>
                      {lineIndex > 0 && <br />}
                      {line}
                    </span>
                  ))}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>{blocks.map(renderBlock)}</tbody>
        </table>
        {hasSignature && (
          <>
            <div style={{ height: px(layout.sig.gapMm), flexShrink: 0 }} />
            {[0, 2].map((left) => (
              <div key={left} className="shrink-0">
                <div className="flex w-full" style={{ height: px(layout.sig.nameRowMm) }}>
                  {[entries[left], entries[left + 1]].map((name, c) => (
                    <div
                      key={c}
                      className="flex flex-1 items-center justify-center overflow-hidden whitespace-nowrap font-bold"
                      style={{
                        fontSize: PNK_SIG_NAME_FONT_SIZE_PT * PT_TO_PX,
                        lineHeight: 1.2,
                      }}
                    >
                      {name}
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
                        className="flex flex-1 justify-center"
                        style={{
                          fontSize: PNK_SIG_ROLE_FONT_SIZE_PT * PT_TO_PX,
                          lineHeight: 1.2,
                        }}
                      >
                        {role}
                      </div>
                    ),
                  )}
                </div>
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
                blocks={blocks}
                firstPage={pageIdx === 0}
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
