import { useEffect, useMemo, useRef, useState } from 'react'
import { nanoid } from 'nanoid'
import { CalendarDays, Eye, FileText, MapPin, Music4, PenLine, Plus, Save, User } from 'lucide-react'
import { ExportMenu } from '@/components/ExportMenu'
import { cn } from '@/lib/utils'
import { reorderList } from '@/lib/reorderList'
import { Button } from '@/components/ui/button'
import { DisclosureSection } from '@/components/DisclosureSection'
import { FieldCard, FieldCardGroup } from '@/components/FieldCard'
import { Input } from '@/components/ui/input'
import { toast } from 'sonner'
import { DocumentSetupStep } from '@/features/suguan-builder/DocumentSetupStep'
import type { SuguanDocFormat } from '@/core/types/suguan'
import {
  DEFAULT_DOC_FORMAT,
  normalizeDocFormat,
  PAPER_SIZE_LABELS,
  resolveFontSizePreset,
  worshipWeekFromRehearsal,
} from '@/lib/suguanUtils'
import { formatDateKeyNumeric, weekdayOf } from '@/lib/phDate'
import { fullName } from '@/lib/format'
import { exportFileName } from '@/lib/exportNaming'
import { openPdfPreviewWindow, showPdfPreview } from '@/lib/pdfPreview'
import { useMemberStore } from '@/store/memberStore'
import { membersOf } from '@/lib/choirs'
import { useOrganistaSuguanStore } from '@/store/organistaSuguanStore'
import { useNavStore } from '@/store/navStore'
import { useSettingsStore } from '@/store/settingsStore'
import { resolvePmDutyRole } from '@/core/constants/dutyRoles'
import { memberHasRank } from '@/lib/memberRanks'
import { useWorshipScheduleStore } from '@/store/worshipScheduleStore'
import { useExportPreview } from '@/hooks/useExportPreview'
import { useAsyncAction } from '@/hooks/useAsyncAction'
import type {
  OrganistaSuguanRecord,
  OrganistaSuguanService,
} from '@/core/types/organistaSuguan'
import { OrganistaServiceCard } from './OrganistaServiceCard'
import {
  SchedulePicker,
  type SelectedWorshipSchedule,
} from './schedulePicker'
import {
  createServiceFromSchedule,
  scheduleDisplayLabel,
  servicesFromCategories,
} from './organistaSuguanService'
import { buildOrganistaSuguanDocx } from './organistaSuguanDocx'
import { buildOrganistaSuguanPdf } from './organistaSuguanPdf'
import { organistaDateLabel } from './organistaDateLabel'

type OrganistaService = OrganistaSuguanService

const WEEKDAY_LABELS: Record<number, string> = {
  0: 'LINGGO',
  3: 'MIYERKULES',
  4: 'HUWEBES',
  6: 'SABADO',
}

/** Rows for a new sheet: the enabled Worship Service Schedules. */
function defaultServiceRows(): OrganistaService[] {
  const { midweek, weekend } = useWorshipScheduleStore.getState()
  return servicesFromCategories({
    midweek: midweek.filter((s) => !s.disabled),
    weekend: weekend.filter((s) => !s.disabled),
  })
}

function recordServiceRows(record: OrganistaSuguanRecord | null) {
  return record
    ? record.services.map((service) => ({ ...service }))
    : defaultServiceRows()
}

/** The format a fresh sheet starts with; a saved record keeps its own. */
function recordDocFormat(record: OrganistaSuguanRecord | null): SuguanDocFormat {
  return record
    ? { ...record.docFormat }
    : { ...DEFAULT_DOC_FORMAT, fontSize: 'large' }
}

/**
 * The Organist Suguan maker. Shares the Extra Occasion maker's layout
 * primitives (`occasion-page-header`, `occasion-form`, `occasion-field`,
 * `occasion-disclosure`, `occasion-actions` from `extraOccasion.css`) so both
 * document makers read as one screen: a title block, a card of fields, folded
 * document setup, the roster, and one sticky action bar.
 *
 * Opening a saved record from Suguan History sets `organistaSuguanId`, which
 * seeds the form from that record and turns Save into an in-place update.
 */
export function OrganistaSuguanMakerPage() {
  const editingId = useNavStore((state) => state.organistaSuguanId)
  const navigate = useNavStore((state) => state.navigate)
  const records = useOrganistaSuguanStore((state) => state.records)
  const existing = useMemo(
    () => records.find((record) => record.id === editingId) ?? null,
    [records, editingId],
  )
  const [churchName, setChurchName] = useState(existing?.churchName ?? '')
  const [destinadoName, setDestinadoName] = useState(
    existing?.destinadoName ?? '',
  )
  const [services, setServices] = useState<OrganistaService[]>(() =>
    recordServiceRows(existing),
  )
  const createRecord = useOrganistaSuguanStore((state) => state.createRecord)
  const updateRecord = useOrganistaSuguanStore((state) => state.updateRecord)
  const allMembers = useMemberStore((state) => state.members)
  const members = useMemo(() => membersOf(allMembers, 'aws'), [allMembers])
  const dutyRoles = useSettingsStore((state) => state.dutyRoles)
  const pmRole = resolvePmDutyRole(dutyRoles)
  const pmMember = members.find(
    (member) =>
      member.isActive &&
      pmRole !== undefined &&
      memberHasRank(member, pmRole.id, dutyRoles),
  )
  const pmName = pmMember
    ? fullName(pmMember.firstName, pmMember.lastName)
    : ''
  const activeMemberNames = members
    .filter((member) => member.isActive)
    .map((member) => fullName(member.firstName, member.lastName))
  const [docFormat, setDocFormat] = useState<SuguanDocFormat>(() =>
    recordDocFormat(existing),
  )
  const [pagsasanayDate, setPagsasanayDate] = useState(
    existing?.pagsasanayDate ?? '',
  )
  const [documentSetupOpen, setDocumentSetupOpen] = useState(false)
  const [dragServiceId, setDragServiceId] = useState<string | null>(null)
  const [overServiceId, setOverServiceId] = useState<string | null>(null)
  const [newServiceId, setNewServiceId] = useState<string | null>(null)
  const [schedulePicker, setSchedulePicker] = useState<
    | { mode: 'add' }
    | { mode: 'replace'; serviceId: string }
    | null
  >(null)
  const newServiceCardRef = useRef<HTMLElement>(null)
  const dateInputRef = useRef<HTMLInputElement>(null)
  const { exportPreview, requestExport } = useExportPreview()

  // The page stays mounted when the nav target changes — tapping "Organist
  // Suguan" in the sidebar while editing keeps the same component — so re-seed
  // the form from whatever record the nav now points at (or a blank sheet).
  const initialKey = editingId ?? '__new__'
  const [loadedKey, setLoadedKey] = useState(initialKey)
  if (loadedKey !== initialKey) {
    setLoadedKey(initialKey)
    setChurchName(existing?.churchName ?? '')
    setDestinadoName(existing?.destinadoName ?? '')
    setServices(recordServiceRows(existing))
    setDocFormat(recordDocFormat(existing))
    setPagsasanayDate(existing?.pagsasanayDate ?? '')
  }

  const takenScheduleIds = useMemo(
    () =>
      new Set(
        services
          .map((service) => service.scheduleId)
          .filter((id): id is string => Boolean(id)),
      ),
    [services],
  )
  const currentPickedScheduleId =
    schedulePicker?.mode === 'replace'
      ? services.find((service) => service.id === schedulePicker.serviceId)
          ?.scheduleId
      : undefined

  useEffect(() => {
    if (!newServiceId) return
    newServiceCardRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    })
    newServiceCardRef.current?.querySelector('input')?.focus()
  }, [newServiceId])

  const week = useMemo(
    () => worshipWeekFromRehearsal(pagsasanayDate),
    [pagsasanayDate],
  )
  const weekDates = useMemo(
    () =>
      week ? [week.wednesday, week.thursday, week.saturday, week.sunday] : [],
    [week],
  )
  const dateHeading = organistaDateLabel(pagsasanayDate)
  const normalizedFormat = normalizeDocFormat(docFormat)
  const documentSummary = [
    PAPER_SIZE_LABELS[normalizedFormat.paperSize].short,
    normalizedFormat.orientation === 'portrait' ? 'Portrait' : 'Landscape',
    `${
      normalizedFormat.fontSize.charAt(0).toUpperCase() +
      normalizedFormat.fontSize.slice(1)
    } ${resolveFontSizePreset(normalizedFormat).bodyFontSize} pt`,
  ].join(' · ')
  const assignedCount = services.filter((service) =>
    service.organist.trim(),
  ).length

  const updatePagsasanayDate = (value: string) => {
    setPagsasanayDate(value)
  }

  const requirePagsasanayDate = () => {
    if (dateHeading) return true
    toast.error('Choose a Petsa ng Pagsasanay date before previewing or exporting.')
    dateInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    dateInputRef.current?.focus()
    return false
  }

  const updateService = (
    id: string,
    field: 'organist' | 'reserve',
    value: string,
  ) => {
    setServices((current) =>
      current.map((service) =>
        service.id === id ? { ...service, [field]: value } : service,
      ),
    )
  }

  const confirmSchedulePick = (selection: SelectedWorshipSchedule) => {
    if (!schedulePicker) return
    if (schedulePicker.mode === 'add') {
      const service = createServiceFromSchedule(
        selection.schedule,
        selection.category,
      )
      setServices((current) => [...current, service])
      setNewServiceId(service.id)
      setSchedulePicker(null)
      toast.success(`Added “${scheduleDisplayLabel(selection.schedule)}”.`)
      return
    }
    setServices((current) =>
      current.map((service) =>
        service.id === schedulePicker.serviceId
          ? {
              ...createServiceFromSchedule(
                selection.schedule,
                selection.category,
              ),
              id: service.id,
              organist: service.organist,
              reserve: service.reserve,
            }
          : service,
      ),
    )
    setSchedulePicker(null)
    toast.success('Worship schedule updated.')
  }

  const duplicateService = (id: string) => {
    setServices((current) => {
      const index = current.findIndex((service) => service.id === id)
      if (index === -1) return current
      const copy = { ...current[index], id: nanoid() }
      const next = [...current]
      next.splice(index + 1, 0, copy)
      return next
    })
  }

  const removeService = (id: string) => {
    setServices((current) =>
      current.length > 1 ? current.filter((item) => item.id !== id) : current,
    )
  }

  const moveService = (id: string, direction: -1 | 1) => {
    const from = services.findIndex((service) => service.id === id)
    const toIndex = from + direction
    if (from === -1 || toIndex < 0 || toIndex >= services.length) return
    setServices(reorderList(services, id, toIndex))
  }

  const moveServiceTo = (id: string, toIndex: number) => {
    if (!services.some((service) => service.id === id)) return
    setServices(reorderList(services, id, toIndex))
  }

  const exportPdf = () => {
    if (!requirePagsasanayDate()) return
    const fileName = exportFileName('Organist Suguan', 'pdf')
    requestExport({
      filename: fileName,
      onConfirm: () => void runExportPdf(fileName),
    })
  }

  const exportDocx = () => {
    if (!requirePagsasanayDate()) return
    const fileName = exportFileName('Organist Suguan', 'docx')
    requestExport({
      filename: fileName,
      onConfirm: () => void runExportDocx(fileName),
    })
  }

  const runExportDocx = async (fileName: string) => {
    try {
      const blob = await buildOrganistaSuguanDocx(
        churchName,
        pagsasanayDate,
        services,
        docFormat,
        pmName,
        destinadoName,
      )
      const link = document.createElement('a')
      const fileUrl = URL.createObjectURL(blob)
      link.href = fileUrl
      link.download = fileName
      document.body.append(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(fileUrl), 1000)
      toast.success('Organist Suguan Word document exported.')
    } catch (error) {
      console.error(error)
      toast.error('Could not export the Organist Suguan Word document.')
    }
  }

  const runExportPdf = async (fileName: string) => {
    try {
      const blob = await buildOrganistaSuguanPdf(
        churchName,
        pagsasanayDate,
        services,
        docFormat,
        pmName,
        destinadoName,
      )
      const link = document.createElement('a')
      const fileUrl = URL.createObjectURL(blob)
      link.href = fileUrl
      link.download = fileName
      document.body.append(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(fileUrl), 1000)
      toast.success('Organist Suguan PDF exported.')
    } catch (error) {
      console.error(error)
      toast.error('Could not export the Organist Suguan PDF.')
    }
  }

  const saveToHistory = () => {
    if (!requirePagsasanayDate()) return
    const payload = {
      churchName: churchName.trim(),
      pagsasanayDate,
      services,
      docFormat,
      // Editing keeps the saved name when the Master List has no active
      // Pangulong Mang-aawit right now, so a save never blanks the signature.
      pangulongMangaawitName: pmName || existing?.pangulongMangaawitName || '',
      destinadoName,
    }
    if (existing) {
      updateRecord(existing.id, payload)
      toast.success('Organist Suguan updated.')
      navigate('suguan-history')
      return
    }
    createRecord(payload)
    toast.success('Organist Suguan saved to history.')
  }

  const previewPdf = async () => {
    if (!requirePagsasanayDate()) return
    const previewWindow = openPdfPreviewWindow()
    if (!previewWindow) {
      toast.error('Allow pop-ups to preview the Organist Suguan PDF.')
      return
    }

    try {
      const blob = await buildOrganistaSuguanPdf(
        churchName,
        pagsasanayDate,
        services,
        docFormat,
        pmName,
        destinadoName,
      )
      showPdfPreview(
        previewWindow,
        blob,
        `${churchName.trim() ? `${churchName.trim()} - ` : ''}Organist Suguan`,
      )
    } catch (error) {
      previewWindow.close()
      console.error(error)
      toast.error('Could not create the Organist Suguan PDF preview.')
    }
  }

  const [saveOrganistSuguan, savingOrganistSuguan] = useAsyncAction(saveToHistory)
  const [previewOrganistSuguan, previewingOrganistSuguan] = useAsyncAction(previewPdf)
  const [exportOrganistSuguan, exportingOrganistSuguan] = useAsyncAction(exportPdf)

  const exportButtons = (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="outline"
        onClick={() => void previewOrganistSuguan()}
        loading={previewingOrganistSuguan}
        disabled={exportingOrganistSuguan}
      >
        <Eye className="size-4" />
        Preview PDF
      </Button>
      <ExportMenu
        tone="outline"
        rememberKey="organista-maker"
        disabled={previewingOrganistSuguan}
        busyId={exportingOrganistSuguan ? 'pdf' : null}
        options={[
          { id: 'pdf', label: 'PDF', format: 'pdf' },
          { id: 'word', label: 'Word', format: 'word' },
        ]}
        onExport={(option) => {
          if (option.id === 'pdf') void exportOrganistSuguan()
          else exportDocx()
        }}
      />
    </div>
  )

  return (
    <div className="occasion-maker">
      {exportPreview}

      <header className="occasion-page-header">
        <div className="min-w-0">
          <h1>{existing ? 'Edit Organist Suguan' : 'Organist Suguan'}</h1>
          <p className="truncate">
            {[
              churchName.trim() || 'No locale yet',
              dateHeading || 'Pagsasanay date not set',
            ].join(' · ')}
          </p>
        </div>
        <span className="hidden shrink-0 rounded-full bg-accent px-3 py-1 text-xs font-semibold text-accent-foreground sm:inline-flex">
          {services.length} {services.length === 1 ? 'service' : 'services'}
        </span>
      </header>

      <div className="occasion-form">
        <div className="grid min-w-0 gap-3 lg:grid-cols-2 lg:items-start">
          <FieldCardGroup className="occasion-field-group">
            <FieldCard
              icon={MapPin}
              label="Locale Congregation Name"
              tone="emerald"
              className="occasion-field"
            >
              <Input
                id="church-name"
                aria-label="Locale Congregation Name"
                className="h-10"
                value={churchName}
                onChange={(event) => setChurchName(event.target.value)}
                placeholder="e.g. Templo Central"
              />
            </FieldCard>

            <FieldCard
              icon={CalendarDays}
              label="Petsa ng Pagsasanay"
              tone="amber"
              className="occasion-field"
            >
              <div className="occasion-control">
                <Input
                  id="organista-coverage-rehearsal-date"
                  ref={dateInputRef}
                  type="date"
                  aria-label="Petsa ng Pagsasanay"
                  className="h-10"
                  value={pagsasanayDate}
                  onChange={(event) =>
                    updatePagsasanayDate(event.target.value)
                  }
                />
                <p className="text-xs text-muted-foreground">
                  {dateHeading
                    ? `Prints as ${dateHeading}`
                    : 'Pick a date to set the printed heading.'}
                </p>
                {weekDates.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {weekDates.map((date) => {
                      const weekend =
                        weekdayOf(date) === 6 || weekdayOf(date) === 0
                      return (
                        <span
                          key={date}
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-semibold',
                            weekend
                              ? 'border-emerald-300/60 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300'
                              : 'border-amber-300/60 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300',
                          )}
                        >
                          {WEEKDAY_LABELS[weekdayOf(date)]}
                          <span className="font-normal opacity-70">
                            {formatDateKeyNumeric(date)}
                          </span>
                        </span>
                      )
                    })}
                  </div>
                )}
              </div>
            </FieldCard>
          </FieldCardGroup>

          <FieldCardGroup className="occasion-field-group">
            <FieldCard
              icon={User}
              label="Pangulong Mang-aawit"
              tone="sky"
              className="occasion-field"
            >
              <div className="occasion-control">
                <Input
                  id="organista-pangulong-mang-aawit"
                  className="h-10"
                  aria-label="Pangulong Mang-aawit"
                  value={
                    pmName || 'No active Pangulong Mang-aawit in Master List'
                  }
                  readOnly
                  aria-readonly="true"
                />
                <p className="text-xs text-muted-foreground">
                  Taken from the active Master List member holding this
                  position.
                </p>
              </div>
            </FieldCard>

            <FieldCard
              icon={PenLine}
              label="Destinado"
              tone="violet"
              className="occasion-field"
            >
              <div className="occasion-control">
                <Input
                  id="organista-destinado"
                  list="organista-destinado-options"
                  aria-label="Destinado"
                  className="h-10"
                  value={destinadoName}
                  onChange={(event) => setDestinadoName(event.target.value)}
                  placeholder="Select or type a name…"
                />
                <datalist id="organista-destinado-options">
                  {activeMemberNames.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
                <p className="text-xs text-muted-foreground">
                  Choose a Master List member or enter a name manually.
                </p>
              </div>
            </FieldCard>
          </FieldCardGroup>
        </div>

        <DisclosureSection
          open={documentSetupOpen}
          onToggle={() => setDocumentSetupOpen((open) => !open)}
          icon={FileText}
          title="Document setup"
          summary={documentSummary}
          className="occasion-disclosure"
        >
          <div className="space-y-4 p-4">
            <p className="text-xs text-muted-foreground">
              Applies to the exported PDF and Word files.
            </p>
            <DocumentSetupStep
              value={docFormat}
              onChange={setDocFormat}
              embedded
              nameOnlyFontSize={false}
            />
          </div>
        </DisclosureSection>

        {/* Phones carry the export row here, under the sheet settings, rather
            than at the end of a long roster; the sticky bar keeps Save in reach
            while these stay one screen away. */}
        <div className="lg:hidden">{exportButtons}</div>

        <section
          aria-labelledby="organist-services-heading"
          className="flex flex-col gap-3"
        >
          <div className="occasion-roster-head">
            <div className="min-w-0">
              <h2 id="organist-services-heading">Schedule rows</h2>
              <p className="occasion-roster-count">
                {services.length}{' '}
                {services.length === 1 ? 'service' : 'services'} ·{' '}
                {assignedCount} with an Organista
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSchedulePicker({ mode: 'add' })}
            >
              <Plus className="size-4" />
              Add schedule
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Rows come from Worship Service Schedule Settings. Changing a
            schedule there affects new picks; saved records keep theirs.
          </p>

          {services.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border/70 px-4 py-8 text-center">
              <Music4 className="size-6 text-muted-foreground" />
              <p className="max-w-md text-sm text-muted-foreground">
                No worship schedules are enabled. Add worship schedules in
                Settings, or add a service row from the current settings.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setSchedulePicker({ mode: 'add' })}
              >
                <Plus className="size-4" />
                Add schedule
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {services.map((service, index) => (
                <OrganistaServiceCard
                  key={service.id}
                  service={service}
                  index={index}
                  count={services.length}
                  dragging={dragServiceId === service.id}
                  dropTarget={overServiceId === service.id}
                  cardRef={
                    service.id === newServiceId ? newServiceCardRef : undefined
                  }
                  onOrganistChange={(name) =>
                    updateService(service.id, 'organist', name)
                  }
                  onReserveChange={(name) =>
                    updateService(service.id, 'reserve', name)
                  }
                  onChangeSchedule={() =>
                    setSchedulePicker({
                      mode: 'replace',
                      serviceId: service.id,
                    })
                  }
                  onMove={(direction) => moveService(service.id, direction)}
                  onDuplicate={() => duplicateService(service.id)}
                  onRemove={() => removeService(service.id)}
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = 'move'
                    event.dataTransfer.setData('text/plain', service.id)
                    setDragServiceId(service.id)
                  }}
                  onDragEnd={() => {
                    setDragServiceId(null)
                    setOverServiceId(null)
                  }}
                  onDragOver={(event) => {
                    event.preventDefault()
                    event.dataTransfer.dropEffect = 'move'
                    if (dragServiceId && dragServiceId !== service.id) {
                      setOverServiceId(service.id)
                    }
                  }}
                  onDragLeave={() => {
                    if (overServiceId === service.id) setOverServiceId(null)
                  }}
                  onDrop={(event) => {
                    event.preventDefault()
                    if (dragServiceId && dragServiceId !== service.id) {
                      moveServiceTo(dragServiceId, index)
                    }
                    setDragServiceId(null)
                    setOverServiceId(null)
                  }}
                />
              ))}
            </div>
          )}
        </section>
      </div>

      <footer className="occasion-actions">
        <div className="hidden lg:block">{exportButtons}</div>
        <div className="occasion-save-actions">
          <Button
            onClick={() => void saveOrganistSuguan()}
            loading={savingOrganistSuguan}
            disabled={previewingOrganistSuguan || exportingOrganistSuguan}
          >
            <Save className="size-4" />
            {existing ? 'Save changes' : 'Save to History'}
          </Button>
        </div>
      </footer>

      <SchedulePicker
        open={schedulePicker !== null}
        confirmLabel={
          schedulePicker?.mode === 'replace' ? 'Change Schedule' : 'Add Schedule'
        }
        takenScheduleIds={takenScheduleIds}
        currentScheduleId={currentPickedScheduleId}
        onClose={() => setSchedulePicker(null)}
        onConfirm={confirmSchedulePick}
      />
    </div>
  )
}
