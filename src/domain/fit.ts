import { isoFromDate } from './format'
import type { ImportedActivity, ImportedLap } from './imported'

export interface FitActivity extends ImportedActivity {
  source: 'fit'
}

const FIT_EPOCH_MS = 631065600000

function num(value: unknown): number | undefined {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : undefined
}

function label(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim()) return value.trim()
  if (typeof value === 'number') return String(value)
  return undefined
}

function date(value: unknown): Date | undefined {
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value : undefined
  }
  if (typeof value === 'number') {
    return new Date(value * 1000 + FIT_EPOCH_MS)
  }
  if (typeof value === 'string') {
    const ms = Date.parse(value)
    return Number.isFinite(ms) ? new Date(ms) : undefined
  }
  return undefined
}

function dateMs(value: unknown): number | undefined {
  return date(value)?.getTime()
}

interface RecordPoint {
  timeMs?: number
  distanceM?: number
  hr?: number
  altitudeM?: number
}

/** Parse a Garmin .FIT activity file into one or more activities. */
export async function parseFit(
  data: ArrayBuffer | Uint8Array,
): Promise<FitActivity[]> {
  const { Decoder, Stream } = await import('@garmin/fitsdk')
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
  const stream = Stream.fromByteArray(bytes)
  const decoder = new Decoder(stream)
  if (!decoder.isFIT()) {
    throw new Error('FIT 解析失败：文件不是有效 FIT')
  }
  const { messages, errors } = decoder.read()
  const fileType = messages.fileIdMesgs?.[0]?.type
  if (typeof fileType === 'string' && fileType !== 'activity') {
    throw new Error(`这是 FIT「${fileType}」文件，不是活动记录`)
  }
  const sessions = messages.sessionMesgs ?? []
  if (sessions.length === 0) {
    const detail = errors[0]?.message
    throw new Error(detail ? `FIT 里没有活动会话：${detail}` : 'FIT 里没有活动会话')
  }

  const points: RecordPoint[] = (messages.recordMesgs ?? []).map((record) => ({
    timeMs: dateMs(record.timestamp),
    distanceM: num(record.distance),
    hr: num(record.heartRate),
    altitudeM: num(record.enhancedAltitude) ?? num(record.altitude),
  }))

  const laps: ImportedLap[] = (messages.lapMesgs ?? []).map((lap, index) => ({
    index: index + 1,
    distanceM: Math.round(num(lap.totalDistance) ?? 0),
    durationSec: Math.round(
      num(lap.totalTimerTime) ?? num(lap.totalElapsedTime) ?? 0,
    ),
    avgHr: num(lap.avgHeartRate),
    maxHr: num(lap.maxHeartRate),
    calories: num(lap.totalCalories),
    intensity: label(lap.intensity),
    trigger: label(lap.lapTrigger),
  }))

  const activities = sessions.map((session, index): FitActivity => {
    const start = date(session.startTime)
    const startTime = start?.toISOString()
    const elapsedSec = num(session.totalElapsedTime) ?? 0
    const startMs = start?.getTime()
    const endMs =
      startMs != null && elapsedSec > 0 ? startMs + elapsedSec * 1000 : undefined

    const inWindow = (timeMs: number | undefined): boolean => {
      if (sessions.length === 1) return true
      if (timeMs == null || startMs == null) return false
      return timeMs >= startMs && (endMs == null || timeMs <= endMs)
    }
    const sessionPoints = points.filter((point) => inWindow(point.timeMs))

    const firstLap = num(session.firstLapIndex)
    const numLaps = num(session.numLaps)
    const sessionLaps =
      firstLap != null && numLaps != null
        ? laps.slice(firstLap, firstLap + numLaps)
        : sessions.length === 1
          ? laps
          : laps.filter((_lap, lapIndex) => {
              const lapStart = dateMs(
                messages.lapMesgs?.[lapIndex]?.startTime,
              )
              if (lapStart == null || startMs == null) return false
              return lapStart >= startMs && (endMs == null || lapStart <= endMs)
            })

    let distanceM = num(session.totalDistance) ?? 0
    if (distanceM <= 0) {
      distanceM =
        sessionPoints.filter((point) => point.distanceM != null).at(-1)
          ?.distanceM ?? 0
    }

    let durationSec = num(session.totalTimerTime) ?? 0
    if (durationSec <= 0) durationSec = elapsedSec
    if (durationSec <= 0 && startMs != null && endMs != null) {
      durationSec = (endMs - startMs) / 1000
    }

    const pointHrs = sessionPoints
      .map((point) => point.hr)
      .filter((hr): hr is number => hr != null)
    const avgHr =
      num(session.avgHeartRate) ??
      (pointHrs.length > 0
        ? Math.round(
            pointHrs.reduce((sum, hr) => sum + hr, 0) / pointHrs.length,
          )
        : undefined)
    const recordMaxHr =
      pointHrs.length > 0 ? Math.max(...pointHrs) : undefined
    const maxHr = num(session.maxHeartRate) ?? recordMaxHr

    let elevationGainM = num(session.totalAscent)
    if (elevationGainM == null) {
      let gain = 0
      let previousAlt: number | undefined
      for (const point of sessionPoints) {
        if (point.altitudeM == null) continue
        if (previousAlt != null && point.altitudeM > previousAlt) {
          gain += point.altitudeM - previousAlt
        }
        previousAlt = point.altitudeM
      }
      elevationGainM = gain > 0 ? gain : undefined
    }

    const firstPointMs = sessionPoints.find(
      (point) => point.timeMs != null,
    )?.timeMs
    const fallbackStart =
      start ?? (firstPointMs != null ? new Date(firstPointMs) : undefined)

    return {
      source: 'fit',
      id: startTime ?? `fit-${index}`,
      sport: label(session.sport) ?? 'unknown',
      startDate: fallbackStart ? isoFromDate(fallbackStart) : undefined,
      startTime: startTime ?? fallbackStart?.toISOString(),
      distanceM: Math.round(distanceM),
      durationSec: Math.round(durationSec),
      avgHr: avgHr != null ? Math.round(avgHr) : undefined,
      maxHr: maxHr != null ? Math.round(maxHr) : undefined,
      calories: num(session.totalCalories) ?? undefined,
      elevationGainM:
        elevationGainM != null ? Math.round(elevationGainM) : undefined,
      pointCount: sessionPoints.length,
      laps: sessionLaps,
    }
  })

  return activities.sort((a, b) =>
    (a.startTime ?? '').localeCompare(b.startTime ?? ''),
  )
}
