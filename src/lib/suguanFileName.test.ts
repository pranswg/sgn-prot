import assert from 'node:assert/strict'
import test from 'node:test'

import type { Suguan } from '@/core/types/suguan'
import { suguanFileName } from './suguanUtils.ts'

const suguan: Suguan = {
  id: 'suguan-1',
  date: '',
  time: '19:00',
  serviceTypeId: 'Pagsamba',
  group: 'babae',
  events: [],
  schedules: [],
  voiceCapacities: {},
  assignments: [],
  dutyRoles: [],
  createdAt: '',
  updatedAt: '',
}

const STAMP = String.raw`\d{8}_\d{2}-\d{2}[AP]M`

test('a Choir Suguan filename names its coverage template', () => {
  assert.match(
    suguanFileName(
      {
        ...suguan,
        coverage: { template: 'midweek-2w', startDate: '2026-11-25' },
      },
      'pdf',
    ),
    new RegExp(`^Women Choir Suguan - Midweek - Pagsamba - ${STAMP}\\.pdf$`),
  )
  assert.match(
    suguanFileName(
      {
        ...suguan,
        coverage: { template: 'weekend-2w', startDate: '2026-11-28' },
      },
      'pdf',
    ),
    new RegExp(`^Women Choir Suguan - Weekend - Pagsamba - ${STAMP}\\.pdf$`),
  )
  assert.match(
    suguanFileName(
      {
        ...suguan,
        coverage: { template: 'one-week', startDate: '2026-11-23' },
      },
      'pdf',
    ),
    new RegExp(`^Women Choir Suguan - One Week - Pagsamba - ${STAMP}\\.pdf$`),
  )
})

test('a Suguan without coverage omits the coverage segment', () => {
  assert.match(
    suguanFileName(suguan, 'pdf'),
    new RegExp(`^Women Choir Suguan - Pagsamba - ${STAMP}\\.pdf$`),
  )
})

test('the group word still leads the Suguan filename', () => {
  assert.match(
    suguanFileName(
      {
        ...suguan,
        group: 'lalaki',
        coverage: { template: 'midweek-2w', startDate: '2026-11-25' },
      },
      'docx',
    ),
    new RegExp(`^Men Choir Suguan - Midweek - Pagsamba - ${STAMP}\\.docx$`),
  )
})