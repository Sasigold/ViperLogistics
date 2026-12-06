/**
 * סימן הרכב ליד עובד בלו״ז העבודה (0246, שלב 3).
 *
 * מופיע רק ליד איש צוות שהוא הנהג הקבוע של רכב מקושר לוייפר פליט, רק במשימה
 * של היום שעוד לא נגמרה, ורק למי שמחזיק `fleet.location_view`. לחיצה פותחת
 * את המיקום עכשיו — הוא נשאל מהצי רק אז, ולא בכל רענון של הלו״ז.
 *
 * הסימן יושב בתוך תא שהוא עצמו כפתור (לחיצה כפולה פותחת את הפאנל), ולכן
 * כל אירוע שלו נעצר כאן ולא מגיע לתא.
 */
import type { KeyboardEvent, SyntheticEvent } from 'react'
import { Link } from 'react-router'
import { Badge, Popover, Skeleton } from '../../components/ui'
import { Car, Clock, ExternalLink, ICON, MapPin, STROKE } from '../../components/ui/icons'
import { errorMessage } from '../../lib/errors'
import type { FleetLocationTarget } from '../../types/domain'
import {
  HIDDEN_LABELS,
  LIVE_STATE_COLORS,
  LIVE_STATE_LABELS,
  agoLabel,
  isNotConfigured,
  isStale,
  liveState,
  mapsLink,
} from './fleetLocation'
import { useFleetLive } from './fleetQueries'
import { formatPlate } from './vehicles'

const stop = (e: SyntheticEvent) => e.stopPropagation()

export function BoardVehicleMark({ vehicles, person }: { vehicles: FleetLocationTarget[]; person: string }) {
  if (vehicles.length === 0) return null
  const title = `הרכב של ${person} — מיקום עכשיו`
  return (
    <Popover
      className="inline-flex shrink-0"
      panelClassName="w-72"
      trigger={({ toggle, ...aria }) => (
        <span
          role="button"
          tabIndex={0}
          title={title}
          aria-label={title}
          {...aria}
          onClick={(e) => {
            e.stopPropagation()
            toggle()
          }}
          onDoubleClick={stop}
          onPointerDown={stop}
          onKeyDown={(e: KeyboardEvent) => {
            if (e.key !== 'Enter' && e.key !== ' ') return
            e.preventDefault()
            e.stopPropagation()
            toggle()
          }}
          className="inline-flex cursor-pointer items-center rounded text-primary-text hover:bg-hover focus-visible:outline-2 focus-visible:outline-primary"
        >
          <Car size="1em" strokeWidth={STROKE} aria-hidden />
        </span>
      )}
    >
      {() => (
        /* הפאנל בפורטל, אבל אירועי React עדיין מבעבעים דרך העץ אל התא */
        <div onClick={stop} onDoubleClick={stop} onKeyDown={stop} className="space-y-2 p-2 text-start">
          <VehicleLive vehicles={vehicles} />
        </div>
      )}
    </Popover>
  )
}

function VehicleLive({ vehicles }: { vehicles: FleetLocationTarget[] }) {
  const live = useFleetLive(vehicles.map((v) => v.vehicle_id))
  if (live.isLoading) return <Skeleton className="h-16 w-full" />
  if (live.error) {
    return (
      <p className="type-body-sm text-ink-secondary">
        {isNotConfigured(live.error) ? 'וייפר פליט עוד לא מחובר.' : errorMessage(live.error)}
      </p>
    )
  }
  return (
    <ul className="space-y-3">
      {vehicles.map((v) => {
        const now = live.data?.find((r) => r.vehicle_id === v.vehicle_id)
        const state = now ? liveState(now) : 'no_data'
        const pos = now?.position
        return (
          <li key={v.vehicle_id} className="space-y-1 type-body-sm">
            <div className="flex items-center gap-2">
              <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
                <span className="truncate font-semibold">{v.name}</span>
                {v.plate_number && (
                  <span className="shrink-0 text-ink-tertiary tabular" dir="ltr">
                    {formatPlate(v.plate_number)}
                  </span>
                )}
              </span>
              <Badge tone={LIVE_STATE_COLORS[state]} dot>
                {LIVE_STATE_LABELS[state]}
              </Badge>
            </div>
            {now?.hidden ? (
              <p className="text-ink-secondary">{HIDDEN_LABELS[now.hidden]}</p>
            ) : pos ? (
              <>
                <p className="flex items-start gap-1.5">
                  <MapPin size={ICON.sm} className="mt-0.5 shrink-0 text-ink-tertiary" />
                  <span>{pos.address || `${pos.latitude.toFixed(5)}, ${pos.longitude.toFixed(5)}`}</span>
                </p>
                <p className={`flex items-center gap-1.5 ${isStale(pos.fix_time) ? 'text-warning-text' : 'text-ink-secondary'}`}>
                  <Clock size={ICON.sm} className="shrink-0 text-ink-tertiary" />
                  דיווח אחרון {agoLabel(pos.fix_time)}
                  {pos.speed_kmh != null && pos.speed_kmh >= 1 && ` · ${Math.round(pos.speed_kmh)} קמ״ש`}
                </p>
              </>
            ) : (
              <p className="text-ink-secondary">אין מיקום מהמכשיר.</p>
            )}
            <div className="flex flex-wrap gap-x-3 pt-0.5">
              <Link to={`/vehicles/${v.vehicle_id}?tab=location`} className="text-primary-text hover:underline">
                מסלול ונסיעות
              </Link>
              {pos && !now?.hidden && (
                <a
                  href={mapsLink(pos.latitude, pos.longitude)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-primary-text hover:underline"
                >
                  פתיחה במפות
                  <ExternalLink size={ICON.xs} />
                </a>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
