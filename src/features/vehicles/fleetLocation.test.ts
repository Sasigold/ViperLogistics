import { describe, expect, it } from 'vitest'
import {
  agoLabel,
  dayRange,
  departureSettingsError,
  fmtDurationSeconds,
  fmtKm,
  isNotConfigured,
  isVehicleMarkTime,
  driverKey,
  isStale,
  liveState,
  tripPoints,
  tripsSummary,
  vehiclesByDriver,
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

describe('isVehicleMarkTime', () => {
  const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m)
  const row = (over: Partial<Parameters<typeof isVehicleMarkTime>[0]> = {}) => ({
    task_date: '2026-12-06',
    onsite_start_time: '08:00:00',
    warehouse_start_time: null,
    hours_count: 5,
    ...over,
  })
  it('from N hours before the start', () => {
    expect(isVehicleMarkTime(row(), at(6, 2, 59), 5)).toBe(false)
    expect(isVehicleMarkTime(row(), at(6, 3), 5)).toBe(true)
    expect(isVehicleMarkTime(row(), at(6, 5, 59), 2)).toBe(false)
  })
  it('until the task ends', () => {
    expect(isVehicleMarkTime(row(), at(6, 13), 5)).toBe(true)
    expect(isVehicleMarkTime(row(), at(6, 13, 1), 5)).toBe(false)
    expect(isVehicleMarkTime(row(), at(7, 7), 5)).toBe(false)
  })
  it('an early task shows the evening before', () => {
    expect(isVehicleMarkTime(row({ onsite_start_time: '02:00' }), at(5, 21), 5)).toBe(true)
    expect(isVehicleMarkTime(row({ onsite_start_time: '02:00' }), at(5, 20, 59), 5)).toBe(false)
  })
  it('a warehouse time after the field time is the evening before (0163)', () => {
    const r = row({ onsite_start_time: '03:00', warehouse_start_time: '22:00' })
    expect(isVehicleMarkTime(r, at(5, 17), 5)).toBe(true)
    expect(isVehicleMarkTime(r, at(5, 16, 59), 5)).toBe(false)
  })
  it('the later start counts for the end, and a task with no hours gets four', () => {
    expect(isVehicleMarkTime(row({ warehouse_start_time: '06:00', hours_count: null }), at(6, 11, 59))).toBe(true)
    expect(isVehicleMarkTime(row({ warehouse_start_time: '06:00', hours_count: null }), at(6, 12, 1))).toBe(false)
  })
  it('no time = open all its day', () => {
    expect(isVehicleMarkTime(row({ onsite_start_time: null }), at(6, 23, 30))).toBe(true)
    expect(isVehicleMarkTime(row({ onsite_start_time: null }), at(5, 23, 30))).toBe(false)
  })
})

describe('vehiclesByDriver', () => {
  it('groups by driver — staff or contractor worker — and skips vehicles without one', () => {
    const m = vehiclesByDriver([
      { current_driver_id: 'a', name: 'ב' },
      { current_driver_id: null, name: 'ג' },
      { current_driver_id: 'a', name: 'א' },
      { current_driver_id: null, current_contractor_worker_id: 'w', name: 'ד' },
    ])
    expect([...m.keys()].sort()).toEqual(['c:w', 'p:a'])
    expect(m.get('p:a')!.map((v) => v.name)).toEqual(['א', 'ב'])
    expect(m.get(driverKey({ contractorWorkerId: 'w' })!)!.map((v) => v.name)).toEqual(['ד'])
    expect(driverKey({})).toBeNull()
    expect(vehiclesByDriver(null).size).toBe(0)
  })
})

describe('departureSettingsError', () => {
  const ok = { minutes_before: 30, min_meters: 300, lookback_minutes: 120 }
  it('accepts the defaults', () => expect(departureSettingsError(ok)).toBeNull())
  it('mirrors the server ranges', () => {
    expect(departureSettingsError({ ...ok, minutes_before: 4 })).toMatch(/5 ל-180/)
    expect(departureSettingsError({ ...ok, min_meters: 49 })).toMatch(/מטר/)
    expect(departureSettingsError({ ...ok, lookback_minutes: 500 })).toMatch(/15 ל-480/)
    expect(departureSettingsError({ ...ok, minutes_before: 30.5 })).not.toBeNull()
  })
  it('the counting point is before the check', () => {
    expect(departureSettingsError({ ...ok, minutes_before: 60, lookback_minutes: 60 })).toMatch(/לפני רגע הבדיקה/)
    expect(departureSettingsError({ ...ok, minutes_before: 60, lookback_minutes: 65 })).toBeNull()
  })
  it('board hours 1..24', () => {
    expect(departureSettingsError({ ...ok, board_hours_before: 5 })).toBeNull()
    expect(departureSettingsError({ ...ok, board_hours_before: 0 })).toMatch(/24/)
    expect(departureSettingsError({ ...ok, board_hours_before: 25 })).toMatch(/24/)
  })
})
