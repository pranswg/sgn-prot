import { useState } from 'react'
import { toast } from 'sonner'
import {
  CalendarPlus,
  Eye,
  Layers,
  MoreHorizontal,
  Pencil,
  Trash2,
} from 'lucide-react'
import { ExportMenu } from '@/components/ExportMenu'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { useSuguanStore } from '@/store/suguanStore'
import { useOrganistaSuguanStore } from '@/store/organistaSuguanStore'
import { useExtraOccasionBatchStore } from '@/store/extraOccasionBatchStore'
import { useNavStore } from '@/store/navStore'
import { useSettingsStore } from '@/store/settingsStore'
import { useMemberStore } from '@/store/memberStore'
import { formatDate } from '@/lib/format'
import { exportSuguanExcel } from '@/lib/suguanExport'
import { awsCoverageTag, isPnkSuguan, suguanFileName } from '@/lib/suguanUtils'
import type { Choir } from '@/core/types/member'
import { exportSuguanDocx } from '@/features/suguan-builder/suguanDocxExport'
import { exportFileName } from '@/lib/exportNaming'
import { exportSuguanPdf } from '@/features/suguan-builder/suguanPdfExport'
import { buildOrganistaSuguanPdf } from '@/features/organista-suguan-maker/organistaSuguanPdf'
import { buildOrganistaSuguanDocx } from '@/features/organista-suguan-maker/organistaSuguanDocx'
import { organistaDateLabel } from '@/features/organista-suguan-maker/organistaDateLabel'
import {
  DEFAULT_MEMBER_PAGE_SIZE,
  MEMBER_PAGE_SIZES,
  paginate,
  type MemberPageSize,
} from '@/lib/memberDirectory'
import { PageSizeControl, Paginator } from '@/components/Paginator'
import type { Suguan } from '@/core/types/suguan'
import type { OrganistaSuguanRecord } from '@/core/types/organistaSuguan'
import { usePermissions } from '@/hooks/usePermissions'
import { useExportPreview } from '@/hooks/useExportPreview'
import { cn } from '@/lib/utils'
import {
  exportExtraOccasionDocx,
  exportExtraOccasionExcel,
  exportExtraOccasionPdf,
} from '@/features/extra-occasion-suguan/extraOccasionSharedExport'
import {
  extraOccasionExportOptionsForRecord,
} from '@/features/extra-occasion-suguan/extraOccasionExport'
import { extraOccasionRecordLabel } from '@/features/extra-occasion-suguan/extraOccasionData'

const ORGANISTA_FILTER = 'organista-suguan'
const EXTRA_OCCASION_FILTER = 'extra-occasion-suguan'

type HistoryItem =
  | { kind: 'suguan'; key: string; record: Suguan }
  | { kind: 'organista'; key: string; record: OrganistaSuguanRecord }

function createdAtDate(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      }).format(date)
}

function createdAtTime(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat(undefined, {
        hour: 'numeric',
        minute: '2-digit',
      }).format(date)
}

export function SuguanHistoryPage({
  choir = 'aws',
}: { choir?: Choir } = {}) {
  const suguan = useSuguanStore((state) => state.suguan)
  const deleteSuguan = useSuguanStore((state) => state.deleteSuguan)
  const deleteManySuguan = useSuguanStore((state) => state.deleteMany)
  const clearSuguanHistory = useSuguanStore((state) => state.clear)
  const organistaRecords = useOrganistaSuguanStore((state) => state.records)
  const deleteOrganistaRecord = useOrganistaSuguanStore(
    (state) => state.deleteRecord,
  )
  const deleteManyOrganistaRecords = useOrganistaSuguanStore(
    (state) => state.deleteMany,
  )
  const clearOrganistaHistory = useOrganistaSuguanStore((state) => state.clear)
  const openSuguanDetail = useNavStore((state) => state.openSuguanDetail)
  const editSuguanInBuilder = useNavStore((state) => state.editSuguanInBuilder)
  const editOrganistaSuguan = useNavStore((state) => state.editOrganistaSuguan)
  const editExtraOccasionSuguan = useNavStore(
    (state) => state.editExtraOccasionSuguan,
  )
  const openExtraOccasionBatch = useNavStore(
    (state) => state.openExtraOccasionBatch,
  )
  const batches = useExtraOccasionBatchStore((state) => state.batches)
  const startNewSuguan = useNavStore((state) => state.startNewSuguan)
  const allServiceTypes = useSettingsStore((state) => state.allServiceTypes)
  const allVoices = useSettingsStore((state) => state.allVoices)
  const members = useMemberStore((state) => state.members)
  const { can } = usePermissions()
  const canCreateSuguan = can('create-suguan')
  const canEditSuguan = can('edit-suguan')
  const canDeleteSuguan = can('delete-suguan')
  const canExportDocuments = can('export-documents')

  const [query, setQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState('all')
  const [exportingId, setExportingId] = useState<string | null>(null)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [deleteTargets, setDeleteTargets] = useState<HistoryItem[] | null>(null)
  const [clearOpen, setClearOpen] = useState(false)
  const [viewingOrganista, setViewingOrganista] =
    useState<OrganistaSuguanRecord | null>(null)
  const [pageNumber, setPageNumber] = useState(1)
  const [pageSize, setPageSize] =
    useState<MemberPageSize>(DEFAULT_MEMBER_PAGE_SIZE)
  const { exportPreview, requestExport } = useExportPreview()

  const allTypes = allServiceTypes()
  const serviceName = (id: string) =>
    allTypes.find((service) => service.id === id)?.name ?? id
  const batchName = (id: string) =>
    batches.find((batch) => batch.id === id)?.name ?? 'Planning session'
  const historyItems: HistoryItem[] = [
    ...suguan
      .filter((record) =>
        choir === 'pnk' ? isPnkSuguan(record) : !isPnkSuguan(record),
      )
      .map((record) => ({
        kind: 'suguan' as const,
        key: `suguan:${record.id}`,
        record,
      })),
    ...organistaRecords.map((record) => ({
      kind: 'organista' as const,
      key: `organista:${record.id}`,
      record,
    })),
  ]
  const q = query.trim().toLowerCase()
  const filtered = [...historyItems]
    .sort((a, b) => b.record.createdAt.localeCompare(a.record.createdAt))
    .filter((item) => {
      if (
        typeFilter === ORGANISTA_FILTER
          ? item.kind !== 'organista'
          : typeFilter === EXTRA_OCCASION_FILTER
            ? item.kind !== 'suguan' || !item.record.extraOccasion
            : typeFilter !== 'all' &&
              (item.kind !== 'suguan' ||
                Boolean(item.record.extraOccasion) ||
                item.record.serviceTypeId !== typeFilter)
      ) {
        return false
      }
      if (!q) return true
      const searchText =
        item.kind === 'suguan'
          ? `${item.record.date} ${
              item.record.extraOccasion
                ? `${extraOccasionRecordLabel(item.record)} Extra Occasion Suguan`
                : ''
            } ${
              allTypes.find(
                (service) => service.id === item.record.serviceTypeId,
              )?.name ?? item.record.serviceTypeId
            }`
          : `${item.record.pagsasanayDate} Organist Suguan ${item.record.churchName}`
      return searchText.toLowerCase().includes(q)
    })

  const page = paginate(filtered, pageNumber, pageSize)
  const allSelected =
    filtered.length > 0 && filtered.every((item) => selectedIds.includes(item.key))
  const selectedRecords = filtered.filter((item) =>
    selectedIds.includes(item.key),
  )

  const toggleRow = (key: string) => {
    setSelectedIds((previous) =>
      previous.includes(key)
        ? previous.filter((item) => item !== key)
        : [...previous, key],
    )
  }

  const toggleAll = () => {
    const filteredKeys = filtered.map((item) => item.key)
    setSelectedIds((previous) =>
      allSelected
        ? previous.filter((key) => !filteredKeys.includes(key))
        : [...new Set([...previous, ...filteredKeys])],
    )
  }

  const confirmDelete = () => {
    if (!deleteTargets?.length) return
    const suguanTargets = deleteTargets.filter(
      (item): item is Extract<HistoryItem, { kind: 'suguan' }> =>
        item.kind === 'suguan',
    )
    const organistaTargets = deleteTargets.filter(
      (item): item is Extract<HistoryItem, { kind: 'organista' }> =>
        item.kind === 'organista',
    )
    if (suguanTargets.length === 1) deleteSuguan(suguanTargets[0].record.id)
    else if (suguanTargets.length > 1) {
      deleteManySuguan(suguanTargets.map((item) => item.record.id))
    }
    if (organistaTargets.length === 1) {
      deleteOrganistaRecord(organistaTargets[0].record.id)
    } else if (organistaTargets.length > 1) {
      deleteManyOrganistaRecords(organistaTargets.map((item) => item.record.id))
    }
    const deletedKeys = new Set(deleteTargets.map((item) => item.key))
    setSelectedIds((previous) => previous.filter((key) => !deletedKeys.has(key)))
    toast.success(
      deleteTargets.length === 1
        ? 'Suguan record deleted from history.'
        : `${deleteTargets.length} records deleted from history.`,
    )
    setDeleteTargets(null)
  }

  const confirmClear = () => {
    clearSuguanHistory()
    clearOrganistaHistory()
    setSelectedIds([])
    toast.success('Suguan history cleared.')
    setClearOpen(false)
  }

  const exportSuguan = (
    record: Suguan,
    kind: 'excel' | 'pdf' | 'docx',
  ) => {
    const ext = kind === 'excel' ? 'xlsx' : kind === 'docx' ? 'docx' : 'pdf'
    const fileName = suguanFileName(record, ext)
    requestExport({
      filename: fileName,
      onConfirm: () => void runSuguanExport(record, kind, fileName),
    })
  }

  const runSuguanExport = async (
    record: Suguan,
    kind: 'excel' | 'pdf' | 'docx',
    fileName: string,
  ) => {
    setExportingId(`suguan:${record.id}`)
    try {
      if (record.extraOccasion) {
        const options = {
          ...extraOccasionExportOptionsForRecord(record, members, allVoices()),
          filename: fileName,
        }
        if (kind === 'excel') await exportExtraOccasionExcel(options)
        else if (kind === 'docx') await exportExtraOccasionDocx(options)
        else await exportExtraOccasionPdf(options)
      } else if (kind === 'excel') {
        await exportSuguanExcel(record, members, record.docFormat, fileName)
      } else if (kind === 'docx') {
        await exportSuguanDocx(record, members, record.docFormat, fileName)
      } else {
        await exportSuguanPdf(record, members, record.docFormat, undefined, 'download', fileName)
      }
      toast.success('SUGUAN sheet exported.')
    } catch (error) {
      console.error(error)
      toast.error('Could not export the SUGUAN sheet.')
    } finally {
      setExportingId(null)
    }
  }

  const exportOrganista = (
    record: OrganistaSuguanRecord,
    kind: 'pdf' | 'docx',
  ) => {
    const fileName = exportFileName('Organist Suguan', kind)
    requestExport({
      filename: fileName,
      onConfirm: () => void runOrganistaExport(record, kind, fileName),
    })
  }

  const runOrganistaExport = async (
    record: OrganistaSuguanRecord,
    kind: 'pdf' | 'docx',
    fileName: string,
  ) => {
    setExportingId(`organista:${record.id}`)
    try {
      const args = [
        record.churchName,
        record.pagsasanayDate,
        record.services,
        record.docFormat,
        record.pangulongMangaawitName,
        record.destinadoName,
      ] as const
      const blob =
        kind === 'docx'
          ? await buildOrganistaSuguanDocx(...args)
          : await buildOrganistaSuguanPdf(...args)
      const fileUrl = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = fileUrl
      link.download = fileName
      document.body.append(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(fileUrl), 1000)
      toast.success(
        kind === 'docx'
          ? 'Organist Suguan Word document exported.'
          : 'Organist Suguan PDF exported.',
      )
    } catch (error) {
      console.error(error)
      toast.error(
        kind === 'docx'
          ? 'Could not export the Organist Suguan Word document.'
          : 'Could not export the Organist Suguan PDF.',
      )
    } finally {
      setExportingId(null)
    }
  }

  const organistaGroup = (record: OrganistaSuguanRecord) => {
    const names = record.services.flatMap((service) =>
      [service.organist, service.reserve]
        .map((name) => name.trim().toLowerCase())
        .filter(Boolean),
    )
    if (names.length === 0) return '—'
    const assignedMembers = names.map((name) =>
      members.find(
        (member) =>
          `${member.firstName} ${member.lastName}`.trim().toLowerCase() ===
          name,
      ),
    )
    const genders = new Set<'male' | 'female'>()
    for (const member of assignedMembers) {
      if (!member) return '—'
      genders.add(member.gender)
    }
    if (genders.size === 0) return '—'
    if (genders.size > 1) return 'Mixed'
    return genders.has('female') ? 'Babae' : 'Lalaki'
  }

  const assignedCount = (item: HistoryItem) =>
    item.kind === 'suguan'
      ? item.record.extraOccasion
        ? item.record.schedules.reduce(
            (count, schedule) => count + schedule.assignments.length,
            0,
          ) +
          Object.values(item.record.extraOccasion.organistaAssignments).reduce(
            (count, assignments) => count + assignments.length,
            0,
          )
        : item.record.assignments.length +
          (isPnkSuguan(item.record)
            ? Object.values(item.record.organistaAssignments ?? {}).reduce(
                (count, assignments) => count + assignments.length,
                0,
              )
            : 0)
      : item.record.services.reduce(
          (count, service) =>
            count +
            Number(Boolean(service.organist.trim())) +
            Number(Boolean(service.reserve.trim())),
          0,
        )

  const historyService = (item: HistoryItem) =>
    item.kind === 'suguan'
      ? item.record.extraOccasion
        ? extraOccasionRecordLabel(item.record)
        : serviceName(item.record.serviceTypeId)
      : 'Organist Suguan'

  /** AWS Choir Suguan coverage tag shown under the service name in the list. */
  const historyCoverageTag = (item: HistoryItem): string =>
    item.kind === 'suguan' ? awsCoverageTag(item.record) : ''

  const historyGroup = (item: HistoryItem) =>
    item.kind === 'suguan'
      ? item.record.group === 'babae'
        ? 'Babae'
        : item.record.group === 'lalaki'
          ? 'Lalaki'
          : 'Mixed'
      : organistaGroup(item.record)

  // A row opens the same detail its eye button does, so the whole row is a
  // target rather than the icon alone. Organist records follow the eye's
  // permission gate; a saved Suguan is always viewable.
  const rowOpenable = (item: HistoryItem) =>
    item.kind === 'suguan' || canExportDocuments
  const openHistoryItem = (item: HistoryItem) => {
    if (item.kind === 'suguan') openSuguanDetail(item.record.id)
    else if (canExportDocuments) setViewingOrganista(item.record)
  }

  return (
    <div className="flex flex-col gap-4">
      {exportPreview}
      <PageHeader
        title="Suguan History"
        description={`${historyItems.length} total suguan records`}
        actions={
          <>
            {canDeleteSuguan && (
              <Button
                variant="outline"
                onClick={() => setClearOpen(true)}
                disabled={historyItems.length === 0}
              >
                <Trash2 className="size-4" />
                Clear history
              </Button>
            )}
            {canCreateSuguan && (
              <Button onClick={() => startNewSuguan(choir)}>
                <CalendarPlus className="size-4" />
                New Suguan
              </Button>
            )}
          </>
        }
      />

      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        <Input
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setPageNumber(1)
          }}
          placeholder="Search by date or service..."
          className="flex-1"
        />
        <Select
          value={typeFilter}
          onValueChange={(value) => {
            setTypeFilter(value)
            setPageNumber(1)
          }}
        >
          <SelectTrigger className="w-48">
            <SelectValue placeholder="Service" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Services</SelectItem>
            {allTypes.map((service) => (
              <SelectItem key={service.id} value={service.id}>
                {service.name}
              </SelectItem>
            ))}
            <SelectItem value={ORGANISTA_FILTER}>Organist Suguan</SelectItem>
            <SelectItem value={EXTRA_OCCASION_FILTER}>
              Extra Occasion Suguan
            </SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageSizeControl
          value={pageSize}
          sizes={MEMBER_PAGE_SIZES}
          ariaLabel="History records per page"
          onChange={(size) => {
            setPageSize(size)
            setPageNumber(1)
          }}
        />
        <span className="text-xs text-muted-foreground">
          Select all applies to the filtered results.
        </span>
      </div>

      {selectedIds.length > 0 && (
        <div className="flex items-center justify-between gap-3 rounded-md border border-border bg-muted/40 px-3 py-2">
          <span className="text-sm text-muted-foreground">
            {selectedRecords.length} selected
          </span>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => setSelectedIds([])}>
              Deselect all
            </Button>
            {canDeleteSuguan && <Button
              variant="destructive"
              size="sm"
              onClick={() => setDeleteTargets(selectedRecords)}
              disabled={selectedRecords.length === 0}
            >
              <Trash2 className="size-4" />
              Delete selected
            </Button>}
          </div>
        </div>
      )}

      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <Checkbox
                  aria-label="Select all filtered Suguan records"
                  checked={allSelected}
                  onCheckedChange={toggleAll}
                  disabled={filtered.length === 0}
                />
              </TableHead>
              <TableHead>Date Created</TableHead>
              <TableHead>Time</TableHead>
              <TableHead>Service</TableHead>
              <TableHead>Group</TableHead>
              <TableHead>Assigned</TableHead>
              <TableHead className="w-36 text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {page.items.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={7}
                  className="h-24 text-center text-muted-foreground"
                >
                  No Suguan records found. Create one with the available Suguan
                  makers.
                </TableCell>
              </TableRow>
            ) : (
              page.items.map((item) => (
                <TableRow
                  key={item.key}
                  onClick={
                    rowOpenable(item) ? () => openHistoryItem(item) : undefined
                  }
                  onKeyDown={
                    rowOpenable(item)
                      ? (event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault()
                            openHistoryItem(item)
                          }
                        }
                      : undefined
                  }
                  tabIndex={rowOpenable(item) ? 0 : undefined}
                  className={cn(
                    rowOpenable(item) &&
                      'cursor-pointer focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset focus-visible:outline-none',
                  )}
                >
                  <TableCell
                    // The checkbox is its own control; a click there selects
                    // the row without opening the record.
                    onClick={(event) => event.stopPropagation()}
                    onKeyDown={(event) => event.stopPropagation()}
                  >
                    <Checkbox
                      aria-label={`Select ${historyService(item)} created ${createdAtDate(item.record.createdAt)}`}
                      checked={selectedIds.includes(item.key)}
                      onCheckedChange={() => toggleRow(item.key)}
                    />
                  </TableCell>
                  <TableCell>{createdAtDate(item.record.createdAt)}</TableCell>
                  <TableCell>{createdAtTime(item.record.createdAt)}</TableCell>
                  <TableCell>
                    <span className="block">{historyService(item)}</span>
                    {historyCoverageTag(item) && (
                      <span className="mt-0.5 block text-xs font-medium text-muted-foreground">
                        {historyCoverageTag(item)}
                      </span>
                    )}
                    {item.kind === 'suguan' &&
                      item.record.extraOccasionBatchId && (
                        <span className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                          <Layers className="size-3" />
                          {batchName(item.record.extraOccasionBatchId)}
                        </span>
                      )}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {historyGroup(item)}
                  </TableCell>
                  <TableCell>{assignedCount(item)}</TableCell>
                  <TableCell
                    className="text-right"
                    // The menus are portalled, but React events still bubble
                    // through the tree, so the cell stops them before the
                    // row's open click sees them.
                    onClick={(event) => event.stopPropagation()}
                    onKeyDown={(event) => event.stopPropagation()}
                  >
                    <div className="flex justify-end gap-1">
                      {item.kind === 'suguan' ? (
                        <>
                          {canEditSuguan && <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Edit Suguan"
                            onClick={() =>
                              item.record.extraOccasion
                                ? editExtraOccasionSuguan(item.record.id)
                                : editSuguanInBuilder(item.record.id, choir)
                            }
                          >
                            <Pencil className="size-4" />
                          </Button>}
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="View Suguan"
                            onClick={() => openSuguanDetail(item.record.id)}
                          >
                            <Eye className="size-4" />
                          </Button>
                          {(canExportDocuments || canDeleteSuguan) && <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label="More Suguan actions"
                                disabled={exportingId === item.key}
                              >
                                <MoreHorizontal className="size-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-52">
                              {item.record.extraOccasionBatchId && canEditSuguan && (
                                <>
                                  <DropdownMenuItem
                                    onClick={() =>
                                      openExtraOccasionBatch(
                                        item.record.extraOccasionBatchId as string,
                                      )
                                    }
                                  >
                                    <Layers className="size-4" />
                                    Open planning session
                                  </DropdownMenuItem>
                                  {canExportDocuments && <DropdownMenuSeparator />}
                                </>
                              )}
                              {canExportDocuments && (
                                <ExportMenu
                                  variant="items"
                                  options={[
                                    {
                                      id: 'excel',
                                      label: 'Export Excel',
                                      format: 'excel',
                                    },
                                    {
                                      id: 'pdf',
                                      label: 'Export PDF',
                                      format: 'pdf',
                                    },
                                    ...(item.record.extraOccasion ||
                                    isPnkSuguan(item.record)
                                      ? [
                                          {
                                            id: 'word',
                                            label: 'Export Word',
                                            format: 'word' as const,
                                          },
                                        ]
                                      : []),
                                  ]}
                                  onExport={(option) =>
                                    void exportSuguan(
                                      item.record,
                                      option.format === 'word'
                                        ? 'docx'
                                        : (option.format as 'excel' | 'pdf'),
                                    )
                                  }
                                />
                              )}
                              {canExportDocuments && canDeleteSuguan && <DropdownMenuSeparator />}
                              {canDeleteSuguan && <DropdownMenuItem
                                variant="destructive"
                                onClick={() => setDeleteTargets([item])}
                              >
                                <Trash2 className="size-4" />
                                Delete from history
                              </DropdownMenuItem>}
                            </DropdownMenuContent>
                          </DropdownMenu>}
                        </>
                      ) : (
                        <>
                          {canEditSuguan && <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Edit Organist Suguan"
                            onClick={() => editOrganistaSuguan(item.record.id)}
                          >
                            <Pencil className="size-4" />
                          </Button>}
                          {canExportDocuments && <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="View Organist Suguan details"
                            onClick={() => setViewingOrganista(item.record)}
                          >
                            <Eye className="size-4" />
                          </Button>}
                          {(canExportDocuments || canDeleteSuguan) && <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label="More Organist Suguan actions"
                                disabled={exportingId === item.key}
                              >
                                <MoreHorizontal className="size-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-52">
                              {canExportDocuments && (
                                <ExportMenu
                                  variant="items"
                                  options={[
                                    {
                                      id: 'pdf',
                                      label: 'Export PDF',
                                      format: 'pdf',
                                    },
                                    {
                                      id: 'word',
                                      label: 'Export Word',
                                      format: 'word',
                                    },
                                  ]}
                                  onExport={(option) =>
                                    void exportOrganista(
                                      item.record,
                                      option.format === 'word'
                                        ? 'docx'
                                        : 'pdf',
                                    )
                                  }
                                />
                              )}
                              {canExportDocuments && canDeleteSuguan && (
                                <DropdownMenuSeparator />
                              )}
                              {canDeleteSuguan && <DropdownMenuItem
                                variant="destructive"
                                onClick={() => setDeleteTargets([item])}
                              >
                                <Trash2 className="size-4" />
                                Delete from history
                              </DropdownMenuItem>}
                            </DropdownMenuContent>
                          </DropdownMenu>}
                        </>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <Paginator
        label="history records"
        page={page}
        onPageChange={setPageNumber}
      />

      <AlertDialog
        open={!!deleteTargets}
        onOpenChange={(open) => !open && setDeleteTargets(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {deleteTargets?.length === 1
                ? 'Delete this Suguan record?'
                : `Delete ${deleteTargets?.length ?? 0} records?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes the selected record
              {deleteTargets?.length === 1 ? '' : 's'} from history. This action
              cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={confirmDelete}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={clearOpen} onOpenChange={setClearOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear all Suguan history?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes all {historyItems.length} Suguan and
              Organist Suguan records. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={confirmClear}
            >
              Clear history
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog
        open={!!viewingOrganista}
        onOpenChange={(open) => !open && setViewingOrganista(null)}
      >
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Organist Suguan</DialogTitle>
            <DialogDescription>
              {viewingOrganista?.churchName} · Pagsasanay{' '}
              {viewingOrganista
                ? formatDate(viewingOrganista.pagsasanayDate)
                : ''}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <p className="text-sm font-medium">
              {viewingOrganista
                ? organistaDateLabel(viewingOrganista.pagsasanayDate)
                : ''}
            </p>
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Service</TableHead>
                    <TableHead>Organista</TableHead>
                    <TableHead>Reserba</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {viewingOrganista?.services.map((service) => (
                    <TableRow key={service.id}>
                      <TableCell>{service.heading}</TableCell>
                      <TableCell>{service.organist || '—'}</TableCell>
                      <TableCell>{service.reserve || '—'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <p className="text-xs text-muted-foreground">
              Saved {viewingOrganista ? createdAtDate(viewingOrganista.createdAt) : ''}
              {' · '}
              {viewingOrganista?.pangulongMangaawitName || 'Pangulong Mang-aawit not set'}
              {' · '}
              {viewingOrganista?.destinadoName || 'Destinado not set'}
            </p>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
