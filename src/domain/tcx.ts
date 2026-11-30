import { isoFromDate } from './format'
import type { IsoDate } from './types'

export interface TcxLap {
  index: number
  distanceM: number
  durationSec: number
  avgHr?: number
  maxHr?: number
  calories?: number
  intensity?: string
  trigger?: string
}

export interface TcxActivity {
  /** Activity/Id, usually the start time in UTC. */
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
  laps: TcxLap[]
}

interface TrackPoint {
  time?: number
  distanceM?: number
  hr?: number
  altitudeM?: number
  lat?: number
  lon?: number
}

/** Prefixed or default namespaces both expose the same localName. */
function elements(root: Element | Document, name: string): Element[] {
  return Array.from(root.getElementsByTagName('*')).filter(
    (el) => el.localName === name,
  )
}

function child(el: Element, name: string): Element | undefined {
  return Array.from(el.children).find((c) => c.localName === name)
}

function text(el: Element, name: string): string | undefined {
  const value = child(el, name)?.textContent?.trim()
  return value ? value : undefined
}

function num(el: Element, name: string): number | undefined {
  const value = Number(text(el, name))
  return Number.isFinite(value) ? value : undefined
}

function hrBpm(el: Element, name: string): number | undefined {
  const wrapper = child(el, name)
  if (!wrapper) return undefined
  const value = Number(text(wrapper, 'Value'))
  return Number.isFinite(value) && value > 0 ? Math.round(value) : undefined
}

function haversineM(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number },
): number {
  const R = 6371000
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const dLat = toRad(b.lat - a.lat)
  const dLon = toRad(b.lon - a.lon)
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

function parseTrackPoint(el: Element): TrackPoint {
  const timeText = text(el, 'Time')
  const time = timeText ? Date.parse(timeText) : NaN
  const position = child(el, 'Position')
  const lat = position ? Number(text(position, 'LatitudeDegrees')) : NaN
  const lon = position ? Number(text(position, 'LongitudeDegrees')) : NaN
  return {
    time: Number.isFinite(time) ? time : undefined,
    distanceM: num(el, 'DistanceMeters'),
    hr: hrBpm(el, 'HeartRateBpm'),
    altitudeM: num(el, 'AltitudeMeters'),
    lat: Number.isFinite(lat) ? lat : undefined,
    lon: Number.isFinite(lon) ? lon : undefined,
  }
}

function summarizeActivity(activity: Element): TcxActivity {
  const id = text(activity, 'Id') ?? ''
  const sport = activity.getAttribute('Sport') ?? ''
  const lapEls = Array.from(activity.children).filter((el) => el.localName === 'Lap')
  const points: TrackPoint[] = []
  for (const lap of lapEls) {
    const tracks = elements(lap, 'Trackpoint')
    for (const trackpoint of tracks) points.push(parseTrackPoint(trackpoint))
  }

  const laps: TcxLap[] = lapEls.map((lap, index) => ({
    index: index + 1,
    distanceM: Math.round(num(lap, 'DistanceMeters') ?? 0),
    durationSec: Math.round(num(lap, 'TotalTimeSeconds') ?? 0),
    avgHr: hrBpm(lap, 'AverageHeartRateBpm'),
    maxHr: hrBpm(lap, 'MaximumHeartRateBpm'),
    calories: num(lap, 'Calories'),
    intensity: text(lap, 'Intensity'),
    trigger: text(lap, 'TriggerMethod'),
  }))

  let distanceM = laps.reduce((sum, lap) => sum + lap.distanceM, 0)
  let durationSec = laps.reduce((sum, lap) => sum + lap.durationSec, 0)

  // Some exporters omit lap totals. Fall back to trackpoints.
  if (distanceM <= 0) {
    const lastDistance = points.filter((p) => p.distanceM != null).at(-1)?.distanceM
    if (lastDistance != null && lastDistance > 0) {
      distanceM = lastDistance
    } else {
      for (let i = 1; i < points.length; i += 1) {
        const a = points[i - 1]
        const b = points[i]
        if (a.lat != null && a.lon != null && b.lat != null && b.lon != null) {
          distanceM += haversineM(
            { lat: a.lat, lon: a.lon },
            { lat: b.lat, lon: b.lon },
          )
        }
      }
    }
  }
  if (durationSec <= 0) {
    const times = points.map((p) => p.time).filter((t): t is number => t != null)
    if (times.length >= 2) {
      durationSec = Math.round((times[times.length - 1] - times[0]) / 1000)
    }
  }

  let avgHr: number | undefined
  let hrWeight = 0
  let hrSum = 0
  for (const lap of laps) {
    if (lap.avgHr == null) continue
    const weight = lap.durationSec > 0 ? lap.durationSec : 1
    hrWeight += weight
    hrSum += lap.avgHr * weight
  }
  if (hrWeight > 0) avgHr = Math.round(hrSum / hrWeight)
  const pointHrs = points.map((p) => p.hr).filter((hr): hr is number => hr != null)
  if (avgHr == null && pointHrs.length > 0) {
    avgHr = Math.round(pointHrs.reduce((sum, hr) => sum + hr, 0) / pointHrs.length)
  }

  const lapMaxHr = laps
    .map((lap) => lap.maxHr)
    .filter((hr): hr is number => hr != null)
  const maxHr =
    lapMaxHr.length > 0
      ? Math.max(...lapMaxHr)
      : pointHrs.length > 0
        ? Math.max(...pointHrs)
        : undefined

  const calories = laps.reduce((sum, lap) => sum + (lap.calories ?? 0), 0)

  let elevationGainM = 0
  let previousAlt: number | undefined
  for (const point of points) {
    if (point.altitudeM == null) continue
    if (previousAlt != null && point.altitudeM > previousAlt) {
      elevationGainM += point.altitudeM - previousAlt
    }
    previousAlt = point.altitudeM
  }

  const idMs = id ? Date.parse(id) : NaN
  const startMs = Number.isFinite(idMs)
    ? idMs
    : points.find((p) => p.time != null)?.time
  const startDate =
    startMs != null && Number.isFinite(startMs)
      ? isoFromDate(new Date(startMs))
      : undefined

  return {
    id,
    sport,
    startDate,
    startTime:
      startMs != null && Number.isFinite(startMs)
        ? new Date(startMs).toISOString()
        : undefined,
    distanceM: Math.round(distanceM),
    durationSec: Math.round(durationSec),
    avgHr,
    maxHr,
    calories: calories > 0 ? Math.round(calories) : undefined,
    elevationGainM:
      elevationGainM > 0 ? Math.round(elevationGainM) : undefined,
    pointCount: points.length,
    laps,
  }
}

/** Parse a Garmin Training Center XML export into one or more activities. */
export function parseTcx(xml: string): TcxActivity[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length > 0) {
    throw new Error('TCX 解析失败：文件不是有效 XML')
  }
  const activities = elements(doc, 'Activity').map(summarizeActivity)
  if (activities.length === 0) {
    throw new Error('TCX 里没有活动记录')
  }
  return activities.sort((a, b) => (a.startTime ?? '').localeCompare(b.startTime ?? ''))
}

/** Runners only: Garmin exports may also contain rides or swims. */
export function isRunningActivity(activity: TcxActivity): boolean {
  return activity.sport.toLowerCase().includes('running')
}
