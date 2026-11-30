import { Encoder, Profile } from '@garmin/fitsdk'
import { describe, expect, it } from 'vitest'
import { parseFit } from './fit'
import { isoFromDate } from './format'
import { isRunningActivity } from './imported'

function encodeFit(messages: [number, Record<string, unknown>][]): Uint8Array {
  const encoder = new Encoder()
  for (const [mesgNum, data] of messages) {
    encoder.onMesg(mesgNum, data as never)
  }
  return encoder.close()
}

const START = new Date('2026-11-02T12:00:00Z')
const at = (seconds: number) => new Date(START.getTime() + seconds * 1000)

function singleSessionFit() {
  return encodeFit([
    [
      Profile.MesgNum.FILE_ID,
      {
        type: 'activity',
        manufacturer: 'garmin',
        product: 1,
        serialNumber: 123,
        timeCreated: START,
      },
    ],
    [Profile.MesgNum.RECORD, { timestamp: at(0), distance: 0, heartRate: 130 }],
    [
      Profile.MesgNum.RECORD,
      { timestamp: at(120), distance: 400, heartRate: 150, altitude: 10 },
    ],
    [
      Profile.MesgNum.RECORD,
      { timestamp: at(240), distance: 800, heartRate: 160, altitude: 12 },
    ],
    [
      Profile.MesgNum.LAP,
      {
        timestamp: at(240),
        startTime: START,
        totalElapsedTime: 240,
        totalTimerTime: 240,
        totalDistance: 800,
        avgHeartRate: 150,
        maxHeartRate: 160,
        totalCalories: 50,
        intensity: 'active',
        lapTrigger: 'manual',
      },
    ],
    [
      Profile.MesgNum.SESSION,
      {
        timestamp: at(240),
        startTime: START,
        totalElapsedTime: 240,
        totalTimerTime: 240,
        totalDistance: 800,
        sport: 'running',
        avgHeartRate: 150,
        maxHeartRate: 160,
        totalCalories: 50,
        totalAscent: 8,
        firstLapIndex: 0,
        numLaps: 1,
      },
    ],
    [
      Profile.MesgNum.ACTIVITY,
      { timestamp: at(240), totalTimerTime: 240, numSessions: 1, type: 'manual' },
    ],
  ])
}

describe('FIT import', () => {
  it('reads session totals, HR, laps and elevation', async () => {
    const [activity] = await parseFit(singleSessionFit())
    expect(activity.source).toBe('fit')
    expect(activity.sport).toBe('running')
    expect(activity.distanceM).toBe(800)
    expect(activity.durationSec).toBe(240)
    expect(activity.avgHr).toBe(150)
    expect(activity.maxHr).toBe(160)
    expect(activity.calories).toBe(50)
    expect(activity.elevationGainM).toBe(8)
    expect(activity.pointCount).toBe(3)
    expect(activity.laps).toHaveLength(1)
    expect(activity.laps[0]).toMatchObject({
      distanceM: 800,
      durationSec: 240,
      avgHr: 150,
      trigger: 'manual',
    })
    expect(activity.startDate).toBe(
      isoFromDate(new Date('2026-11-02T12:00:00Z')),
    )
  })

  it('splits sessions and their laps, and lets non-running through', async () => {
    const start2 = new Date('2026-11-02T12:20:00Z')
    const at2 = (seconds: number) =>
      new Date(start2.getTime() + seconds * 1000)
    const file = encodeFit([
      [
        Profile.MesgNum.FILE_ID,
        {
          type: 'activity',
          manufacturer: 'garmin',
          product: 1,
          serialNumber: 123,
          timeCreated: START,
        },
      ],
      [Profile.MesgNum.RECORD, { timestamp: at(0), distance: 0, heartRate: 130 }],
      [
        Profile.MesgNum.RECORD,
        { timestamp: at(600), distance: 2000, heartRate: 155 },
      ],
      [Profile.MesgNum.RECORD, { timestamp: at2(0), distance: 0, heartRate: 110 }],
      [
        Profile.MesgNum.RECORD,
        { timestamp: at2(300), distance: 1000, heartRate: 120 },
      ],
      [
        Profile.MesgNum.LAP,
        {
          timestamp: at(600),
          startTime: START,
          totalElapsedTime: 600,
          totalTimerTime: 600,
          totalDistance: 2000,
        },
      ],
      [
        Profile.MesgNum.LAP,
        {
          timestamp: at2(300),
          startTime: start2,
          totalElapsedTime: 300,
          totalTimerTime: 300,
          totalDistance: 1000,
        },
      ],
      [
        Profile.MesgNum.SESSION,
        {
          timestamp: at(600),
          startTime: START,
          totalElapsedTime: 600,
          totalTimerTime: 600,
          totalDistance: 2000,
          sport: 'running',
          firstLapIndex: 0,
          numLaps: 1,
        },
      ],
      [
        Profile.MesgNum.SESSION,
        {
          timestamp: at2(300),
          startTime: start2,
          totalElapsedTime: 300,
          totalTimerTime: 300,
          totalDistance: 1000,
          sport: 'cycling',
          firstLapIndex: 1,
          numLaps: 1,
        },
      ],
      [
        Profile.MesgNum.ACTIVITY,
        { timestamp: at2(300), totalTimerTime: 900, numSessions: 2, type: 'manual' },
      ],
    ])

    const activities = await parseFit(file)
    expect(activities).toHaveLength(2)
    expect(activities[0].sport).toBe('running')
    expect(activities[0].distanceM).toBe(2000)
    expect(activities[0].pointCount).toBe(2)
    expect(activities[0].laps).toHaveLength(1)
    expect(activities[1].sport).toBe('cycling')
    expect(activities[1].distanceM).toBe(1000)
    expect(activities[1].pointCount).toBe(2)
    expect(activities.filter(isRunningActivity)).toHaveLength(1)
  })

  it('rejects non-FIT bytes and non-activity files', async () => {
    await expect(parseFit(new Uint8Array([1, 2, 3, 4]))).rejects.toThrow()
    const settings = encodeFit([
      [
        Profile.MesgNum.FILE_ID,
        {
          type: 'settings',
          manufacturer: 'garmin',
          product: 1,
          serialNumber: 123,
          timeCreated: START,
        },
      ],
    ])
    await expect(parseFit(settings)).rejects.toThrow('不是活动记录')
  })
})
