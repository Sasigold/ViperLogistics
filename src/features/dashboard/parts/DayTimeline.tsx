import { useEffect, useState } from 'react'
import { AvatarGroup, EmptyState, Tooltip, cx } from '../../../components/ui'
import { ICON, STROKE, Users } from '../../../components/ui/icons'
import { fmtTime } from '../../../lib/dates'
import { shortAddress } from '../../../lib/address'
import { NEUTRAL } from '../../../lib/colors'
import { useIsPhone } from '../../../lib/useMediaQuery'
import { useCrewVisibility } from '../../tasks/crewVisibility'
import { crewSize } from '../../tasks/crew'
import type { WorkBoardRow } from '../../../types/domain'

/**
 * The day on an hour axis: one row per task, so overlaps, gaps and a missing
 * hand are visible at a glance. Everything is derived from onsite_start_time /
 * hours_count and the crew already on the row — no new data.
 */

/** איפה המשימה עומדת עכשיו. נגזר מהשעה בלבד, וטיוטה — מהסטטוס. */
type Phase = 'done' | 'live' | 'next' | 'draft'

const PHASE_LABEL: Record<Phase, string> = { done: 'הסתיים', live: 'בביצוע', next: 'בהמשך', draft: 'טיוטה' }
const PHASE_CLS: Record<Phase, string> = {
  done: 'bg-inset text-ink-secondary',
  live: 'bg-primary text-on-primary',
  next: 'bg-primary-subtle text-primary-text',
  draft: 'border border-dashed border-line-strong bg-surface text-ink-secondary',
}

const hourOf = (time: string) => {
  const [h, m] = time.split(':').map(Number)
  return (h || 0) + (m || 0) / 60
}
const clock = (h: number) => `${String(Math.floor(h) % 24).padStart(2, '0')}:00`

function useNowHour() {
  const read = () => {
    const d = new Date()
    return d.getHours() + d.getMinutes() / 60
  }
  const [now, setNow] = useState(read)
  useEffect(() => {
    const t = setInterval(() => setNow(read()), 60_000)
    return () => clearInterval(t)
  }, [])
  return now
}

/* `onOpen` הוא אופציונלי: כרטיס המשימה סגור למי שאינו מנהל מערכת (0108),
   ובלעדיו השורה נשארת תצוגה ולא כפתור. */
export function DayTimeline({
  tasks,
  onOpen,
  day,
  today,
}: {
  tasks: WorkBoardRow[]
  onOpen?: (id: string) => void
  /** היום המוצג, והיום של הדשבורד — ISO */
  day: string
  today: string
}) {
  const timed = tasks.filter((t) => t.onsite_start_time)
  const untimed = tasks.filter((t) => !t.onsite_start_time)
  /* An hour axis needs horizontal room to mean anything: on a phone every bar
     collapses to a sliver and the ruler's labels collide. There the same tasks
     are simply listed in time order. */
  const isPhone = useIsPhone()
  /* אותה הכרעה של הלו״ז ושל דף האירוע: מי שהצוות נסגר לו בקונפיגורציה של
     הלקוח (0109) אינו רואה שמות גם כשהם ראשי תיבות על ציר הזמן. */
  const crew = useCrewVisibility()
  const now = useNowHour()
  const isToday = day === today

  if (tasks.length === 0)
    return <EmptyState compact art="check" title="אין משימות מתוזמנות ליום זה" description="לוח נקי — אין מה לתאם" />

  const rows = timed.map((t) => {
    const start = hourOf(t.onsite_start_time!)
    let end = t.onsite_end_time ? hourOf(t.onsite_end_time) : start + (t.hours_count ?? 2)
    // מסתיימת אחרי חצות
    if (end < start) end += 24
    const phase: Phase =
      t.status_code === 'draft'
        ? 'draft'
        : day < today || (isToday && end <= now)
          ? 'done'
          : isToday && start <= now
            ? 'live'
            : 'next'
    const team = crew.names
      ? [...(t.workers ?? []).map((w) => w.name), ...(t.drivers ?? []).map((d) => d.name)]
      : []
    return {
      t,
      start,
      end,
      phase,
      team,
      label: t.end_client_name || t.title || t.customer_name || t.task_type_name,
      hours: `${fmtTime(t.onsite_start_time)}${t.onsite_end_time ? `–${fmtTime(t.onsite_end_time)}` : ''}`,
      /* אותה ספירה של הלו״ז; רק למי שרואה גם את הצוות וגם את התקן */
      staffing:
        crew.names && crew.lead && crew.count && t.worker_count > 0 ? { have: crewSize(t), need: t.worker_count } : null,
    }
  })

  /* הציר נפרס על שעות היום בפועל ולא על 24, ותמיד כולל את "עכשיו" */
  const marks = [...rows.flatMap((r) => [r.start, Math.min(r.end, 24)]), ...(isToday ? [now] : [])]
  const from = Math.max(0, Math.floor(Math.min(...marks)) - 1)
  const to = Math.min(24, Math.max(from + 8, Math.ceil(Math.max(...marks)) + 1))
  const at = (h: number) => ((Math.min(Math.max(h, from), to) - from) / (to - from)) * 100
  const step = to - from > 14 ? 3 : 2
  const ticks = Array.from({ length: to - from + 1 }, (_, i) => from + i).filter((h) => (h - from) % step === 0 && h < to)
  const phases = (['done', 'live', 'next', 'draft'] as Phase[]).filter((p) => rows.some((r) => r.phase === p))
  const showStaff = rows.some((r) => r.staffing || r.team.length)
  const cols = showStaff ? 'grid-cols-[minmax(9rem,13rem)_1fr_7.5rem]' : 'grid-cols-[minmax(9rem,13rem)_1fr]'

  const staff = (r: (typeof rows)[number]) => {
    if (!r.staffing) return r.team.length > 0 ? <AvatarGroup names={r.team} max={3} size="xs" /> : null
    const short = r.staffing.have < r.staffing.need
    return (
      <>
        {r.team.length > 0 && <AvatarGroup names={r.team} max={2} size="xs" />}
        <span
          className={cx(
            'inline-flex shrink-0 items-center gap-1 rounded-sm px-1.5 py-0.5 type-caption font-semibold tabular',
            short ? 'bg-warning-subtle text-warning-text' : 'text-ink-secondary',
          )}
          aria-label={`שובצו ${r.staffing.have} מתוך ${r.staffing.need}`}
        >
          <Users size={ICON.xs} strokeWidth={STROKE} aria-hidden />
          <span dir="ltr">
            {r.staffing.have}/{r.staffing.need}
          </span>
        </span>
      </>
    )
  }

  return (
    <div className="space-y-3">
      {rows.length > 0 && isPhone && (
        <ul className="-mx-1">
          {rows.map((r) => (
            <li key={r.t.id} className="border-b border-line-subtle last:border-0">
              <button
                onClick={() => onOpen?.(r.t.id)}
                disabled={!onOpen}
                className="flex w-full items-center gap-2.5 rounded-lg px-1 py-2.5 text-start transition-colors hover:bg-hover disabled:cursor-default disabled:hover:bg-transparent"
              >
                <span
                  className={cx('shrink-0 rounded-sm px-2 py-1 type-caption font-semibold tabular', PHASE_CLS[r.phase])}
                  dir="ltr"
                >
                  {r.hours}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span
                      aria-hidden
                      className="size-2 shrink-0 rounded-[3px]"
                      style={{ background: r.t.customer_color ?? NEUTRAL }}
                    />
                    <span className="truncate type-body font-semibold">{r.label}</span>
                  </span>
                  <span className="block truncate type-caption text-ink-secondary">{r.t.task_type_name}</span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">{staff(r)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {rows.length > 0 && !isPhone && (
        <>
          <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 type-caption text-ink-secondary">
            {phases.map((p) => (
              <li key={p} className="flex items-center gap-1.5">
                <span className={cx('h-2.5 w-4 rounded-[3px]', PHASE_CLS[p])} aria-hidden />
                {PHASE_LABEL[p]}
              </li>
            ))}
          </ul>
          <div className="overflow-x-auto">
            <div className="relative min-w-[34rem]">
              <div className={cx('grid h-7 items-center border-b border-line-subtle', cols)}>
                <span />
                <span className="relative h-full">
                  {ticks.map((h) => (
                    <span
                      key={h}
                      className={cx(
                        'absolute top-0 translate-x-1/2 type-caption leading-7 tabular text-ink-tertiary ltr:-translate-x-1/2',
                        // השעה של עכשיו נכתבת במקומה
                        isToday && Math.abs(h - now) < (to - from) / 12 && 'invisible',
                      )}
                      style={{ insetInlineStart: `${at(h)}%` }}
                    >
                      {clock(h)}
                    </span>
                  ))}
                  {isToday && (
                    <span
                      className="absolute top-0.5 z-20 inline-flex h-6 translate-x-1/2 items-center gap-1.5 rounded-full bg-ink px-2 type-caption font-semibold tabular text-ink-inverse ltr:-translate-x-1/2"
                      style={{ insetInlineStart: `${at(now)}%` }}
                      title="השעה כעת"
                    >
                      <span className="size-1.5 rounded-full bg-frame-dot" aria-hidden />
                      {fmtTime(`${String(Math.floor(now)).padStart(2, '0')}:${String(Math.floor((now % 1) * 60)).padStart(2, '0')}`)}
                    </span>
                  )}
                </span>
                {showStaff && <span className="text-end type-caption text-ink-tertiary">צוות</span>}
              </div>

              <div className="relative max-h-[26rem] overflow-y-auto">
                {rows.map((r) => {
                  const start = at(r.start)
                  const width = Math.max(4, at(r.end) - start)
                  return (
                    <Tooltip
                      key={r.t.id}
                      content={
                        <span className="block space-y-0.5">
                          <span className="block font-bold">{r.label}</span>
                          <span className="block opacity-80">{r.t.task_type_name}</span>
                          <span className="block tabular opacity-80">
                            {fmtTime(r.t.onsite_start_time)}
                            {r.t.onsite_end_time && ` – ${fmtTime(r.t.onsite_end_time)}`}
                          </span>
                          {r.t.location_text && (
                            <span className="block opacity-70">{shortAddress(r.t.location_text)}</span>
                          )}
                        </span>
                      }
                    >
                      <button
                        onClick={() => onOpen?.(r.t.id)}
                        disabled={!onOpen}
                        className={cx(
                          'grid min-h-12 w-full items-center border-b border-line-subtle text-start transition-colors last:border-0 hover:bg-hover',
                          'focus-visible:outline-none focus-visible:focus-ring disabled:cursor-default disabled:hover:bg-transparent',
                          cols,
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-2 py-1.5 pe-3">
                          <span
                            className="size-2.5 shrink-0 rounded-[3px]"
                            style={{ background: r.t.customer_color ?? NEUTRAL }}
                            aria-hidden
                          />
                          <span className="min-w-0">
                            <span className="block truncate type-body font-semibold">{r.label}</span>
                            <span className="block truncate type-caption text-ink-secondary">
                              {r.t.task_type_name}
                              {r.t.location_text && ` · ${shortAddress(r.t.location_text)}`}
                            </span>
                          </span>
                        </span>
                        <span className="relative h-full">
                          <span
                            className={cx(
                              'absolute inset-y-0 z-10 my-auto flex h-[1.875rem] items-center whitespace-nowrap rounded-[7px] px-2 type-caption font-semibold tabular',
                              PHASE_CLS[r.phase],
                            )}
                            style={{ insetInlineStart: `${start}%`, width: `${Math.min(width, 100 - start)}%` }}
                          >
                            <span className="truncate" dir="ltr">
                              {r.hours}
                            </span>
                          </span>
                          {isToday && (
                            <span
                              aria-hidden
                              className="pointer-events-none absolute inset-y-0 w-0.5 translate-x-1/2 bg-ink ltr:-translate-x-1/2"
                              style={{ insetInlineStart: `${at(now)}%` }}
                            />
                          )}
                        </span>
                        {showStaff && <span className="flex items-center justify-end gap-1.5 ps-2">{staff(r)}</span>}
                      </button>
                    </Tooltip>
                  )
                })}
              </div>
            </div>
          </div>
        </>
      )}

      {untimed.length > 0 && (
        <div className="rounded-lg border border-dashed border-line p-2.5">
          <p className="mb-1.5 type-caption font-semibold text-ink-secondary">ללא שעה ({untimed.length})</p>
          <div className="flex flex-wrap gap-1.5">
            {untimed.map((t) => (
              <button
                key={t.id}
                onClick={() => onOpen?.(t.id)}
                disabled={!onOpen}
                className="inline-flex items-center gap-1.5 rounded-sm border border-line bg-surface px-2 py-1 type-caption transition-colors hover:bg-hover disabled:cursor-default disabled:hover:bg-surface"
              >
                <span className="size-2 rounded-[3px]" style={{ background: t.customer_color ?? NEUTRAL }} />
                {t.end_client_name || t.title || t.task_type_name}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
