import { describe, expect, it } from 'vitest'
import {
  findImportedDuplicate,
  importedActivityKey,
  isRunningActivity,
  type ImportedActivity,
} from './imported'
import type { Session } from './types'

const activity = (patch: Partial<ImportedActivity> = {}): ImportedActivity => ({
  source: 'fit',
  id: '2026-11-10T10:20:00.000Z',
  sport: 'running',
  startDate: '2026-11-10',
  startTime: '2026-11-10T10:20:00.000Z',
  distanceM: 8000,
  durationSec: 2400,
  pointCount: 100,
  laps: [],
  ...patch,
})

const session = (patch: Partial<Session> = {}): Session => ({
  id: 's1',
  date: '2026-11-10',
  type: 'easy',
  distanceM: 8000,
  durationSec: 2400,
  source: 'manual',
  createdAt: '2026-11-10T11:00:00.000Z',
  updatedAt: '2026-11-10T11:00:00.000Z',
  ...patch,
})

describe('imported activity matching', () => {
  it('builds a stable key from start time', () => {
    expect(importedActivityKey(activity())).toBe(
      'fit:2026-11-10T10:20:00.000Z',
    )
    expect(importedActivityKey(activity({ startDate: '2026-11-11' }))).toBe(
      'fit:2026-11-10T10:20:00.000Z',
    )
  })

  it('falls back to totals when no start time exists', () => {
    expect(
      importedActivityKey(activity({ startTime: undefined })),
    ).toBe('fit:2026-11-10-8000-2400')
  })

  it('matches exact external ids even after the date was edited', () => {
    const existing = session({
      date: '2026-11-09',
      externalId: 'fit:2026-11-10T10:20:00.000Z',
    })
    expect(findImportedDuplicate(activity(), [existing])).toBe(existing)
  })

  it('matches same-day sessions with similar totals', () => {
    const existing = session({ distanceM: 8250, durationSec: 2550 })
    expect(findImportedDuplicate(activity(), [existing])).toBe(existing)
  })

  it('does not match different dates or clearly different totals', () => {
    expect(
      findImportedDuplicate(activity(), [session({ date: '2026-11-09' })]),
    ).toBeUndefined()
    expect(
      findImportedDuplicate(activity(), [session({ distanceM: 12000 })]),
    ).toBeUndefined()
  })

  it('recognizes running sports case-insensitively', () => {
    expect(isRunningActivity(activity({ sport: 'Running' }))).toBe(true)
    expect(isRunningActivity(activity({ sport: 'cycling' }))).toBe(false)
  })
})
