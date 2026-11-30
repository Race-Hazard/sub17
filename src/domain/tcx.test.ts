import { describe, expect, it } from 'vitest'
import { isoFromDate } from './format'
import { isRunningActivity, parseTcx } from './tcx'

const TCX = `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <Activities>
    <Activity Sport="Running">
      <Id>2026-11-02T12:00:00Z</Id>
      <Lap StartTime="2026-11-02T12:00:00Z">
        <TotalTimeSeconds>240</TotalTimeSeconds>
        <DistanceMeters>1000</DistanceMeters>
        <Calories>60</Calories>
        <AverageHeartRateBpm><Value>140</Value></AverageHeartRateBpm>
        <MaximumHeartRateBpm><Value>150</Value></MaximumHeartRateBpm>
        <Intensity>Active</Intensity>
        <TriggerMethod>Manual</TriggerMethod>
        <Track>
          <Trackpoint>
            <Time>2026-11-02T12:00:00Z</Time>
            <AltitudeMeters>10</AltitudeMeters>
            <DistanceMeters>0</DistanceMeters>
            <HeartRateBpm><Value>138</Value></HeartRateBpm>
          </Trackpoint>
          <Trackpoint>
            <Time>2026-11-02T12:02:00Z</Time>
            <AltitudeMeters>12</AltitudeMeters>
            <DistanceMeters>500</DistanceMeters>
            <HeartRateBpm><Value>142</Value></HeartRateBpm>
          </Trackpoint>
          <Trackpoint>
            <Time>2026-11-02T12:04:00Z</Time>
            <AltitudeMeters>11</AltitudeMeters>
            <DistanceMeters>1000</DistanceMeters>
            <HeartRateBpm><Value>145</Value></HeartRateBpm>
          </Trackpoint>
        </Track>
      </Lap>
      <Lap StartTime="2026-11-02T12:04:00Z">
        <TotalTimeSeconds>300</TotalTimeSeconds>
        <DistanceMeters>1000</DistanceMeters>
        <Calories>70</Calories>
        <AverageHeartRateBpm><Value>160</Value></AverageHeartRateBpm>
        <MaximumHeartRateBpm><Value>170</Value></MaximumHeartRateBpm>
        <Intensity>Active</Intensity>
        <TriggerMethod>Manual</TriggerMethod>
        <Track>
          <Trackpoint>
            <Time>2026-11-02T12:04:00Z</Time>
            <AltitudeMeters>14</AltitudeMeters>
            <DistanceMeters>1000</DistanceMeters>
            <HeartRateBpm><Value>158</Value></HeartRateBpm>
          </Trackpoint>
          <Trackpoint>
            <Time>2026-11-02T12:09:00Z</Time>
            <AltitudeMeters>13</AltitudeMeters>
            <DistanceMeters>2000</DistanceMeters>
            <HeartRateBpm><Value>162</Value></HeartRateBpm>
          </Trackpoint>
        </Track>
      </Lap>
    </Activity>
  </Activities>
</TrainingCenterDatabase>`

const NO_LAP_TOTALS = `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase>
  <Activities>
    <Activity Sport="Running">
      <Lap>
        <Track>
          <Trackpoint><Time>2026-11-03T01:00:00Z</Time><DistanceMeters>0</DistanceMeters></Trackpoint>
          <Trackpoint><Time>2026-11-03T01:02:00Z</Time><DistanceMeters>400</DistanceMeters></Trackpoint>
          <Trackpoint><Time>2026-11-03T01:04:00Z</Time><DistanceMeters>800</DistanceMeters></Trackpoint>
        </Track>
      </Lap>
    </Activity>
  </Activities>
</TrainingCenterDatabase>`

const PREFIXED_MULTI = `<?xml version="1.0" encoding="UTF-8"?>
<ns:TrainingCenterDatabase xmlns:ns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2">
  <ns:Activities>
    <ns:Activity Sport="Biking">
      <ns:Id>2026-11-01T08:00:00Z</ns:Id>
    </ns:Activity>
    <ns:Activity Sport="Running">
      <ns:Id>2026-11-02T08:00:00Z</ns:Id>
      <ns:Lap>
        <ns:TotalTimeSeconds>1800</ns:TotalTimeSeconds>
        <ns:DistanceMeters>6000</ns:DistanceMeters>
      </ns:Lap>
    </ns:Activity>
  </ns:Activities>
</ns:TrainingCenterDatabase>`

describe('TCX import', () => {
  it('sums laps and keeps HR, calories and elevation', () => {
    const [activity] = parseTcx(TCX)
    expect(activity.sport).toBe('Running')
    expect(activity.distanceM).toBe(2000)
    expect(activity.durationSec).toBe(540)
    expect(activity.pointCount).toBe(5)
    expect(activity.laps).toHaveLength(2)
    expect(activity.laps[0]).toMatchObject({
      distanceM: 1000,
      durationSec: 240,
      avgHr: 140,
      maxHr: 150,
      trigger: 'Manual',
    })
    // Duration-weighted lap HR: (140×240 + 160×300) / 540 ≈ 151.
    expect(activity.avgHr).toBe(151)
    expect(activity.maxHr).toBe(170)
    expect(activity.calories).toBe(130)
    expect(activity.elevationGainM).toBe(5)
    expect(activity.startDate).toBe(
      isoFromDate(new Date('2026-11-02T12:00:00Z')),
    )
  })

  it('falls back to trackpoints when lap totals are missing', () => {
    const [activity] = parseTcx(NO_LAP_TOTALS)
    expect(activity.distanceM).toBe(800)
    expect(activity.durationSec).toBe(240)
    expect(activity.pointCount).toBe(3)
  })

  it('handles namespaced files with multiple activities', () => {
    const activities = parseTcx(PREFIXED_MULTI)
    expect(activities).toHaveLength(2)
    expect(activities.map((a) => a.sport)).toEqual(['Biking', 'Running'])
    expect(activities[1].distanceM).toBe(6000)
    expect(activities.filter(isRunningActivity)).toHaveLength(1)
  })

  it('rejects malformed or empty files', () => {
    expect(() => parseTcx('<not-tcx>')).toThrow()
    expect(() => parseTcx('<TrainingCenterDatabase><Activities/></TrainingCenterDatabase>')).toThrow()
  })
})
