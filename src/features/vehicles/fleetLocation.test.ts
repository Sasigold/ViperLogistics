import { describe, expect, it } from 'vitest'
import {
  agoLabel,
  dayRange,
  fmtDurationSeconds,
  fmtKm,
  isNotConfigured,
  isStale,
  liveState,
  tripPoints,
  tripsSummary,
} from './fleetLocation'
import type { FleetPosition, FleetRoutePoint } from '../../types/domain'

const NOW = Date.parse('2026-12-07T08:00:00Z')
const pos = (speed: number | null): FleetPosition => ({
  latitude: 32,
  longitude: 34.8,
  speed_kmh: speed,
  course: 0,
  address: null,
  fix_time: null,
  ignition: null,
  motion: null,
})

describe('liveState', () => {
  it('says why, before anything else', () => {
    expect(liveState({ hidden: 'private', position: null })).toBe('hidden')
    expect(liveState({ hidden: null, position: null })).toBe('no_data')
    expect(liveState({ hidden: null, position: pos(3) })).toBe('stopped')
    expect(liveState({ hidden: null, position: pos(null) })).toBe('stopped')
    expect(liveState({ hidden: null, position: pos(42) })).toBe('moving')
  })
})

describe('time', () => {
  it('knows a stale report', () => {
    expect(isStale(new Date(NOW - 5 * 60_000).toISOString(), NOW)).toBe(false)
    expect(isStale(new Date(NOW - 20 * 60_000).toISOString(), NOW)).toBe(true)
    expect(isStale(null, NOW)).toBe(true)
  })

  it('says how long ago', () => {
    expect(agoLabel(new Date(NOW - 20_000).toISOString(), NOW)).toBe('עכשיו')
    expect(agoLabel(new Date(NOW - 7 * 60_000).toISOString(), NOW)).toBe('לפני 7 דק׳')
    expect(agoLabel(new Date(NOW - 120 * 60_000).toISOString(), NOW)).toBe('לפני שעתיים')
    expect(agoLabel(new Date(NOW - 30 * 3600_000).toISOString(), NOW)).toBe('אתמול')
    expect(agoLabel(null, NOW)).toBe('—')
  })

  it('makes a whole local day', () => {
    const { from, to } = dayRange('2026-12-07')
    expect(Date.parse(to) - Date.parse(from)).toBe(24 * 3600_000)
    expect(new Date(from).getDate()).toBe(7)
    expect(new Date(from).getHours()).toBe(0)
  })
})

describe('trips', () => {
  const at = (min: number) => new Date(NOW + min * 60_000).toISOString()
  const points: FleetRoutePoint[] = [0, 10, 20, 30, 40].map((m) => ({
    latitude: 32,
    longitude: 34.8,
    speed_kmh: 30,
    fix_time: at(m),
  }))

  it('picks the points of one trip', () => {
    expect(tripPoints(points, { start_time: at(10), end_time: at(30) }).map((p) => p.fix_time)).toEqual([
      at(10),
      at(20),
      at(30),
    ])
    expect(tripPoints(points, { start_time: null, end_time: at(30) })).toEqual([])
  })

  it('sums the day', () => {
    const base = {
      start_time: null, end_time: null, max_speed_kmh: null, average_speed_kmh: null,
      start_address: null, end_address: null, start_latitude: null, start_longitude: null,
      end_latitude: null, end_longitude: null, hidden: null,
    }
    expect(
      tripsSummary([
        { ...base, distance_m: 5000, duration_s: 600 },
        { ...base, distance_m: 12500, duration_s: null },
      ]),
    ).toEqual({ count: 2, meters: 17500, seconds: 600 })
  })

  it('formats distance and time', () => {
    expect(fmtKm(5400)).toBe('5.4 ק״מ')
    expect(fmtKm(25_600)).toBe('26 ק״מ')
    expect(fmtKm(null)).toBe('—')
    expect(fmtDurationSeconds(1500)).toBe('25 דק׳')
    expect(fmtDurationSeconds(3600 + 5 * 60)).toBe('1:05 ש׳')
    expect(fmtDurationSeconds(7200)).toBe('2 ש׳')
  })
})

it('recognises "not connected"', () => {
  expect(isNotConfigured(new Error('וייפר פליט אינו מחובר'))).toBe(true)
  expect(isNotConfigured(new Error('המיקומים עוד לא הוגדרו בשרת של וייפר פליט'))).toBe(true)
  expect(isNotConfigured(new Error('אחר'))).toBe(false)
})
