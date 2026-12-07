/**
 * מיקום מוייפר פליט (0246) — הלוגיקה הטהורה של המסכים.
 *
 * המיקומים לא נשמרים אצלנו: כל צפייה נשאלת חי דרך `fleet-locations`, וכללי
 * הפרטיות של הצי כבר הופעלו בדרך. כשאין מיקום, התשובה אומרת למה (`hidden`),
 * והמסך אומר את זה — לא מנחש ולא ממלא את הפער.
 */
import type { Tone } from '../../components/ui/primitives'
import type { FleetHiddenReason, FleetLiveVehicle, FleetRoutePoint, FleetTrip } from '../../types/domain'

export const HIDDEN_LABELS: Record<FleetHiddenReason, string> = {
  hours: 'מוסתר — מחוץ לשעות העבודה שהוגדרו בוייפר פליט',
  private: 'מוסתר — הנהג במצב פרטי',
}

/** מהירות שמתחתיה רכב נחשב עומד: רעש GPS ברכב חונה מגיע לכמה קמ״ש. */
export const MOVING_KMH = 5

/** אחרי כמה דקות בלי דיווח המיקום נחשב ישן. */
export const STALE_MINUTES = 15

export type LiveState = 'moving' | 'stopped' | 'hidden' | 'no_data'

export const LIVE_STATE_LABELS: Record<LiveState, string> = {
  moving: 'בנסיעה',
  stopped: 'עומד',
  hidden: 'מוסתר',
  no_data: 'אין נתונים',
}

export const LIVE_STATE_COLORS: Record<LiveState, Tone> = {
  moving: 'success',
  stopped: 'neutral',
  hidden: 'warning',
  no_data: 'error',
}

export function liveState(v: Pick<FleetLiveVehicle, 'hidden' | 'position'>): LiveState {
  if (v.hidden) return 'hidden'
  if (!v.position) return 'no_data'
  const speed = v.position.speed_kmh ?? 0
  return speed >= MOVING_KMH ? 'moving' : 'stopped'
}

/** האם הדיווח האחרון ישן מדי כדי לסמוך עליו כ"עכשיו". */
export function isStale(fixTime: string | null | undefined, now: number = Date.now()): boolean {
  if (!fixTime) return true
  const t = Date.parse(fixTime)
  return Number.isNaN(t) || now - t > STALE_MINUTES * 60_000
}

/** "לפני 3 דק׳" / "לפני שעתיים" / "לפני 2 ימים" — כמה זמן עבר מהדיווח. */
export function agoLabel(iso: string | null | undefined, now: number = Date.now()): string {
  if (!iso) return '—'
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return '—'
  const min = Math.max(0, Math.round((now - t) / 60_000))
  if (min < 1) return 'עכשיו'
  if (min < 60) return `לפני ${min} דק׳`
  const h = Math.round(min / 60)
  if (h < 24) return h === 1 ? 'לפני שעה' : h === 2 ? 'לפני שעתיים' : `לפני ${h} שעות`
  const d = Math.round(h / 24)
  return d === 1 ? 'אתמול' : `לפני ${d} ימים`
}

/** יום שלם בשעון המקומי של הדפדפן (ישראל), כטווח ISO לשאילתה. */
export function dayRange(day: string): { from: string; to: string } {
  const [y, m, d] = day.split('-').map(Number)
  const start = new Date(y, m - 1, d, 0, 0, 0, 0)
  const end = new Date(y, m - 1, d + 1, 0, 0, 0, 0)
  return { from: start.toISOString(), to: end.toISOString() }
}

export function fmtKm(meters: number | null | undefined): string {
  if (meters == null) return '—'
  const km = meters / 1000
  return km < 10 ? `${km.toFixed(1)} ק״מ` : `${Math.round(km)} ק״מ`
}

export function fmtDurationSeconds(seconds: number | null | undefined): string {
  if (seconds == null) return '—'
  const min = Math.round(seconds / 60)
  if (min < 60) return `${min} דק׳`
  const h = Math.floor(min / 60)
  const rest = min % 60
  return rest ? `${h}:${String(rest).padStart(2, '0')} ש׳` : `${h} ש׳`
}

/** נקודות המסלול שבתוך נסיעה אחת — כדי להדגיש אותה על המפה. */
export function tripPoints(points: FleetRoutePoint[], trip: Pick<FleetTrip, 'start_time' | 'end_time'>): FleetRoutePoint[] {
  if (!trip.start_time || !trip.end_time) return []
  const from = Date.parse(trip.start_time)
  const to = Date.parse(trip.end_time)
  return points.filter((p) => {
    const t = p.fix_time ? Date.parse(p.fix_time) : NaN
    return t >= from && t <= to
  })
}

/** סיכום יום: מספר נסיעות, מרחק כולל, זמן נהיגה. */
export function tripsSummary(trips: FleetTrip[]): { count: number; meters: number; seconds: number } {
  return trips.reduce(
    (acc, t) => ({
      count: acc.count + 1,
      meters: acc.meters + (t.distance_m ?? 0),
      seconds: acc.seconds + (t.duration_s ?? 0),
    }),
    { count: 0, meters: 0, seconds: 0 },
  )
}

/** קישור לניווט / מפה חיצונית לנקודה. */
export function mapsLink(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`
}

/** הודעת השרת כשהחיבור לוייפר פליט עוד לא הוגדר (סודות חסרים כאן או שם). */
export function isNotConfigured(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? '')
  return /אינו מחובר|לא הוגדרו/.test(msg)
}

/* ── הרכב בלו״ז העבודה ───────────────────────────────────────────────────── */

/** כמה שעות נחשבות משימה בלי משך, אחרי שעת ההתחלה. */
export const BOARD_DEFAULT_HOURS = 4

/** מכמה שעות לפני המשימה הסימן מופיע, כשההגדרה עוד לא נטענה (0248). */
export const BOARD_HOURS_BEFORE = 5

type BoardTimes = {
  task_date: string
  onsite_start_time: string | null
  warehouse_start_time: string | null
  hours_count: number | null
}

/**
 * האם להציג את סימן הרכב ליד העובד במשימה הזו (0246, 0248): מ-N שעות לפני
 * ההתחלה ועד שהמשימה נגמרת.
 *
 * ההתחלה = המוקדמת מבין מחסן/שטח; שעת מחסן שאחרי שעת השטח היא של הערב
 * שלפני (0163). הסוף = ההתחלה המאוחרת + משך המשימה (או 4 שעות כשאין משך).
 * משימה בלי שעה פתוחה כל היום שלה.
 */
export function isVehicleMarkTime(row: BoardTimes, now: Date = new Date(), hoursBefore: number = BOARD_HOURS_BEFORE): boolean {
  const [y, mo, d] = row.task_date.split('-').map(Number)
  if (!y || !mo || !d) return false
  const minutes = (t: string | null) => {
    const m = t ? /^(\d{1,2}):(\d{2})/.exec(t) : null
    return m ? Number(m[1]) * 60 + Number(m[2]) : null
  }
  const at = (dayOffset: number, mins: number) => new Date(y, mo - 1, d + dayOffset, 0, mins).getTime()
  const onsite = minutes(row.onsite_start_time)
  const wh = minutes(row.warehouse_start_time)
  const t = now.getTime()
  if (onsite == null && wh == null) return t >= at(0, 0) && t < at(1, 0)

  const starts: number[] = []
  if (onsite != null) starts.push(at(0, onsite))
  if (wh != null) starts.push(at(onsite != null && wh > onsite ? -1 : 0, wh))
  const hours = row.hours_count && row.hours_count > 0 ? row.hours_count : BOARD_DEFAULT_HOURS
  const end = Math.max(...starts) + hours * 3_600_000
  const from = Math.min(...starts) - Math.max(0, hoursBefore) * 3_600_000
  return t >= from && t <= end
}

/** מפתח הנהג: איש צוות (`p:`) או עובד קבלן (`c:`) — 0248. */
export function driverKey(d: { profileId?: string | null; contractorWorkerId?: string | null }): string | null {
  if (d.profileId) return `p:${d.profileId}`
  if (d.contractorWorkerId) return `c:${d.contractorWorkerId}`
  return null
}

/** הרכבים המקושרים לפי הנהג הקבוע שלהם (`driverKey` → רכבים). */
export function vehiclesByDriver<
  T extends { current_driver_id: string | null; current_contractor_worker_id?: string | null; name: string },
>(targets: T[] | null | undefined): Map<string, T[]> {
  const out = new Map<string, T[]>()
  for (const t of targets ?? []) {
    const key = driverKey({ profileId: t.current_driver_id, contractorWorkerId: t.current_contractor_worker_id })
    if (!key) continue
    const list = out.get(key) ?? []
    list.push(t)
    out.set(key, list)
  }
  for (const list of out.values()) list.sort((a, b) => a.name.localeCompare(b.name, 'he'))
  return out
}

/* ── התראת היציאה לפני משמרת (0247) ─────────────────────────────────────── */

export const DEPARTURE_DEFAULTS = {
  enabled: false,
  minutes_before: 30,
  min_meters: 300,
  lookback_minutes: 120,
  recipients: [] as string[],
  board_hours_before: BOARD_HOURS_BEFORE,
}

/** אותם טווחים ש-`fleet_departure_settings_save` אוכף — כדי לומר את זה לפני השמירה. */
export function departureSettingsError(s: {
  minutes_before: number
  min_meters: number
  lookback_minutes: number
  board_hours_before?: number
}): string | null {
  const whole = (n: number) => Number.isInteger(n)
  if (!whole(s.minutes_before) || s.minutes_before < 5 || s.minutes_before > 180)
    return 'כמה דקות לפני המשמרת: בין 5 ל-180'
  if (!whole(s.min_meters) || s.min_meters < 50 || s.min_meters > 5000) return 'מרחק התזוזה: בין 50 ל-5,000 מטר'
  if (!whole(s.lookback_minutes) || s.lookback_minutes < 15 || s.lookback_minutes > 480)
    return 'מאיזו נקודה סופרים תזוזה: בין 15 ל-480 דקות לפני המשמרת'
  if (s.lookback_minutes < s.minutes_before + 5)
    return 'הנקודה שממנה סופרים תזוזה צריכה להיות לפחות 5 דקות לפני רגע הבדיקה'
  if (
    s.board_hours_before !== undefined &&
    (!whole(s.board_hours_before) || s.board_hours_before < 1 || s.board_hours_before > 24)
  )
    return 'סימן הרכב בלו״ז: בין שעה ל-24 שעות לפני המשימה'
  return null
}

export const DEPARTURE_STATUS_LABELS: Record<'ok' | 'alerted' | 'moved_late' | 'never_moved', string> = {
  ok: 'יצא בזמן',
  alerted: 'לא יצא — נשלחה התראה',
  moved_late: 'יצא אחרי ההתראה',
  never_moved: 'לא יצא',
}

export const DEPARTURE_STATUS_COLORS: Record<keyof typeof DEPARTURE_STATUS_LABELS, Tone> = {
  ok: 'success',
  alerted: 'warning',
  moved_late: 'info',
  never_moved: 'error',
}

/** "07:30" בשעון של הדפדפן (ישראל). */
export function clockLabel(iso: string | null | undefined): string {
  if (!iso) return '—'
  const t = new Date(iso)
  return Number.isNaN(t.getTime()) ? '—' : t.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })
}
