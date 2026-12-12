import { useMemo } from 'react'
import type { Suguan, SuguanDocFormat } from '@/core/types/suguan'
import { resolveSignatureNames } from '@/lib/suguanUtils'
import {
  computeSuguanLayout,
  type SheetMembers,
  type SuguanSheetLayout,
} from '@/lib/suguanExport'

export interface SuguanSheetReadout {
  layout: SuguanSheetLayout
  sig: { pmName: string; destinadoName: string }
}

export function useSuguanSheetReadout(
  suguan: Suguan,
  members: SheetMembers[],
  docFormat?: SuguanDocFormat | null,
): SuguanSheetReadout {
  const layout = useMemo(
    () => computeSuguanLayout(suguan, members, docFormat),
    [suguan, members, docFormat],
  )
  const sig = useMemo(() => resolveSignatureNames(suguan, members), [suguan, members])
  return { layout, sig }
}
