import { useState } from 'react'
import {
  ChevronDown,
  Download,
  Eye,
  FileDown,
  FileSpreadsheet,
  FileText,
  Loader2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'

export type ExportFormat = 'pdf' | 'word' | 'excel' | 'csv'

export interface ExportOption {
  /** Stable id within the menu, e.g. `'pdf'`, `'table-word'`, `'preview-table'`. */
  id: string
  /** Visible label: `'PDF'`, `'Word'`, `'Export PDF'` (items variant), … */
  label: string
  format: ExportFormat
  /**
   * Group heading. Consecutive options sharing a section render under one
   * label; use sections when formats export different documents (e.g.
   * “Seating table” vs “As Suguan”), omit for a flat format list.
   */
  section?: string
  /**
   * Preview entries (eye icon, no download). Previews live in their own
   * button beside Export (see `label="Preview"`), not inside the Export
   * menu; this flag keeps them out of the remembered download default.
   */
  preview?: boolean
}

const FORMAT_EXT: Record<ExportFormat, string> = {
  pdf: '.pdf',
  word: '.docx',
  excel: '.xlsx',
  csv: '.csv',
}

const FORMAT_ICON: Record<ExportFormat, typeof FileDown> = {
  pdf: FileDown,
  word: FileText,
  excel: FileSpreadsheet,
  csv: FileSpreadsheet,
}

function memoryKey(rememberKey: string): string {
  return `export-menu:last:${rememberKey}`
}

function readRemembered(rememberKey: string | undefined): string | null {
  if (!rememberKey) return null
  try {
    return window.localStorage.getItem(memoryKey(rememberKey))
  } catch {
    return null
  }
}

function rememberChoice(rememberKey: string | undefined, id: string): void {
  if (!rememberKey) return
  try {
    window.localStorage.setItem(memoryKey(rememberKey), id)
  } catch {
    // Storage unavailable (private mode, quota) — the button just falls back
    // to its default option next time.
  }
}

/**
 * The one export control used across the app.
 *
 * - `split` (default): one button. The body exports the default option
 *   (PDF, or the remembered last-used option when `rememberKey` is set);
 *   the caret opens the menu with every option, so a screen never needs
 *   a separate button per format.
 * - `icon`: a single icon button that opens the menu (mobile headers and
 *   bottom bars).
 * - `items`: just the menu entries, for embedding in an existing menu
 *   such as a row's "···" actions.
 *
 * Callers define which formats exist; the component only renders them.
 * Confirmation stays with the caller (see `useExportPreview`).
 */
export function ExportMenu({
  options,
  onExport,
  variant = 'split',
  tone = 'primary',
  defaultOptionId,
  rememberKey,
  busyId = null,
  disabled = false,
  className,
  align = 'end',
  label = 'Export',
  ariaLabel,
}: {
  options: ExportOption[]
  onExport: (option: ExportOption) => void
  variant?: 'split' | 'icon' | 'items'
  tone?: 'primary' | 'outline'
  /** Button text. Pass `Preview` for a preview-only button beside Export. */
  label?: string
  defaultOptionId?: string
  rememberKey?: string
  /** Id of the option currently exporting — shows a spinner and locks the button. */
  busyId?: string | null
  disabled?: boolean
  className?: string
  align?: 'start' | 'center' | 'end'
  ariaLabel?: string
}) {
  const resolvedAriaLabel = ariaLabel ?? label
  const [rememberedId] = useState(() => readRemembered(rememberKey))
  const downloadOptions = options.filter((option) => !option.preview)
  const chosen =
    downloadOptions.find((option) => option.id === rememberedId) ??
    downloadOptions.find((option) => option.id === defaultOptionId) ??
    downloadOptions[0] ??
    options[0]

  const handleSelect = (option: ExportOption) => {
    if (!option.preview) rememberChoice(rememberKey, option.id)
    onExport(option)
  }

  const renderItems = () => {
    const nodes: React.ReactNode[] = []
    let lastSection: string | undefined
    options.forEach((option, index) => {
      if (option.section && option.section !== lastSection) {
        if (index > 0) nodes.push(<DropdownMenuSeparator key={`sep-${index}`} />)
        nodes.push(
          <DropdownMenuLabel key={`lab-${index}`}>
            {option.section}
          </DropdownMenuLabel>,
        )
      } else if (index > 0 && !option.section && lastSection) {
        nodes.push(<DropdownMenuSeparator key={`sep-${index}`} />)
      }
      lastSection = option.section
      const Icon = option.preview ? Eye : FORMAT_ICON[option.format]
      nodes.push(
        <DropdownMenuItem
          key={option.id}
          disabled={disabled || busyId !== null}
          onSelect={() => handleSelect(option)}
        >
          <Icon className="mr-2 size-4" />
          {option.label}
          <span className="ml-auto pl-4 text-[11px] font-medium text-muted-foreground">
            {option.preview ? 'no download' : FORMAT_EXT[option.format]}
          </span>
        </DropdownMenuItem>,
      )
    })
    return nodes
  }

  if (variant === 'items') {
    return <>{renderItems()}</>
  }

  if (variant === 'icon') {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            size="icon"
            className={className}
            aria-label={resolvedAriaLabel}
            title={resolvedAriaLabel}
            disabled={disabled}
          >
            {busyId !== null ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Download className="size-4" />
            )}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align={align} className="w-52">
          {renderItems()}
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }

  const busy = busyId !== null
  return (
    <div className={cn('inline-flex', className)}>
      <Button
        type="button"
        variant={tone === 'primary' ? 'default' : 'outline'}
        className={cn(
          'flex-1 whitespace-nowrap rounded-r-none',
          tone === 'outline' && 'border-r-0',
        )}
        disabled={disabled || busy}
        onClick={() => chosen && handleSelect(chosen)}
      >
        {busy ? (
          <Loader2 className="mr-2 size-4 animate-spin" />
        ) : chosen?.preview ? (
          <Eye className="mr-2 size-4" />
        ) : (
          <Download className="mr-2 size-4" />
        )}
        {label}
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant={tone === 'primary' ? 'default' : 'outline'}
            className={cn(
              '-ml-px whitespace-nowrap rounded-l-none px-2',
              tone === 'outline' && 'border-l-0',
            )}
            aria-label={`More ${label.toLowerCase()} options`}
            disabled={disabled || busy}
          >
            <ChevronDown
              className={cn(
                'size-3.5',
                tone === 'primary'
                  ? 'text-primary-foreground/80'
                  : 'text-muted-foreground',
              )}
            />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align={align} className="w-52">
          {renderItems()}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
