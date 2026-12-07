// The pure half of `fleet-locations` (0246): how a request from our screens becomes a question to
// viper fleet's public API, and how the answer comes back keyed by our vehicles. No Deno imports —
// vitest tests it (fleet.test.ts), as with viperflow.ts.
//
// viper fleet's API (repo traccar-web, `supabase/functions/public-api/locations.js`) answers by
// Traccar device ID and applies its own privacy rules: a hidden location comes back as
// `hidden: 'hours' | 'private'` with no position. We pass that through as is — the screen says why
// there is nothing to show — and never try to fill the gap.

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The vehicle list on the fleet side is short; this only bounds a runaway paging loop. */
export const MAX_FLEET_PAGES = 20
/** The fleet API's own limit for route and trips. */
export const MAX_RANGE_DAYS = 7

export type FleetAction = 'fleet_vehicles' | 'live' | 'route' | 'trips'

export type FleetRequest =
  | { action: 'fleet_vehicles' }
  | { action: 'live'; vehicleIds: string[] | null }
  | { action: 'route' | 'trips'; vehicleId: string; from: string; to: string }

/** What `fleet_location_targets` returns: the vehicles the caller may ask about. */
export interface FleetTarget {
  vehicle_id: string
  fleet_device_id: number
  name: string
  plate_number: string
  current_driver_id: string | null
  current_driver_name: string | null
}

/**
 * The secret may be the host, the function or `/v1` itself; the base is always `…/public-api/v1`.
 *   https://fleet.example.com                                → …/functions/v1/public-api/v1
 *   https://fleet.example.com/functions/v1/public-api        → …/v1
 *   https://fleet.example.com/functions/v1/public-api/v1/    → as is
 */
export function fleetApiBase(raw: string): string | null {
  const value = raw.trim().replace(/\/+$/, '')
  if (!/^https?:\/\/[^/]+/i.test(value)) return null
  if (/\/public-api\/v1$/.test(value)) return value
  if (/\/public-api$/.test(value)) return `${value}/v1`
  return `${value}/functions/v1/public-api/v1`
}

const isTime = (v: unknown): v is string =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) && !Number.isNaN(Date.parse(v))

/** The request body from the browser, checked; `{ error }` in Hebrew for the screen. */
export function parseFleetRequest(body: unknown): FleetRequest | { error: string } {
  const b = (body ?? {}) as Record<string, unknown>
  switch (b.action) {
    case 'fleet_vehicles':
      return { action: 'fleet_vehicles' }
    case 'live': {
      if (b.vehicle_ids == null) return { action: 'live', vehicleIds: null }
      if (!Array.isArray(b.vehicle_ids) || b.vehicle_ids.some((id) => typeof id !== 'string' || !UUID.test(id))) {
        return { error: 'מזהי רכב לא תקינים' }
      }
      if (b.vehicle_ids.length > 200) return { error: 'יותר מדי רכבים בבקשה אחת' }
      return { action: 'live', vehicleIds: [...new Set(b.vehicle_ids as string[])] }
    }
    case 'route':
    case 'trips': {
      const vehicleId = String(b.vehicle_id ?? '')
      if (!UUID.test(vehicleId)) return { error: 'מזהה רכב חסר' }
      if (!isTime(b.from) || !isTime(b.to)) return { error: 'חסר טווח זמן' }
      const from = Date.parse(b.from)
      const to = Date.parse(b.to)
      if (to <= from) return { error: 'סוף הטווח לפני תחילתו' }
      if (to - from > MAX_RANGE_DAYS * 86_400_000) return { error: `אפשר לבקש עד ${MAX_RANGE_DAYS} ימים` }
      return {
        action: b.action,
        vehicleId,
        from: new Date(from).toISOString(),
        to: new Date(to).toISOString(),
      }
    }
    default:
      return { error: 'פעולה לא מוכרת' }
  }
}

/**
 * Who looked, for viper fleet's view log: the person's name and where from. URL-encoded, because
 * a header cannot carry Hebrew; the API decodes it.
 */
export function actorHeader(fullName: string | null | undefined): string {
  const name = (fullName ?? '').trim() || 'משתמש'
  return encodeURIComponent(`${name} (ViperLogistics)`.slice(0, 120))
}

/** `/locations/live?device_id=1,2` and friends. */
export function locationsPath(
  name: 'live' | 'route' | 'trips',
  deviceIds: number[],
  range?: { from: string; to: string },
): string {
  const q = new URLSearchParams({ device_id: deviceIds.join(',') })
  if (range) {
    q.set('from', range.from)
    q.set('to', range.to)
  }
  return `/locations/${name}?${q.toString()}`
}

export interface FleetLivePosition {
  latitude: number
  longitude: number
  speed_kmh: number | null
  course: number | null
  address: string | null
  fix_time: string | null
  ignition: boolean | null
  motion: boolean | null
}

export interface FleetLiveRow {
  traccar_device_id: number
  status: string
  last_update: string | null
  hidden: 'hours' | 'private' | null
  position: FleetLivePosition | null
}

/** The live answer keyed by our vehicles, in the order of the targets. A vehicle the fleet did not
 *  answer for (its device is not visible to the read-only user) stays with status `unknown`. */
export function liveByVehicle(targets: FleetTarget[], rows: FleetLiveRow[]) {
  const byDevice = new Map(rows.map((r) => [r.traccar_device_id, r]))
  return targets.map((t) => {
    const row = byDevice.get(t.fleet_device_id)
    return {
      vehicle_id: t.vehicle_id,
      fleet_device_id: t.fleet_device_id,
      name: t.name,
      plate_number: t.plate_number,
      current_driver_id: t.current_driver_id,
      current_driver_name: t.current_driver_name,
      status: row?.status ?? 'unknown',
      last_update: row?.last_update ?? null,
      hidden: row?.hidden ?? null,
      position: row?.position ?? null,
    }
  })
}

export interface FleetVehicleRow {
  traccar_device_id: number | null
  name: string | null
  plate_number: string | null
  status: string | null
}

/** The fleet's vehicles that can be linked: those with a device, by plate. */
export function linkableVehicles(rows: FleetVehicleRow[]) {
  return rows
    .filter((r) => typeof r.traccar_device_id === 'number' && r.traccar_device_id > 0)
    .map((r) => ({
      traccar_device_id: r.traccar_device_id as number,
      name: r.name ?? null,
      plate_number: r.plate_number ?? null,
      status: r.status ?? null,
    }))
    .sort((a, b) => (a.plate_number ?? '').localeCompare(b.plate_number ?? '') || a.traccar_device_id - b.traccar_device_id)
}

/** The fleet API's error, in Hebrew for the screen. */
export function fleetErrorMessage(status: number, code?: string): string {
  if (status === 401) return 'מפתח ה-API של וייפר פליט אינו תקף'
  if (status === 403) return 'למפתח של וייפר פליט אין הרשאת מיקומים'
  if (status === 429) return 'וייפר פליט עמוס כרגע — נסו שוב בעוד דקה'
  if (status === 503 || code === 'not_configured') return 'המיקומים עוד לא הוגדרו בשרת של וייפר פליט'
  if (status === 404) return 'הרכב לא נמצא בוייפר פליט'
  return 'וייפר פליט לא ענה — נסו שוב'
}

/* ── בדיקת היציאה לפני משמרת (0247) ────────────────────────────────────────── */

/** וייפר פליט עונה על עד 50 מכשירים בשאלת תזוזה אחת. */
export const MAX_MOVEMENT_DEVICES = 50

/** שורה מ-`fleet_departure_due()`. הנהג: איש צוות או עובד קבלן (0248). */
export interface DepartureCheck {
  profile_id: string | null
  contractor_worker_id?: string | null
  vehicle_id: string
  fleet_device_id: number
  shift_start: string
  work_site: 'warehouse' | 'field'
  first_task_id: string | null
  since: string
  phase: 'first' | 'follow'
}

/** שורה מ-`/v1/locations/movement`. */
export interface FleetMovementRow {
  traccar_device_id: number
  moved: boolean
  first_moved_at: string | null
  reports_since: number
  last_report_at: string | null
}

export interface MovementBatch {
  since: string
  deviceIds: number[]
}

/**
 * השאלות לוייפר פליט: אחת לכל "מאז" (לכל משמרת יש נקודת ספירה משלה), עד 50
 * מכשירים בכל אחת. מכשיר שחוזר באותו "מאז" (נהג עם שתי משמרות צמודות) נשאל
 * פעם אחת.
 */
export function movementBatches(checks: DepartureCheck[], max = MAX_MOVEMENT_DEVICES): MovementBatch[] {
  const bySince = new Map<string, Set<number>>()
  for (const c of checks) {
    const set = bySince.get(c.since) ?? new Set<number>()
    set.add(c.fleet_device_id)
    bySince.set(c.since, set)
  }
  const out: MovementBatch[] = []
  for (const [since, set] of [...bySince.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const ids = [...set].sort((a, b) => a - b)
    for (let i = 0; i < ids.length; i += max) out.push({ since, deviceIds: ids.slice(i, i + max) })
  }
  return out
}

export function movementPath(deviceIds: number[], since: string, minMeters: number): string {
  const q = new URLSearchParams({
    device_id: deviceIds.join(','),
    since,
    min_meters: String(Math.round(minMeters)),
  })
  return `/locations/movement?${q.toString()}`
}

/** מפתח לתשובה: אותו מכשיר יכול להישאל בשני "מאז" שונים. */
export const movementKey = (since: string, deviceId: number) => `${since}|${deviceId}`

/**
 * מה נשלח ל-`fleet_departure_report`: כל בדיקה שיש לה תשובה. בדיקה שהשאלה
 * שלה נכשלה בדרך אינה נשלחת — הסריקה הבאה תשאל שוב (והמסד אינו רושם אותה
 * כ"לא זז").
 */
export function departureResults(checks: DepartureCheck[], answers: Map<string, FleetMovementRow>) {
  const out: Array<DepartureCheck & Omit<FleetMovementRow, 'traccar_device_id'>> = []
  for (const c of checks) {
    const a = answers.get(movementKey(c.since, c.fleet_device_id))
    if (!a) continue
    out.push({
      ...c,
      moved: !!a.moved,
      first_moved_at: a.first_moved_at ?? null,
      reports_since: Number.isFinite(a.reports_since) ? a.reports_since : 0,
      last_report_at: a.last_report_at ?? null,
    })
  }
  return out
}
