import type { ReactNode } from 'react'
import { Eye } from 'lucide-react'
import { ExportMenu } from '@/components/ExportMenu'
import { Button } from '@/components/ui/button'
import type { ExtraOccasionExportKind } from './extraOccasionExportActions'

interface ExtraOccasionActionsProps {
  canExport: boolean
  exporting: ExtraOccasionExportKind | 'preview' | null
  onPreview: () => void
  onExport: (kind: ExtraOccasionExportKind, label: string) => void
  children?: ReactNode
}

/**
 * The Extra Occasion action bar. Preview is its own button; Export is a
 * single split button (body = last-used format, caret = every format). On a
 * phone they sit above a sticky footer that carries the save action; from lg
 * up they share one bottom bar, actions on the left and save on the right.
 */
export function ExtraOccasionActions({
  canExport,
  exporting,
  onPreview,
  onExport,
  children,
}: ExtraOccasionActionsProps) {
  const exports = (
    <div className="occasion-export-buttons">
      <Button
        variant="outline"
        onClick={onPreview}
        loading={exporting === 'preview'}
        disabled={exporting !== null}
      >
        <Eye className="size-4" />
        Preview PDF
      </Button>
      <ExportMenu
        tone="outline"
        rememberKey="extra-occasion"
        disabled={exporting !== null}
        busyId={exporting === 'preview' ? null : exporting}
        options={[
          { id: 'pdf', label: 'PDF', format: 'pdf' },
          { id: 'xlsx', label: 'Excel', format: 'excel' },
          { id: 'docx', label: 'Word', format: 'word' },
        ]}
        onExport={(option) =>
          onExport(option.id as ExtraOccasionExportKind, option.label)
        }
      />
    </div>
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
