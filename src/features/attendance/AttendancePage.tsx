import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/PageHeader'
import { MobileDirectoryHeader } from '@/components/MobileDirectoryHeader'
import { useMemberStore } from '@/store/memberStore'
import { useSettingsStore } from '@/store/settingsStore'
import { useAttendanceStore } from '@/store/attendanceStore'
import { useSidebarStore } from '@/store/sidebarStore'
import { usePermissions } from '@/hooks/usePermissions'
import { useExportPreview } from '@/hooks/useExportPreview'
import { CHOIR_LABELS, membersOf, traineesOf } from '@/lib/choirs'
import { belongsInMasterList } from '@/lib/memberHistory'
import { attendanceExportDocumentName } from '@/lib/exportNaming'
import type { Choir } from '@/core/types/member'
import {
  AttendanceDialog,
  type AttendanceExportFormat,
} from './AttendanceDialog'
import { AttendanceHistory } from './AttendanceHistory'
import { AttendanceRecordView } from './AttendanceRecordView'
import {
  exportAttendancePdf,
  type AttendanceSheetOptions,
} from './attendancePdf'
import { exportAttendanceWord } from './attendanceWord'

/**
 * Attendance for one choir. Mounted twice, exactly like `MasterListPage`, so the
 * two lists stay separate: the page reads its own choir's roster, its library
 * only lists that choir's sessions, and every sheet it creates is stamped with
 * the same choir.
 *
 * Marking a roster used to live in a tab on the Master List, which meant the
 * directory's filters and the sheet's dates competed for the same screen. It is
 * its own page now, and the Master List keeps only members and its exports.
 */
export function AttendancePage({ choir = 'aws' }: { choir?: Choir }) {
  const allMembers = useMemberStore((s) => s.members)
  const allTrainees = useMemberStore((s) => s.trainees)
  const members = useMemo(
    () => membersOf(allMembers, choir),
    [allMembers, choir],
  )
  const trainees = useMemo(
    () => traineesOf(allTrainees, choir),
    [allTrainees, choir],
  )
  const voices = useSettingsStore((s) => s.voices)
  const dutyRoles = useSettingsStore((s) => s.dutyRoles)
  const { can } = usePermissions()
  const canEditMembers = can('edit-members')
  // `attendance_sheets` accepts an insert for either permission, so a role that
  // may only export documents can still open and print a session.
  const canCreateSheet = canEditMembers || can('export-documents')
  const attendanceStore = useAttendanceStore()
  const { exportPreview, requestExport } = useExportPreview()
  const setMobileDrawerOpen = useSidebarStore((s) => s.setMobileDrawerOpen)

  const [openSheetId, setOpenSheetId] = useState<string | null>(null)
  const [setupOpen, setSetupOpen] = useState(false)
  const sheet = useMemo(
    () => (openSheetId ? attendanceStore.getSheet(openSheetId) : undefined),
    [openSheetId, attendanceStore],
  )

  // A formal transfer moves the member off the Master List, so a sheet never
  // asks about someone who has left the choir.
  const directoryMembers = useMemo(
    () => members.filter(belongsInMasterList),
    [members],
  )

  const choirLabel = CHOIR_LABELS[choir]
  const documentName = `${choirLabel} Attendance`

  const handleGenerate = (
    options: Pick<
      AttendanceSheetOptions,
      | 'dates'
      | 'title'
      | 'groupByVoice'
      | 'selectedVoiceIds'
      | 'includeNagsasanayMen'
      | 'includeNagsasanayWomen'
      | 'separateChoirs'
      | 'lastNameFirst'
      | 'docFormat'
      | 'pangulongName'
    >,
    format: AttendanceExportFormat,
  ) => {
    const created = attendanceStore.createSheet({ ...options, choir })
    if (!created) {
      toast.error('Could not create the attendance sheet.')
      return
    }
    setOpenSheetId(created.id)
    setSetupOpen(false)
    const fileName = attendanceExportDocumentName(options.title, choir)
    requestExport({
      filename: fileName,
      confirmLabel: `Export ${format === 'pdf' ? 'PDF' : 'Word'}`,
      onConfirm: () => {
        void (async () => {
          try {
            const exportOptions: AttendanceSheetOptions = {
              ...options,
              members: directoryMembers,
              trainees,
              voices,
              filename: fileName,
              choir,
            }
            if (format === 'pdf') {
              await exportAttendancePdf(exportOptions)
            } else {
              await exportAttendanceWord(exportOptions)
            }
            attendanceStore.markExported(created.id)
            toast.success(
              `Attendance sheet exported as ${format === 'pdf' ? 'PDF' : 'Word'}.`,
            )
          } catch (error) {
            console.error(error)
            toast.error(
              error instanceof Error
                ? `Attendance sheet ${format === 'pdf' ? 'PDF' : 'Word'} export failed: ${error.message}`
                : `Could not export the attendance sheet as ${format === 'pdf' ? 'PDF' : 'Word'}.`,
            )
          }
        })()
      },
    })
  }

  return (
    <div className="flex flex-col gap-4">
      {exportPreview}

      {sheet ? (
        <AttendanceRecordView
          // A different sheet is a different workspace, so it starts from its
          // own marks instead of reusing the previous draft.
          key={sheet.id}
          sheet={sheet}
          choir={choir}
          members={members}
          trainees={trainees}
          voices={voices}
          canEditMembers={canEditMembers}
          onClose={() => setOpenSheetId(null)}
        />
      ) : (
        <>
          <MobileDirectoryHeader
            title={documentName}
            description="Mark the roster for each session, then export the signed sheet."
            onOpenMenu={() => setMobileDrawerOpen(true)}
          />

          <PageHeader
            eyebrow={choir === 'pnk' ? 'Pagsamba ng Kabataan' : 'Adult Worship Service'}
            title={documentName}
            description="Mark the roster for each session, then export the signed sheet."
            className="hidden md:flex"
          />

          <AttendanceHistory
            choir={choir}
            members={members}
            trainees={trainees}
            canEditMembers={canEditMembers}
            onOpen={(id) => setOpenSheetId(id)}
            onCreate={canCreateSheet ? () => setSetupOpen(true) : undefined}
          />
        </>
      )}

      {setupOpen && (
        <AttendanceDialog
          open={setupOpen}
          onOpenChange={setSetupOpen}
          choir={choir}
          members={directoryMembers}
          trainees={trainees}
          voices={voices}
          dutyRoles={dutyRoles}
          onGenerate={handleGenerate}
        />
      )}
    </div>
  )
}
