import type { ReactNode } from 'react'
import { ExportMenu } from '@/components/ExportMenu'
import type { ExtraOccasionExportKind } from './extraOccasionExportActions'

interface ExtraOccasionActionsProps {
  canExport: boolean
  exporting: ExtraOccasionExportKind | 'preview' | null
  onPreview: () => void
  onExport: (kind: ExtraOccasionExportKind, label: string) => void
  children?: ReactNode
}

/**
 * The Extra Occasion action bar. Export is a single split button (body =
 * last-used format, caret = every format, Preview first in the menu). On a
 * phone it sits above a sticky footer that carries the save action; from lg
 * up it shares one bottom bar, export on the left and save on the right.
 */
export function ExtraOccasionActions({
  canExport,
  exporting,
  onPreview,
  onExport,
  children,
}: ExtraOccasionActionsProps) {
  const exports = (
    <ExportMenu
      tone="outline"
      rememberKey="extra-occasion"
      busyId={exporting}
      options={[
        { id: 'preview', label: 'Preview PDF', format: 'pdf', preview: true },
        { id: 'pdf', label: 'PDF', format: 'pdf' },
        { id: 'xlsx', label: 'Excel', format: 'excel' },
        { id: 'docx', label: 'Word', format: 'word' },
      ]}
      onExport={(option) => {
        if (option.id === 'preview') onPreview()
        else onExport(option.id as ExtraOccasionExportKind, option.label)
      }}
    />
  )

  return (
    <>
      {canExport && <div className="lg:hidden">{exports}</div>}
      {(canExport || children) && (
        <footer className="occasion-actions">
          {canExport && <div className="hidden lg:block">{exports}</div>}
          {children && <div className="occasion-save-actions">{children}</div>}
        </footer>
      )}
    </>
  )
}
