import { describe, expect, it } from 'vitest'
import {
  actorHeader,
  departureResults,
  fleetApiBase,
  fleetErrorMessage,
  linkableVehicles,
  liveByVehicle,
  locationsPath,
  movementBatches,
  movementKey,
  movementPath,
  parseFleetRequest,
  type DepartureCheck,
  type FleetTarget,
} from './fleet'

const V1 = '11111111-1111-4111-8111-111111111111'
const V2 = '22222222-2222-4222-8222-222222222222'

describe('fleetApiBase', () => {
  it('accepts the host, the function or /v1', () => {
    expect(fleetApiBase('https://fleet.example.com')).toBe('https://fleet.example.com/functions/v1/public-api/v1')
    expect(fleetApiBase('https://fleet.example.com/functions/v1/public-api/')).toBe(
      'https://fleet.example.com/functions/v1/public-api/v1',
    )
    expect(fleetApiBase(' https://fleet.example.com/functions/v1/public-api/v1/ ')).toBe(
      'https://fleet.example.com/functions/v1/public-api/v1',
    )
    expect(fleetApiBase('fleet.example.com')).toBeNull()
  })
})

describe('parseFleetRequest', () => {
  it('reads each action', () => {
    expect(parseFleetRequest({ action: 'fleet_vehicles' })).toEqual({ action: 'fleet_vehicles' })
    expect(parseFleetRequest({ action: 'live' })).toEqual({ action: 'live', vehicleIds: null })
    expect(parseFleetRequest({ action: 'live', vehicle_ids: [V1, V1, V2] })).toEqual({
      action: 'live',
      vehicleIds: [V1, V2],
    })
    expect(
      parseFleetRequest({ action: 'trips', vehicle_id: V1, from: '2026-12-06T00:00:00+02:00', to: '2026-12-07' }),
    ).toEqual({ action: 'trips', vehicleId: V1, from: '2026-12-05T22:00:00.000Z', to: '2026-12-07T00:00:00.000Z' })
  })

  it('refuses what the fleet API would refuse, in Hebrew', () => {
    expect(parseFleetRequest({ action: 'live', vehicle_ids: ['x'] })).toHaveProperty('error')
    expect(parseFleetRequest({ action: 'route', vehicle_id: V1, from: '2026-12-07', to: '2026-12-06' })).toEqual({
      error: 'סוף הטווח לפני תחילתו',
    })
    expect(parseFleetRequest({ action: 'route', vehicle_id: V1, from: '2026-11-01', to: '2026-11-20' })).toHaveProperty(
      'error',
    )
    expect(parseFleetRequest({ action: 'route', vehicle_id: 'nope', from: '2026-12-06', to: '2026-12-07' })).toHaveProperty(
      'error',
    )
    expect(parseFleetRequest({ action: 'movement' })).toEqual({ error: 'פעולה לא מוכרת' })
  })
})

describe('the rest', () => {
  it('names the person for the view log, encoded', () => {
    expect(decodeURIComponent(actorHeader('דנה כהן'))).toBe('דנה כהן (ViperLogistics)')
    expect(decodeURIComponent(actorHeader(null))).toBe('משתמש (ViperLogistics)')
    expect(actorHeader('א'.repeat(300)).length).toBeGreaterThan(0)
    expect(decodeURIComponent(actorHeader('א'.repeat(300)))).toHaveLength(120)
  })

  it('builds the paths', () => {
    expect(locationsPath('live', [1, 2])).toBe('/locations/live?device_id=1%2C2')
    expect(locationsPath('trips', [7], { from: 'a', to: 'b' })).toBe('/locations/trips?device_id=7&from=a&to=b')
  })

  it('keys the live answer by our vehicles and keeps the privacy reason', () => {
    const targets: FleetTarget[] = [
      { vehicle_id: V1, fleet_device_id: 7, name: 'משאית', plate_number: '1', current_driver_id: null, current_driver_name: 'דנה' },
      { vehicle_id: V2, fleet_device_id: 8, name: 'טנדר', plate_number: '2', current_driver_id: null, current_driver_name: null },
    ]
    const out = liveByVehicle(targets, [
      { traccar_device_id: 7, status: 'online', last_update: 'x', hidden: 'private', position: null },
    ])
    expect(out[0]).toMatchObject({ vehicle_id: V1, hidden: 'private', status: 'online', current_driver_name: 'דנה' })
    expect(out[1]).toMatchObject({ vehicle_id: V2, status: 'unknown', position: null })
  })

  it('lists linkable fleet vehicles by plate', () => {
    expect(
      linkableVehicles([
        { traccar_device_id: 3, name: 'ב', plate_number: '22', status: 'active' },
        { traccar_device_id: null, name: 'בלי', plate_number: '00', status: null },
        { traccar_device_id: 1, name: 'א', plate_number: '11', status: null },
      ]).map((v) => v.traccar_device_id),
    ).toEqual([1, 3])
  })

  it('explains the fleet API errors', () => {
    expect(fleetErrorMessage(403)).toMatch(/הרשאת מיקומים/)
    expect(fleetErrorMessage(503, 'not_configured')).toMatch(/לא הוגדרו/)
    expect(fleetErrorMessage(500)).toMatch(/לא ענה/)
  })
})

describe('departure sweep (0247)', () => {
  const check = (over: Partial<DepartureCheck>): DepartureCheck => ({
    profile_id: 'p1',
    vehicle_id: 'v1',
    fleet_device_id: 1,
    shift_start: '2026-12-07T05:00:00.000Z',
    work_site: 'field',
    first_task_id: 't1',
    since: '2026-12-07T03:00:00.000Z',
    phase: 'first',
    ...over,
  })

  it('one question per "since", devices once, in batches of 50', () => {
    const checks = [
      check({ fleet_device_id: 3 }),
      check({ fleet_device_id: 1 }),
      check({ fleet_device_id: 1, profile_id: 'p2' }),
      check({ fleet_device_id: 2, since: '2026-12-07T02:00:00.000Z' }),
    ]
    expect(movementBatches(checks)).toEqual([
      { since: '2026-12-07T02:00:00.000Z', deviceIds: [2] },
      { since: '2026-12-07T03:00:00.000Z', deviceIds: [1, 3] },
    ])
    const many = Array.from({ length: 120 }, (_, i) => check({ fleet_device_id: i + 1 }))
    expect(movementBatches(many).map((b) => b.deviceIds.length)).toEqual([50, 50, 20])
  })

  it('builds the movement path', () => {
    expect(movementPath([1, 2], '2026-12-07T03:00:00.000Z', 300)).toBe(
      '/locations/movement?device_id=1%2C2&since=2026-12-07T03%3A00%3A00.000Z&min_meters=300',
    )
  })

  it('reports only checks that got an answer', () => {
    const a = check({ fleet_device_id: 1 })
    const b = check({ fleet_device_id: 2 })
    const answers = new Map([
      [
        movementKey(a.since, 1),
        { traccar_device_id: 1, moved: true, first_moved_at: '2026-12-07T04:40:00.000Z', reports_since: 9, last_report_at: null },
      ],
    ])
    const out = departureResults([a, b], answers)
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ fleet_device_id: 1, moved: true, reports_since: 9, phase: 'first' })
  })
})
