/**
 * PNK Suguan schedule detection.
 *
 * A PNK Suguan covers the choir's own worship services — by default
 * `PNK PASALAMAT` (Sabado, 9:00 AM) and `PNK LINGGO` (Linggo, 8:00 AM), as
 * configured in Settings. The builder only offers Single Week or One Month
 * coverage, and fills the schedule sections automatically from those PNK
 * schedules. Each detected occurrence gets its own Pagsasanay date, entered by
 * hand in the Schedules step.
 */
import {
  allSchedulesOf,
  weekdayIndexForLabel,
  type WorshipSchedule,
  type WorshipScheduleCategories,
} from '@/core/constants/worshipSchedules'
import type {
  SuguanCoverage,
  SuguanEvent,
  SuguanScheduleSection,
} from '@/core/types/suguan'
import { addDays, isDateKey, weekdayOf } from '@/lib/phDate'

/** The two PNK schedules the reference layout names, used when Settings has no PNK row yet. */
export const PNK_DEFAULT_SCHEDULES: WorshipSchedule[] = [
  {
    id: 'pnk-pasalamat',
    scheduleDay: 'SABADO',
    weekday: 6,
    scheduleTime: '9:00 AM',
    label: 'PNK PASALAMAT',
    presetHint: 'PNK PASALAMAT Group',
  },
  {
    id: 'pnk-linggo',
    scheduleDay: 'LINGGO',
    weekday: 0,
    scheduleTime: '8:00 AM',
    label: 'PNK LINGGO',
    presetHint: 'PNK LINGGO Group',
  },
]

/** A configured schedule belongs to PNK when its id, day or label names PNK. */
export function isPnkSchedule(schedule: WorshipSchedule): boolean {
  return /pnk/i.test(
    `${schedule.id} ${schedule.scheduleDay} ${schedule.label}`,
  )
}

/**
 * The PNK worship schedules in play: every active configured schedule that
 * names PNK (the cloud Settings rows `PNK PASALAMAT` and `PNK LINGGO`), or the
 * two built-in defaults when Settings holds none.
 */
export function pnkSchedules(
  categories?: WorshipScheduleCategories,
): WorshipSchedule[] {
  if (categories) {
    const configured = allSchedulesOf(categories).filter(isPnkSchedule)
    if (configured.length > 0) return [...configured]
  }
  return [...PNK_DEFAULT_SCHEDULES]
}

function lastDayOfMonth(key: string): string {
  const [year, month] = key.split('-').map(Number)
  const day = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** The first and last date of a PNK coverage anchored at `anchor`. */
export function pnkCoverageRange(
  template: SuguanCoverage['template'],
  anchor: string,
): { start: string; end: string } | null {
  if (!isDateKey(anchor)) return null
  if (template === 'one-month') {
    const start = `${anchor.slice(0, 8)}01`
    return { start, end: lastDayOfMonth(anchor) }
  }
  return { start: anchor, end: addDays(anchor, 6) }
}

/**
 * Every occurrence of a PNK schedule inside the coverage window, ordered by
 * date then schedule order.
 */
export function pnkScheduleOccurrences(
  template: SuguanCoverage['template'],
  anchor: string,
  schedules: readonly WorshipSchedule[],
): { schedule: WorshipSchedule; date: string }[] {
  const range = pnkCoverageRange(template, anchor)
  if (!range) return []
  const occurrences: { schedule: WorshipSchedule; date: string }[] = []
  for (let date = range.start; date <= range.end; date = addDays(date, 1)) {
    const weekday = weekdayOf(date)
    for (const schedule of schedules) {
      if (resolvedScheduleWeekday(schedule) === weekday) {
        occurrences.push({ schedule, date })
      }
    }
  }
  return occurrences
}

/**
 * The auto-detected PNK schedule sections for a coverage. Sections keep their
 * id, roster and hand-entered Pagsasanay date when the same schedule occurrence
 * is still detected after the anchor changes.
 */
export function pnkScheduleSections(
  coverage: SuguanCoverage | null | undefined,
  previous: SuguanScheduleSection[],
  categories?: WorshipScheduleCategories,
): SuguanScheduleSection[] {
  if (!coverage) return []
  const schedules = pnkSchedules(categories)
  const occurrences = pnkScheduleOccurrences(
    coverage.template,
    coverage.startDate,
    schedules,
  )
  const previousByKey = new Map<string, SuguanScheduleSection>()
  for (const section of previous) {
    if (section.scheduleKey && section.scheduleDate) {
      previousByKey.set(`${section.scheduleKey}|${section.scheduleDate}`, section)
    }
  }
  return occurrences.map(({ schedule, date }) => {
    const prior = previousByKey.get(`${schedule.id}|${date}`)
    const section: SuguanScheduleSection = {
      id: prior?.id ?? `pnk-${schedule.id}-${date}`,
      scheduleKey: schedule.id,
      scheduleLabel: schedule.label,
      scheduleDay: schedule.scheduleDay,
      scheduleTime: schedule.scheduleTime,
      scheduleDate: date,
      assignments: prior?.assignments ?? [],
    }
    if (prior?.pagsasanayDate) section.pagsasanayDate = prior.pagsasanayDate
    return section
  })
}

/** `8:00 AM` → `08:00`; blank or unreadable input stays blank. */
export function scheduleClockTo24h(time: string): string {
  const match = time.match(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)/i)
  if (!match) return ''
  let hour = Number(match[1]) % 12
  if (match[3].toUpperCase() === 'PM') hour += 12
  return `${String(hour).padStart(2, '0')}:${match[2] ?? '00'}`
}

/**
 * The PNK events for a detected roster: one Pagtupad per schedule occurrence
 * and one Pagsasanay per hand-entered date. The PNK sheet prints its own meta
 * line, so these keep the record, detail view and save gate in step.
 */
export function pnkEventsFromSections(
  sections: SuguanScheduleSection[],
): SuguanEvent[] {
  const events: SuguanEvent[] = []
  sections.forEach((section, index) => {
    if (section.pagsasanayDate) {
      events.push({
        id: `pnk-psd-${section.id}`,
        type: 'pagsasanay',
        date: section.pagsasanayDate,
        label: section.scheduleLabel,
      })
    }
    if (section.scheduleDate) {
      events.push({
        id: `pnk-ptd-${section.id}-${index}`,
        type: 'pagtupad',
        date: section.scheduleDate,
        label: section.scheduleLabel,
      })
    }
  })
  return events
}

/**
 * Resolves a configured schedule's weekday from its stored `weekday`, falling
 * back to its day label when an older row lacks the numeric index.
 */
export function resolvedScheduleWeekday(schedule: WorshipSchedule): number {
  if (Number.isInteger(schedule.weekday)) return schedule.weekday
  return weekdayIndexForLabel(schedule.scheduleDay) ?? -1
}
