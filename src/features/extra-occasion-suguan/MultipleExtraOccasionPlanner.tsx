import { useMemo, useState } from 'react'
import {
  CalendarPlus,
  Copy,
  Pencil,
  Save,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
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
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useExportPreview } from '@/hooks/useExportPreview'
import { useMemberStore } from '@/store/memberStore'
import { useSettingsStore } from '@/store/settingsStore'
import { useSuguanStore } from '@/store/suguanStore'
import { useExtraOccasionBatchStore } from '@/store/extraOccasionBatchStore'
import { useNavStore } from '@/store/navStore'
import { showProblems } from '@/store/problemStore'
import { usePermissions } from '@/hooks/usePermissions'
import {
  exportFileName,
  extraOccasionExportDocumentName,
} from '@/lib/exportNaming'
import { openPdfPreviewWindow, showPdfPreview } from '@/lib/pdfPreview'
import { ExtraOccasionOccasionForm } from './ExtraOccasionOccasionForm'
import { ExtraOccasionConflictDialog } from './ExtraOccasionConflictDialog'
import { ExtraOccasionActions } from './ExtraOccasionActions'
import { ExtraOccasionHeader } from './ExtraOccasionHeader'
import {
  findOccasion,
  plannerOccasionLabel,
  addOccasion,
  createPlannerOccasion,
  createSession,
  removeOccasion,
  updateOccasion,
  type ExtraOccasionSession,
} from './extraOccasionSession'
import {
  emptyOccasionState,
  occasionSuguanInput,
  occasionStateFromSuguan,
  occasionToConfig,
  removeMemberFromOccasion,
  removeMemberFromSuguan,
  validateOccasion,
  type ExtraOccasionOccasionState,
} from './extraOccasionDraft'
import { buildOccasionPdfPreview } from './extraOccasionExportActions'
import {
  comparisonRefs,
  detectMemberConflicts,
  occasionRefFromState,
  type MemberConflict,
  type OccasionRef,
} from './extraOccasionConflicts'
import { useOccasionConflicts } from './useOccasionConflicts'
import {
  runOccasionExport,
  type ExtraOccasionExportKind,
} from './extraOccasionExportActions'

/** Stable empty set so the assignment workspace is not re-rendered needlessly. */
const EMPTY_CONFLICTS: Set<string> = new Set()

/** Stable "nothing selected" ref, so the conflict memo does not churn. */
const NO_TARGET: OccasionRef = {
  key: '',
  savedId: null,
  name: '',
  dates: [],
  time: '',
  memberIds: [],
}

/**
 * The Multiple Extra Occasion planning session. Holds a list of occasions in
 * memory, renders each through the same form the single maker uses, and
 * resolves member conflicts against the other occasions plus saved records.
 */
export function MultipleExtraOccasionPlanner() {
  const { can } = usePermissions()
  const batchId = useNavStore((s) => s.extraOccasionBatchId)
  const setExtraOccasionMode = useNavStore((s) => s.setExtraOccasionMode)
  const batches = useExtraOccasionBatchStore((s) => s.batches)
  const createBatch = useExtraOccasionBatchStore((s) => s.createBatch)
  const renameBatch = useExtraOccasionBatchStore((s) => s.renameBatch)
  const suguan = useSuguanStore((s) => s.suguan)
  const createSuguan = useSuguanStore((s) => s.createSuguan)
  const updateSuguan = useSuguanStore((s) => s.updateSuguan)
  const deleteSuguan = useSuguanStore((s) => s.deleteSuguan)
  // Both choirs, not AWS alone: an Extra Occasion may print AWS and PNK singers
  // on one sheet, and the assignment workspace's choir filter is how the
  // officer reaches the PNK pool.
  const members = useMemberStore((s) => s.members)
  const allVoices = useSettingsStore((s) => s.allVoices)
  const allServiceTypes = useSettingsStore((s) => s.allServiceTypes)
  const localeName = useSettingsStore((s) => s.localeName)
  const voices = allVoices()
  const serviceTypes = allServiceTypes()
  const canAssignMembers = can('assign-members')

  const [session, setSession] = useState<ExtraOccasionSession>(() => {
    const batch = batches.find((item) => item.id === batchId)
    const records = batchId
      ? suguan.filter((record) => record.extraOccasionBatchId === batchId)
      : []
    const base = createSession(batch?.name ?? '', batchId ?? undefined)
    if (records.length === 0) return base
    return {
      ...base,
      savedBatchId: batch?.id ?? batchId ?? null,
      occasions: records.map((record) =>
        createPlannerOccasion(
          occasionStateFromSuguan(record, voices, serviceTypes),
          record.id,
        ),
      ),
    }
  })
  const [selectedLocalId, setSelectedLocalId] = useState<string | null>(
    () => session.occasions[0]?.localId ?? null,
  )
  const [saving, setSaving] = useState(false)
  const [exporting, setExporting] = useState<
    ExtraOccasionExportKind | 'preview' | null
  >(null)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const { exportPreview, requestExport } = useExportPreview()

  const selected =
    (selectedLocalId ? findOccasion(session, selectedLocalId) : undefined) ??
    session.occasions[0] ??
    null
  const selectedIndex = selected
    ? session.occasions.findIndex((o) => o.localId === selected.localId)
    : -1

  const savedRecords = useMemo(
    () => suguan.filter((record) => record.extraOccasion),
    [suguan],
  )

  // Every occasion's conflicting members, so the overview can warn on all of
  // them at once, not only the one being edited. These are the members already
  // on that occasion; the marks inside the workspace also cover members booked
  // elsewhere that the user has not added yet.
  const allConflicts = useMemo(() => {
    const result = new Map<string, Set<string>>()
    for (let index = 0; index < session.occasions.length; index += 1) {
      const occasion = session.occasions[index]
      const ref = occasionRefFromState(
        occasion,
        plannerOccasionLabel(occasion, index),
      )
      const others = comparisonRefs(ref, session.occasions, savedRecords)
      result.set(
        occasion.localId,
        new Set(detectMemberConflicts(ref, others).keys()),
      )
    }
    return result
  }, [session.occasions, savedRecords])

  const selectedRef = useMemo(
    () =>
      selected
        ? occasionRefFromState(
            selected,
            plannerOccasionLabel(selected, Math.max(selectedIndex, 0)),
          )
        : NO_TARGET,
    [selected, selectedIndex],
  )
  const selectedOthers = useMemo(
    () =>
      selected
        ? comparisonRefs(selectedRef, session.occasions, savedRecords)
        : [],
    [selected, selectedRef, session.occasions, savedRecords],
  )

  /**
   * The Move choice: strip the member from every other occasion they serve, so
   * they are only on this one. A live session occasion is edited in the session;
   * a saved record is edited in the store.
   */
  const moveConflict = (
    _targetKey: string,
    memberId: string,
    memberConflicts: MemberConflict[],
  ): boolean => {
    let next = session
    for (const conflict of memberConflicts) {
      const other = conflict.other
      const sessionOther = next.occasions.find(
        (occasion) => (occasion.savedId ?? occasion.localId) === other.key,
      )
      if (sessionOther) {
        next = updateOccasion(
          next,
          sessionOther.localId,
          removeMemberFromOccasion(sessionOther.state, memberId),
        )
        continue
      }
      if (other.savedId) {
        if (!can('edit-suguan')) {
          showProblems(
            ['You need permission to edit Suguan to move this member off a saved record.'],
            { title: 'You cannot move this member' },
          )
          return false
        }
        const record = suguan.find((item) => item.id === other.savedId)
        if (record) {
          updateSuguan(record.id, removeMemberFromSuguan(record, memberId))
        }
      }
    }
    setSession(next)
    toast.success('Member moved to this occasion.')
    return true
  }

  const conflicts = useOccasionConflicts({
    targetKey: selected?.localId ?? '',
    targetRef: selectedRef,
    others: selectedOthers,
    decisions: selected?.state.straightDecisions ?? [],
    onDecisions: (targetKey, decisions) =>
      setSession((current) => {
        const target = findOccasion(current, targetKey)
        return target
          ? updateOccasion(current, target.localId, {
              ...target.state,
              straightDecisions: decisions,
            })
          : current
      }),
    onRemoveFromTarget: (targetKey, memberId) =>
      setSession((current) => {
        const target = findOccasion(current, targetKey)
        return target
          ? updateOccasion(
              current,
              target.localId,
              removeMemberFromOccasion(target.state, memberId),
            )
          : current
      }),
    onMove: moveConflict,
  })

  const conflictIds = selected ? conflicts.conflictIds : EMPTY_CONFLICTS

  const updateSelected = (state: ExtraOccasionOccasionState) => {
    if (!selected) return
    setSession((current) => updateOccasion(current, selected.localId, state))
  }

  const handleMembersAdded = conflicts.queueMembers

  const addEmptyOccasion = () => {
    const occasion = createPlannerOccasion(
      emptyOccasionState(voices, serviceTypes, localeName),
    )
    setSession((current) => addOccasion(current, occasion))
    setSelectedLocalId(occasion.localId)
  }

  const duplicateSelected = () => {
    if (!selected) return
    const copy = createPlannerOccasion({
      ...selected.state,
      name: `${selected.state.name} (copy)`.trim(),
    })
    setSession((current) => addOccasion(current, copy))
    setSelectedLocalId(copy.localId)
  }

  const removeSelected = () => {
    if (!selected) return
    if (selected.savedId) {
      if (!can('delete-suguan')) {
        showProblems(['You do not have permission to delete a Suguan.'], {
          title: 'You cannot delete this Suguan',
        })
        return
      }
      setConfirmRemove(true)
      return
    }
    setSession((current) => removeOccasion(current, selected.localId))
    setSelectedLocalId(null)
  }

  const confirmRemoveSelected = () => {
    if (selected?.savedId) deleteSuguan(selected.savedId)
    if (selected) {
      setSession((current) => removeOccasion(current, selected.localId))
    }
    setSelectedLocalId(null)
    setConfirmRemove(false)
  }

  const saveSession = () => {
    // Report every incomplete occasion at once, then jump to the first one,
    // instead of stopping at the first failure and hiding the rest.
    const problems: string[] = []
    let firstInvalidId: string | null = null
    for (let index = 0; index < session.occasions.length; index += 1) {
      const occasion = session.occasions[index]
      const problem = validateOccasion(occasion.state)
      if (problem) {
        problems.push(`${plannerOccasionLabel(occasion, index)}: ${problem}`)
        if (!firstInvalidId) firstInvalidId = occasion.localId
      }
    }
    if (problems.length > 0) {
      if (firstInvalidId) setSelectedLocalId(firstInvalidId)
      showProblems(problems, {
        title: 'Fix these occasions before saving',
        description: 'Each occasion below still has a problem.',
      })
      return
    }
    const needsCreate = session.occasions.some((occasion) => !occasion.savedId)
    const needsEdit = session.occasions.some((occasion) => occasion.savedId)
    if (needsCreate && !can('create-suguan')) {
      showProblems(['You do not have permission to save a Suguan.'], {
        title: 'You cannot save this session',
      })
      return
    }
    if (needsEdit && !can('edit-suguan')) {
      showProblems(['You do not have permission to update a Suguan.'], {
        title: 'You cannot update this session',
      })
      return
    }
    setSaving(true)
    try {
      const nextOccasions = session.occasions.map((occasion) => {
        const input = occasionSuguanInput(occasion.state)
        const extraOccasion = occasionToConfig(occasion.state)
        if (occasion.savedId) {
          updateSuguan(occasion.savedId, {
            ...input,
            extraOccasion,
            extraOccasionBatchId: session.batchId,
          })
          return { ...occasion, dirty: false }
        }
        const saved = createSuguan({
          ...input,
          extraOccasion,
          extraOccasionBatchId: session.batchId,
        })
        return { ...occasion, savedId: saved.id, dirty: false }
      })
      let savedBatchId = session.savedBatchId
      if (!savedBatchId) {
        const created = createBatch({
          id: session.batchId,
          name: session.batchName || 'Extra Occasions',
        })
        savedBatchId = created.id
      } else {
        renameBatch(savedBatchId, session.batchName || 'Extra Occasions')
      }
      setSession((current) => ({ ...current, savedBatchId, occasions: nextOccasions }))
      toast.success('Planning session saved to Suguan History.')
    } catch (error) {
      console.error(error)
      toast.error('Could not save the planning session.')
    } finally {
      setSaving(false)
    }
  }

  const requestOccasionExport = (kind: ExtraOccasionExportKind, label: string) => {
    if (!selected) return
    const problem = validateOccasion(selected.state)
    if (problem) {
      showProblems([problem], { title: 'Cannot export yet' })
      return
    }
    const occasionName = plannerOccasionLabel(selected, Math.max(selectedIndex, 0))
    const filename = exportFileName(
      extraOccasionExportDocumentName(
        occasionName,
        selected.state.pagtupad.enabled ? selected.state.pagtupad.date : '',
      ),
      kind,
    )
    requestExport({
      filename,
      confirmLabel: `Export ${label}`,
      onConfirm: () => void runExport(kind, filename),
    })
  }

  const runExport = async (kind: ExtraOccasionExportKind, filename: string) => {
    if (!selected) return
    setExporting(kind)
    try {
      await runOccasionExport(kind, selected.state, members, voices, filename)
      toast.success(`Occasion exported as ${kind.toUpperCase()}.`)
    } catch (error) {
      console.error(error)
      toast.error(`Could not export the occasion as ${kind.toUpperCase()}.`)
    } finally {
      setExporting(null)
    }
  }

  const previewSelectedPdf = () => {
    if (!selected) return
    const problem = validateOccasion(selected.state)
    if (problem) {
      showProblems([problem], { title: 'Cannot preview yet' })
      return
    }
    const previewWindow = openPdfPreviewWindow()
    if (!previewWindow) {
      toast.error('Allow pop-ups to preview the Extra Occasion Suguan PDF.')
      return
    }
    setExporting('preview')
    void (async () => {
      try {
        const blob = await buildOccasionPdfPreview(
          selected.state,
          members,
          voices,
        )
        showPdfPreview(
          previewWindow,
          blob,
          extraOccasionExportDocumentName(
            plannerOccasionLabel(selected, Math.max(selectedIndex, 0)),
            selected.state.pagtupad.enabled ? selected.state.pagtupad.date : '',
          ),
        )
      } catch (error) {
        previewWindow.close()
        console.error(error)
        toast.error('Could not create the Extra Occasion Suguan PDF preview.')
      } finally {
        setExporting(null)
      }
    })()
  }

  const pendingItem = conflicts.pendingItem
  const pendingMember = pendingItem
    ? members.find((member) => member.id === pendingItem.memberId) ?? null
    : null
  const pendingOccasion = pendingItem
    ? findOccasion(session, pendingItem.targetKey)
    : undefined
  const pendingIndex = pendingOccasion
    ? session.occasions.findIndex((o) => o.localId === pendingOccasion.localId)
    : -1
  const pendingLabel = pendingOccasion
    ? plannerOccasionLabel(pendingOccasion, Math.max(pendingIndex, 0))
    : ''
  const selectedLabel = selected
    ? plannerOccasionLabel(selected, Math.max(selectedIndex, 0))
    : ''

  /** Any occasion that has never been saved, or has edits since the last save. */
  const hasUnsavedChanges = session.occasions.some(
    (occasion) => occasion.dirty || !occasion.savedId,
  )

  /**
   * Leaving the planner drops the in-memory session, so a session holding work
   * that was never saved asks first. A clean session returns to the chooser
   * straight away.
   */
  const requestCancel = () => {
    if (hasUnsavedChanges) {
      setConfirmCancel(true)
      return
    }
    setExtraOccasionMode('choose')
  }

  const occasionCountLabel = `${session.occasions.length} ${
    session.occasions.length === 1 ? 'occasion' : 'occasions'
  }`

  return (
    <div className="occasion-maker">
      {exportPreview}
      <ExtraOccasionHeader
        title="Multiple Extra Occasions"
        subtitle={`${session.batchName.trim() || 'Planning session'} · ${occasionCountLabel}`}
        badge={occasionCountLabel}
      />

      <div className="occasion-planner">
        <aside className="occasion-planner-rail">
      <section className="space-y-2.5 rounded-xl border border-border bg-card p-4">
        <div className="space-y-1.5">
          <Label htmlFor="extra-occasion-draft-name">
            Draft name (optional)
          </Label>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Input
              id="extra-occasion-draft-name"
              className="max-w-xl"
              value={session.batchName}
              onChange={(event) =>
                setSession((current) => ({
                  ...current,
                  batchName: event.target.value,
                }))
              }
              placeholder="e.g. Pamamahayag"
            />
            {hasUnsavedChanges && (
              <span className="flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
                <Pencil className="size-3.5" aria-hidden="true" />
                Unsaved changes
              </span>
            )}
          </div>
        </div>
      </section>

      <section className="space-y-3 rounded-xl border border-border bg-card p-3">
        <div className="flex items-center justify-between gap-2 px-1">
          <h2 className="text-sm font-semibold">Occasions</h2>
          <Button variant="outline" size="sm" onClick={addEmptyOccasion}>
            <CalendarPlus className="size-4" />
            Add
          </Button>
        </div>

        {session.occasions.length === 0 ? (
          <div className="rounded-lg border border-dashed px-4 py-8 text-center">
            <p className="text-xs font-medium text-muted-foreground">
              No occasions yet. Add the first occasion to begin planning.
            </p>
          </div>
        ) : (
          <ul className="flex flex-col gap-2">
            {session.occasions.map((occasion) => {
              const active = selected?.localId === occasion.localId
              const conflictCount = allConflicts.get(occasion.localId)?.size ?? 0
              return (
                <li key={occasion.localId}>
                  <button
                    type="button"
                    onClick={() => setSelectedLocalId(occasion.localId)}
                    data-active={active}
                    className="occasion-tile"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold">
                        {occasion.state.name.trim() || 'Draft'}
                      </span>
                      <span className="mt-1 block text-[11px] text-muted-foreground">
                        {occasion.dirty
                          ? 'Unsaved changes'
                          : occasion.savedId
                            ? 'Saved'
                            : 'Draft'}
                      </span>
                    </span>
                    {conflictCount > 0 && (
                      <span className="flex shrink-0 items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
                        <TriangleAlert className="size-3" />
                        {conflictCount}
                      </span>
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </section>
        </aside>

        <div className="occasion-planner-editor">
      {selected ? (
        <>
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-bold tracking-tight">
                {selectedLabel}
              </h2>
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-primary hover:text-primary"
                  onClick={duplicateSelected}
                >
                  <Copy className="size-4" />
                  Duplicate
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={removeSelected}
                >
                  <Trash2 className="size-4" />
                  Remove occasion
                </Button>
              </div>
            </div>
            <ExtraOccasionOccasionForm
              state={selected.state}
              onChange={updateSelected}
              members={members}
              serviceTypes={serviceTypes}
              canAssignMembers={canAssignMembers}
              idPrefix={`occasion-${selected.localId}`}
              conflictIds={conflictIds}
              onMembersAdded={handleMembersAdded}
            />
          </section>

        </>
      ) : (
        <section className="rounded-xl border border-dashed px-4 py-10 text-center">
          <p className="text-sm text-muted-foreground">
            Add or select an occasion to start editing.
          </p>
        </section>
      )}
        </div>
      </div>

      <ExtraOccasionActions
        canExport={can('export-documents')}
        exporting={exporting}
        onPreview={previewSelectedPdf}
        onExport={requestOccasionExport}
      >
        <Button variant="outline" onClick={requestCancel}>
          <X className="size-4" />
          Cancel
        </Button>
        <Button
          onClick={saveSession}
          loading={saving}
          disabled={saving || session.occasions.length === 0}
        >
          <Save className="size-4" />
          Save session
        </Button>
      </ExtraOccasionActions>

      <ExtraOccasionConflictDialog
        open={pendingItem !== null}
        member={pendingMember}
        conflicts={pendingItem?.conflicts ?? []}
        targetLabel={pendingLabel}
        onMove={conflicts.move}
        onStraight={conflicts.straight}
        onCancel={conflicts.cancel}
      />

      <AlertDialog open={confirmRemove} onOpenChange={setConfirmRemove}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this occasion?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes {selectedLabel} from the planning session and deletes
              its saved Suguan record. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={confirmRemoveSelected}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmCancel} onOpenChange={setConfirmCancel}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard this planning session?</AlertDialogTitle>
            <AlertDialogDescription>
              Your unsaved occasions will be lost. Anything already saved stays
              in Suguan History.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => setExtraOccasionMode('choose')}
            >
              Discard
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
