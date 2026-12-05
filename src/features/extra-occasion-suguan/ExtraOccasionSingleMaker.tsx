import { useMemo, useState } from 'react'
import { Save } from 'lucide-react'
import { nanoid } from 'nanoid'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useExportPreview } from '@/hooks/useExportPreview'
import { useMemberStore } from '@/store/memberStore'
import { useSettingsStore } from '@/store/settingsStore'
import { useSuguanStore } from '@/store/suguanStore'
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
  emptyOccasionState,
  occasionChoirLabel,
  occasionLabel,
  occasionStateFromSuguan,
  occasionSuguanInput,
  occasionToConfig,
  removeMemberFromOccasion,
  removeMemberFromSuguan,
  validateOccasion,
  type ExtraOccasionOccasionState,
} from './extraOccasionDraft'
import {
  comparisonRefs,
  occasionRefFromInput,
  type MemberConflict,
} from './extraOccasionConflicts'
import { useOccasionConflicts } from './useOccasionConflicts'
import {
  runOccasionExport,
  buildOccasionPdfPreview,
  type ExtraOccasionExportKind,
} from './extraOccasionExportActions'

/**
 * The standalone Extra Occasion maker. Holds exactly one occasion; the Multiple
 * planner is the same form with a list of occasions behind it.
 */
export function ExtraOccasionSingleMaker() {
  const { can } = usePermissions()
  const extraOccasionSuguanId = useNavStore((state) => state.extraOccasionSuguanId)
  const openSuguanDetail = useNavStore((state) => state.openSuguanDetail)
  const existingRecord = useSuguanStore((state) =>
    state.suguan.find(
      (record) =>
        record.id === extraOccasionSuguanId && Boolean(record.extraOccasion),
    ),
  )
  // "Save as new": the form is seeded from a saved occasion but no id is
  // carried, so Save writes another record instead of updating that one.
  const copyExtraOccasionSuguanId = useNavStore(
    (state) => state.copyExtraOccasionSuguanId,
  )
  const copySource = useSuguanStore((state) =>
    state.suguan.find(
      (record) =>
        record.id === copyExtraOccasionSuguanId && Boolean(record.extraOccasion),
    ),
  )
  /** What the form starts from: the record being edited, else the copied one. */
  const seedRecord = existingRecord ?? copySource
  const createSuguan = useSuguanStore((state) => state.createSuguan)
  const updateSuguan = useSuguanStore((state) => state.updateSuguan)
  const suguan = useSuguanStore((state) => state.suguan)
  // Both choirs, not AWS alone: an Extra Occasion may print AWS and PNK singers
  // on one sheet, and the assignment workspace's choir filter is how the
  // officer reaches the PNK pool.
  const members = useMemberStore((state) => state.members)
  const allVoices = useSettingsStore((state) => state.allVoices)
  const allServiceTypes = useSettingsStore((state) => state.allServiceTypes)
  const canAssignMembers = can('assign-members')
  const voices = allVoices()
  const serviceTypes = allServiceTypes()

  /** Stable identity for a brand-new occasion, before it has a saved id. */
  const [localKey] = useState(() => nanoid())
  const [state, setState] = useState<ExtraOccasionOccasionState>(() =>
    seedRecord
      ? occasionStateFromSuguan(
          seedRecord,
          voices,
          useSettingsStore.getState().allServiceTypes(),
        )
      : emptyOccasionState(
          voices,
          useSettingsStore.getState().allServiceTypes(),
          useSettingsStore.getState().localeName,
        ),
  )
  const [exporting, setExporting] = useState<
    ExtraOccasionExportKind | 'preview' | null
  >(null)
  const [saving, setSaving] = useState(false)
  const { exportPreview, requestExport } = useExportPreview()

  const targetRef = useMemo(
    () =>
      occasionRefFromInput(state, {
        key: existingRecord?.id ?? localKey,
        // While copying, the source is named here only so `comparisonRefs`
        // leaves it out: a fresh copy must not warn against the very record it
        // was copied from. `existingRecord` still decides update-vs-create.
        savedId: existingRecord?.id ?? copySource?.id ?? null,
        label: occasionLabel(state) || 'Extra Occasion',
      }),
    [state, existingRecord, copySource, localKey],
  )
  // The single maker holds one occasion, so there is never a sibling session
  // occasion to compare against — only the saved Extra Occasions in History.
  const others = useMemo(() => comparisonRefs(targetRef, [], suguan), [targetRef, suguan])

  /**
   * The Move choice: strip the member from the saved occasion they already
   * serve, so they only remain on this one.
   */
  const moveConflict = (
    _targetKey: string,
    memberId: string,
    memberConflicts: MemberConflict[],
  ): boolean => {
    if (!can('edit-suguan')) {
      showProblems(
        ['You need permission to edit Suguan to move this member off a saved record.'],
        { title: 'You cannot move this member' },
      )
      return false
    }
    for (const conflict of memberConflicts) {
      const savedId = conflict.other.savedId
      if (!savedId) continue
      const record = suguan.find((item) => item.id === savedId)
      if (record) {
        updateSuguan(record.id, removeMemberFromSuguan(record, memberId))
      }
    }
    toast.success('Member moved to this occasion.')
    return true
  }

  const conflicts = useOccasionConflicts({
    targetKey: targetRef.key,
    targetRef,
    others,
    decisions: state.straightDecisions,
    onDecisions: (_targetKey, decisions) =>
      setState((current) => ({ ...current, straightDecisions: decisions })),
    onRemoveFromTarget: (_targetKey, memberId) =>
      setState((current) => removeMemberFromOccasion(current, memberId)),
    onMove: moveConflict,
  })

  const pendingMember = conflicts.pendingItem
    ? members.find((member) => member.id === conflicts.pendingItem?.memberId) ??
      null
    : null

  const requestFileExport = (
    kind: ExtraOccasionExportKind,
    label: string,
  ) => {
    const problem = validateOccasion(state)
    if (problem) {
      showProblems([problem], { title: 'Cannot export yet' })
      return
    }
    const filename = exportFileName(
      extraOccasionExportDocumentName(
        state.name || state.draft.schedules[0]?.scheduleLabel || '',
        state.pagtupad.enabled ? state.pagtupad.date : '',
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
    setExporting(kind)
    try {
      await runOccasionExport(kind, state, members, voices, filename)
      toast.success(`Extra Occasion Suguan exported as ${kind.toUpperCase()}.`)
    } catch (error) {
      console.error(error)
      toast.error(
        `Could not export Extra Occasion Suguan as ${kind.toUpperCase()}.`,
      )
    } finally {
      setExporting(null)
    }
  }

  const previewPdf = () => {
    const problem = validateOccasion(state)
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
        const blob = await buildOccasionPdfPreview(state, members, voices)
        showPdfPreview(
          previewWindow,
          blob,
          extraOccasionExportDocumentName(
            state.name || state.draft.schedules[0]?.scheduleLabel || '',
            state.pagtupad.enabled ? state.pagtupad.date : '',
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

  const saveRecord = () => {
    if (!can(existingRecord ? 'edit-suguan' : 'create-suguan')) {
      showProblems(['You do not have permission to save this Suguan.'], {
        title: 'You cannot save this Suguan',
      })
      return
    }
    const problem = validateOccasion(state)
    if (problem) {
      showProblems([problem], { title: 'Fix these before saving' })
      return
    }
    const extraOccasion = occasionToConfig(state)
    const input = occasionSuguanInput(state)
    setSaving(true)
    try {
      if (existingRecord) {
        updateSuguan(existingRecord.id, {
          ...input,
          extraOccasion,
        })
        toast.success('Extra Occasion Suguan updated.')
        openSuguanDetail(existingRecord.id)
      } else {
        const saved = createSuguan({
          ...input,
          dutyRoles: state.draft.dutyRoles,
          extraOccasion,
        })
        toast.success('Extra Occasion Suguan saved to history.')
        openSuguanDetail(saved.id)
      }
    } catch (error) {
      console.error(error)
      toast.error('Could not save the Extra Occasion Suguan.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="occasion-maker">
      {exportPreview}
      <ExtraOccasionHeader
        title="Extra Occasion Suguan"
        subtitle={`${state.name.trim() || 'Extra occasion'} · ${occasionChoirLabel(state.draft.group)}`}
        badge={
          existingRecord
            ? 'Editing saved occasion'
            : copySource
              ? 'Copy of a saved occasion'
              : 'Single occasion'
        }
      />

      <ExtraOccasionOccasionForm
        state={state}
        onChange={setState}
        members={members}
        serviceTypes={serviceTypes}
        canAssignMembers={canAssignMembers}
        conflictIds={conflicts.conflictIds}
        onMembersAdded={conflicts.queueMembers}
      />

      <ExtraOccasionConflictDialog
        open={conflicts.pendingItem !== null}
        member={pendingMember}
        conflicts={conflicts.pendingItem?.conflicts ?? []}
        targetLabel={occasionLabel(state) || 'this occasion'}
        onMove={conflicts.move}
        onStraight={conflicts.straight}
        onCancel={conflicts.cancel}
      />

      <ExtraOccasionActions
        canExport={can('export-documents')}
        exporting={exporting}
        onPreview={previewPdf}
        onExport={requestFileExport}
      >
        {can(existingRecord ? 'edit-suguan' : 'create-suguan') && (
          <Button
            onClick={saveRecord}
            loading={saving}
            disabled={saving || exporting !== null}
          >
            <Save className="size-4" />
            {existingRecord ? 'Update History Record' : 'Save to Suguan History'}
          </Button>
        )}
      </ExtraOccasionActions>
    </div>
  )
}
