import type { IsoDate, Session } from './types'

export type ImportedSource = 'tcx' | 'fit'

export interface ImportedLap {
  index: number
  distanceM: number
  durationSec: number
  avgHr?: number
  maxHr?: number
  calories?: number
  intensity?: string
  trigger?: string
}

/** Common shape for watch file imports (TCX / FIT). */
export interface ImportedActivity {
  source: ImportedSource
  /** Activity id or start time as text. */
  id: string
  sport: string
  startDate?: IsoDate
  startTime?: string
  distanceM: number
  durationSec: number
  avgHr?: number
  maxHr?: number
  calories?: number
  elevationGainM?: number
  pointCount: number
  laps: ImportedLap[]
}

/** Runners only: watch exports may also contain rides or swims. */
export function isRunningActivity(activity: ImportedActivity): boolean {
  return activity.sport.toLowerCase().includes('running')
}

/** Stable id used to dedupe repeated imports of the same watch file. */
export function importedActivityKey(activity: ImportedActivity): string {
  const stamp =
    activity.startTime ??
    `${activity.startDate ?? '?'}-${activity.distanceM}-${activity.durationSec}`
  return `${activity.source}:${stamp}`
}

/** Absolute tolerances for matching a manual/older record with no externalId. */
export const DUPLICATE_DISTANCE_M = 400
export const DUPLICATE_DURATION_SEC = 300

/** Already-imported sessions: exact externalId, or same date with similar totals. */
export function findImportedDuplicate(
  activity: ImportedActivity,
  sessions: Session[],
): Session | undefined {
  const key = importedActivityKey(activity)
  const exact = sessions.find((session) => session.externalId === key)
  if (exact) return exact
  return sessions.find(
    (session) =>
      session.date === activity.startDate &&
      session.distanceM != null &&
      Math.abs(session.distanceM - activity.distanceM) <= DUPLICATE_DISTANCE_M &&
      session.durationSec != null &&
      Math.abs(session.durationSec - activity.durationSec) <=
        DUPLICATE_DURATION_SEC,
  )
}
