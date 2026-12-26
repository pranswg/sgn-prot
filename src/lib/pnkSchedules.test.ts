/**
 * PNK Suguan schedule detection tests: the PNK schedule pool, the Single Week
 * and One Month windows, auto-detected occurrences, the default Mixed choir,
 * and the hand-entered per-schedule Pagsasanay date.
 */
import assert from 'node:assert/strict'
import test from 'node:test'

import {
  PNK_DEFAULT_SCHEDULES,
  pnkCoverageRange,
  pnkEventsFromSections,
  pnkScheduleOccurrences,
  pnkScheduleSections,
  pnkSchedules,
  scheduleClockTo24h,
} from './pnkSchedules.ts'
import {
  createEmptyDraft,
  saveBlockers,
  type SuguanDraft,
} from '../features/suguan-builder/builderState.ts'
import type { SuguanCoverage } from '../core/types/suguan.ts'
import type { WorshipScheduleCategories } from '../core/constants/worshipSchedules.ts'

test('the PNK schedule pool uses configured PNK rows and falls back to the two defaults', () => {
  const defaults = pnkSchedules()
  assert.deepEqual(
    defaults.map((s) => [s.label, s.scheduleDay, s.scheduleTime, s.weekday]),
    [
      ['PNK PASALAMAT', 'SABADO', '9:00 AM', 6],
      ['PNK LINGGO', 'LINGGO', '8:00 AM', 0],
    ],
  )

  const cloud: WorshipScheduleCategories = {
    midweek: [
      {
        id: 'aws-wed',
        scheduleDay: 'MIYERKULES',
        weekday: 3,
        scheduleTime: '7:00 PM',
        label: 'MIYERKULES, 7:00 PM',
        presetHint: '',
      },
    ],
    weekend: [
      {
        id: 'cloud-pnk-pasalamat',
        scheduleDay: 'SABADO',
        weekday: 6,
        scheduleTime: '9:00 AM',
        label: 'PNK PASALAMAT',
        presetHint: '',
      },
      {
        id: 'cloud-pnk-linggo',
        scheduleDay: 'LINGGO',
        weekday: 0,
        scheduleTime: '8:00 AM',
        label: 'PNK LINGGO',
        presetHint: '',
      },
      {
        id: 'aws-sun',
        scheduleDay: 'LINGGO',
        weekday: 0,
        scheduleTime: '10:00 AM',
        label: 'LINGGO, 10:00 AM',
        presetHint: '',
      },
    ],
  }
  assert.deepEqual(
    pnkSchedules(cloud).map((s) => s.label),
    ['PNK PASALAMAT', 'PNK LINGGO'],
  )
  assert.equal(PNK_DEFAULT_SCHEDULES.length, 2)
})

test('Single Week detects each PNK occurrence once in the seven days from the anchor', () => {
  // Thursday 2026-10-22 .. Wednesday 2026-10-28: one Sabado and one Linggo.
  assert.deepEqual(pnkCoverageRange('one-week', '2026-10-22'), {
    start: '2026-10-22',
    end: '2026-10-28',
  })
  assert.deepEqual(
    pnkScheduleOccurrences('one-week', '2026-10-22', PNK_DEFAULT_SCHEDULES).map(
      (o) => [o.schedule.label, o.date],
    ),
    [
      ['PNK PASALAMAT', '2026-10-24'],
      ['PNK LINGGO', '2026-10-25'],
    ],
  )
  assert.deepEqual(pnkScheduleOccurrences('one-week', '', PNK_DEFAULT_SCHEDULES), [])
})

test('One Month detects every PNK occurrence in the calendar month', () => {
  assert.deepEqual(pnkCoverageRange('one-month', '2026-10-15'), {
    start: '2026-10-01',
    end: '2026-10-31',
  })
  const october = pnkScheduleOccurrences(
    'one-month',
    '2026-10-15',
    PNK_DEFAULT_SCHEDULES,
  )
  assert.equal(october.length, 9, '5 Sabado + 4 Linggo in October 2026')
  assert.deepEqual(october[0], { schedule: PNK_DEFAULT_SCHEDULES[0], date: '2026-10-03' })
  assert.deepEqual(october[1], { schedule: PNK_DEFAULT_SCHEDULES[1], date: '2026-10-04' })
  // February 2026: 28 days, 4 Sabado + 4 Linggo.
  assert.equal(
    pnkScheduleOccurrences('one-month', '2026-02-10', PNK_DEFAULT_SCHEDULES).length,
    8,
  )
})

test('detected sections keep roster and hand-entered Pagsasanay date across anchor changes', () => {
  const weekA: SuguanCoverage = { template: 'one-week', startDate: '2026-10-22' }
  const first = pnkScheduleSections(weekA, [])
  assert.equal(first.length, 2)
  const edited = first.map((section, i) =>
    i === 0
      ? {
          ...section,
          pagsasanayDate: '2026-10-21',
          assignments: [
            {
              memberId: 'm1',
              memberName: 'Abiog, Sophia',
              voicePosition: 'soprano-2',
              assignedAt: '2026-10-20T00:00:00.000Z',
            },
          ],
        }
      : section,
  )
  // Move anchor one week: new dates, so the old roster does not leak.
  const next = pnkScheduleSections(
    { template: 'one-week', startDate: '2026-10-29' },
    edited,
  )
  assert.deepEqual(
    next.map((s) => s.scheduleDate),
    ['2026-10-31', '2026-11-01'],
  )
  assert.ok(next.every((s) => s.assignments.length === 0))
  assert.ok(next.every((s) => !s.pagsasanayDate))

  // Same occurrence re-detected (wider coverage): roster and date carry over.
  const month = pnkScheduleSections(
    { template: 'one-month', startDate: '2026-10-01' },
    edited,
  )
  const carried = month.find((s) => s.scheduleDate === '2026-10-24')
  assert.ok(carried)
  assert.equal(carried.pagsasanayDate, '2026-10-21')
  assert.equal(carried.assignments.length, 1)
  assert.equal(carried.id, edited[0].id)
})

test('schedule times convert to 24-hour clock and PNK events follow the sections', () => {
  assert.equal(scheduleClockTo24h('8:00 AM'), '08:00')
  assert.equal(scheduleClockTo24h('9:00 AM'), '09:00')
  assert.equal(scheduleClockTo24h('12:00 PM'), '12:00')
  assert.equal(scheduleClockTo24h('7:30 PM'), '19:30')
  assert.equal(scheduleClockTo24h(''), '')
  const sections = [
    {
      id: 's1',
      scheduleLabel: 'PNK LINGGO',
      scheduleDay: 'LINGGO',
      scheduleTime: '8:00 AM',
      scheduleDate: '2026-10-25',
      pagsasanayDate: '2026-10-24',
      assignments: [],
    },
  ]
  assert.deepEqual(
    pnkEventsFromSections(sections).map((e) => [e.type, e.date]),
    [
      ['pagsasanay', '2026-10-24'],
      ['pagtupad', '2026-10-25'],
    ],
  )
})

test('a new PNK draft defaults to Mixed Choir and Single Week coverage', () => {
  const draft = createEmptyDraft([], undefined, 'pagsamba', 'pnk')
  assert.equal(draft.choir, 'pnk')
  assert.equal(draft.group, 'mixed')
  assert.equal(draft.coverage?.template, 'one-week')
  assert.equal(draft.coverage?.startDate, '')
  const blockers = saveBlockers(draft)
  assert.ok(blockers.includes('Choose a coverage date.'))
  assert.ok(!blockers.includes('Choose a Pagsasanay date.'))
})

test('PNK save requires one Pagsasanay date per detected schedule', () => {
  const base = createEmptyDraft([], undefined, 'pagsamba', 'pnk')
  const sections = pnkScheduleSections(
    { template: 'one-week', startDate: '2026-10-22' },
    [],
  )
  const draft: SuguanDraft = {
    ...base,
    coverage: { template: 'one-week', startDate: '2026-10-22' },
    date: '2026-10-24',
    time: '09:00',
    schedules: sections,
    assignments: sections.flatMap((s) => s.assignments),
    destinadoName: 'Ernie T. Wabingga',
  }
  assert.ok(
    saveBlockers(draft).includes('Enter a Pagsasanay date for each schedule.'),
  )
  const roster = [
    {
      memberId: 'm1',
      memberName: 'Abiog, Sophia',
      voicePosition: 'soprano-2',
      assignedAt: '2026-10-20T00:00:00.000Z',
    },
  ]
  const dated = sections.map((s, i) => ({
    ...s,
    pagsasanayDate: i === 0 ? '2026-10-21' : '2026-10-22',
    assignments: i === 0 ? roster : s.assignments,
  }))
  const ready: SuguanDraft = {
    ...draft,
    schedules: dated,
    events: pnkEventsFromSections(dated),
    assignments: dated.flatMap((s) => s.assignments),
  }
  assert.deepEqual(saveBlockers(ready), [])
})
