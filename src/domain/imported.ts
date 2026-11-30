import type { IsoDate } from './types'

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
