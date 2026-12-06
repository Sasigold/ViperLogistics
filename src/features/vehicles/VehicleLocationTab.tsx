/**
 * לשונית "מיקום" ברכב (0246): איפה הוא עכשיו, ומה עשה ביום שבוחרים.
 *
 * הכול נקרא חי מוייפר פליט דרך `fleet-locations`; וייפר פליט מפעיל את כללי
 * הפרטיות שלו ורושם את הצפייה ביומן שלו עם השם של מי שצופה כאן. כשמשהו
 * מוסתר, המסך אומר למה — ולא מציג מקום.
 */
import { useMemo, useState } from 'react'
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  ErrorState,
  Input,
  Skeleton,
} from '../../components/ui'
import { Clock, ExternalLink, Gauge, ICON, MapPin, Navigation, RefreshCw, STROKE } from '../../components/ui/icons'
import { fmtDateTime, toISODate } from '../../lib/dates'
import type { FleetTrip, Vehicle } from '../../types/domain'
import { FleetMap, type FleetMapMarker } from './FleetMap'
import {
  HIDDEN_LABELS,
  LIVE_STATE_COLORS,
  LIVE_STATE_LABELS,
  agoLabel,
  dayRange,
  fmtDurationSeconds,
  fmtKm,
  isNotConfigured,
  isStale,
  liveState,
  mapsLink,
  tripPoints,
  tripsSummary,
} from './fleetLocation'
import { useFleetLive, useFleetRoute, useFleetTrips } from './fleetQueries'

const fmtClock = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }) : '—'

export function VehicleLocationTab({ vehicle }: { vehicle: Vehicle }) {
  const today = toISODate(new Date())
  const [day, setDay] = useState(today)
  const [selected, setSelected] = useState<number | null>(null)
  const range = useMemo(() => dayRange(day), [day])

  const live = useFleetLive([vehicle.id])
  const trips = useFleetTrips(vehicle.id, range)
  const route = useFleetRoute(vehicle.id, range)

  const now = live.data?.[0]
  const state = now ? liveState(now) : null

  // הסמן נבנה מחדש רק כשהמיקום זז — אחרת כל רענון של 30 שניות היה מזיז את המפה.
  const lat = now?.position?.latitude
  const lng = now?.position?.longitude
  const marker = useMemo<FleetMapMarker | null>(
    () =>
      lat != null && lng != null && day === today
        ? { lat, lng, label: vehicle.name, moving: state === 'moving' }
        : null,
    [lat, lng, day, today, vehicle.name, state],
  )
  // יציבים בין רינדורים: המפה מתמקדת מחדש בכל פעם שהם משתנים.
  const points = useMemo(() => route.data?.points ?? [], [route.data])
  const tripList = useMemo(() => trips.data?.trips ?? [], [trips.data])
  const highlight = useMemo(
    () => (selected != null && tripList[selected] ? tripPoints(points, tripList[selected]) : []),
    [selected, tripList, points],
  )
  const summary = tripsSummary(tripList)

  const notConnected = [live.error, trips.error, route.error].some((e) => e && isNotConfigured(e))
  if (notConnected) {
    return (
      <Card className="max-w-4xl">
        <CardBody>
          <EmptyState
            art="alert"
            title="וייפר פליט עוד לא מחובר"
            description="החיבור למיקומים מחכה להגדרה בשרת: מפתח API של וייפר פליט עם הרשאת מיקומים. ברגע שיוגדר, המיקום יופיע כאן."
          />
        </CardBody>
      </Card>
    )
  }

  return (
    <div className="max-w-5xl space-y-4">
      {/* ── עכשיו ── */}
      <Card>
        <CardHeader
          title="עכשיו"
          icon={<Navigation size={ICON.md} strokeWidth={STROKE} />}
          actions={
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void live.refetch()}
              loading={live.isFetching}
            >
              {!live.isFetching && <RefreshCw size={ICON.sm} aria-hidden />}
              רענון
            </Button>
          }
        />
        <CardBody>
          {live.isLoading ? (
            <Skeleton className="h-10 w-full" />
          ) : live.error ? (
            <ErrorState error={live.error} onRetry={() => void live.refetch()} />
          ) : !now ? (
            <p className="type-body text-ink-secondary">וייפר פליט לא החזיר את הרכב. בדקו שהוא עדיין קיים שם.</p>
          ) : (
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 type-body">
              {state && <Badge tone={LIVE_STATE_COLORS[state]} dot>{LIVE_STATE_LABELS[state]}</Badge>}
              {now.hidden ? (
                <span className="text-ink-secondary">{HIDDEN_LABELS[now.hidden]}</span>
              ) : now.position ? (
                <>
                  <span className="flex items-center gap-1.5">
                    <MapPin size={ICON.sm} className="text-ink-tertiary" />
                    {now.position.address || `${now.position.latitude.toFixed(5)}, ${now.position.longitude.toFixed(5)}`}
                  </span>
                  {now.position.speed_kmh != null && (
                    <span className="flex items-center gap-1.5 tabular">
                      <Gauge size={ICON.sm} className="text-ink-tertiary" />
                      {Math.round(now.position.speed_kmh)} קמ״ש
                    </span>
                  )}
                  <span
                    className={`flex items-center gap-1.5 ${isStale(now.position.fix_time) ? 'text-warning-text' : ''}`}
                    title={fmtDateTime(now.position.fix_time)}
                  >
                    <Clock size={ICON.sm} className="text-ink-tertiary" />
                    דיווח אחרון {agoLabel(now.position.fix_time)}
                  </span>
                  <a
                    className="flex items-center gap-1 text-primary-text hover:underline"
                    href={mapsLink(now.position.latitude, now.position.longitude)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    פתיחה במפות
                    <ExternalLink size={ICON.xs} />
                  </a>
                </>
              ) : (
                <span className="text-ink-secondary">המכשיר עוד לא דיווח מיקום.</span>
              )}
              {now.current_driver_name && <span className="text-ink-secondary">נהג קבוע: {now.current_driver_name}</span>}
            </div>
          )}
        </CardBody>
      </Card>

      {/* ── מפה + יום ── */}
      <Card>
        <CardHeader
          title="מסלול ונסיעות"
          icon={<MapPin size={ICON.md} strokeWidth={STROKE} />}
          actions={
            <Input
              type="date"
              dir="ltr"
              className="w-40"
              value={day}
              max={today}
              onChange={(e) => {
                if (!e.target.value) return
                setDay(e.target.value)
                setSelected(null)
              }}
              aria-label="יום"
            />
          }
        />
        <CardBody className="space-y-3">
          <FleetMap marker={marker} route={points} highlight={highlight} />
          {(route.data?.hidden_points ?? 0) > 0 && (
            <p className="type-caption text-ink-secondary">
              חלק מהמסלול מוסתר לפי כללי הפרטיות של וייפר פליט ({fmtKm(route.data?.hidden_distance_m)} לא מוצגים).
            </p>
          )}
          {!!route.error && !isNotConfigured(route.error) && (
            <ErrorState error={route.error} onRetry={() => void route.refetch()} />
          )}

          {trips.isLoading ? (
            <Skeleton className="h-24 w-full" />
          ) : trips.error ? (
            <ErrorState error={trips.error} onRetry={() => void trips.refetch()} />
          ) : tripList.length === 0 ? (
            <EmptyState compact text="אין נסיעות ביום הזה" />
          ) : (
            <>
              <p className="type-body-sm text-ink-secondary">
                {summary.count} נסיעות · {fmtKm(summary.meters)} · {fmtDurationSeconds(summary.seconds)} נהיגה
              </p>
              <ul className="divide-y divide-line-subtle rounded-xl border border-line-subtle">
                {tripList.map((t, i) => (
                  <TripRow
                    key={`${t.start_time}-${i}`}
                    trip={t}
                    active={selected === i}
                    onClick={() => setSelected(selected === i ? null : i)}
                  />
                ))}
              </ul>
            </>
          )}
        </CardBody>
      </Card>
    </div>
  )
}

function TripRow({ trip: t, active, onClick }: { trip: FleetTrip; active: boolean; onClick: () => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        aria-pressed={active}
        className={`block w-full space-y-0.5 px-3 py-2.5 text-start type-body-sm transition-colors hover:bg-subtle ${active ? 'bg-primary-subtle' : ''}`}
      >
        <span className="flex flex-wrap items-center gap-x-4 gap-y-0.5">
          <span className="tabular font-semibold" dir="ltr">
            {fmtClock(t.start_time)}–{fmtClock(t.end_time)}
          </span>
          <span className="tabular text-ink-secondary">{fmtKm(t.distance_m)}</span>
          <span className="tabular text-ink-secondary">{fmtDurationSeconds(t.duration_s)}</span>
          {t.max_speed_kmh != null && (
            <span className="tabular text-ink-tertiary">עד {Math.round(t.max_speed_kmh)} קמ״ש</span>
          )}
        </span>
        <span className="block text-ink-secondary">
          {t.hidden ? HIDDEN_LABELS[t.hidden] : `${t.start_address || '—'} ← ${t.end_address || '—'}`}
        </span>
      </button>
    </li>
  )
}
