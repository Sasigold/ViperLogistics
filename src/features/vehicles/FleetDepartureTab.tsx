/**
 * הגדרות → "התראת יציאה" (0247): X דקות לפני משמרת של עובד עם רכב מקושר
 * לוייפר פליט — אם הרכב עוד לא זז, מנהלי המערכת מקבלים התראה (באפליקציה
 * ובפוש), ואחר כך "יצא לדרך" כשהוא זז.
 *
 * הבדיקה עצמה רצה בשרת כל 5 דקות; כאן רק ההגדרות (‏`fleet.settings`) ומה
 * שקרה לאחרונה (מנהלים בלבד — RLS). הטווחים נאכפים בשרת, ונאמרים כאן לפני
 * השמירה מאותו מקור (`departureSettingsError`).
 */
import { useState } from 'react'
import { Badge, Button, Card, CardBody, CardHeader, EmptyState, ErrorState, Field, Input, Skeleton, Switch, useToast } from '../../components/ui'
import { BellRing, History, ICON, STROKE } from '../../components/ui/icons'
import { errorMessage } from '../../lib/errors'
import { fmtDate } from '../../lib/dates'
import { useAuth } from '../../state/auth'
import type { FleetDepartureCheck, FleetDepartureSettings } from '../../types/domain'
import { DEPARTURE_STATUS_COLORS, DEPARTURE_STATUS_LABELS, clockLabel, departureSettingsError } from './fleetLocation'
import { useFleetDepartureChecks, useFleetDepartureSettings, useSaveFleetDepartureSettings } from './fleetQueries'
import { formatPlate } from './vehicles'

export function FleetDepartureTab() {
  const { me } = useAuth()
  const settings = useFleetDepartureSettings()
  const isAdmin = !!me?.profile.is_admin

  return (
    <div className="max-w-3xl space-y-5">
      {settings.isLoading ? (
        <Skeleton className="h-64 w-full" />
      ) : settings.error ? (
        <ErrorState error={settings.error} onRetry={() => void settings.refetch()} />
      ) : (
        /* ‏key: טופס חדש כשההגדרות השמורות משתנות, בלי לסנכרן state ביד */
        <SettingsCard key={JSON.stringify(settings.data)} saved={settings.data!} />
      )}
      {isAdmin && <RecentChecksCard />}
    </div>
  )
}

function SettingsCard({ saved }: { saved: FleetDepartureSettings }) {
  const toast = useToast()
  const save = useSaveFleetDepartureSettings()
  const [draft, setDraft] = useState(saved)
  const problem = departureSettingsError(draft)
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved)
  const num = (k: 'minutes_before' | 'min_meters' | 'lookback_minutes') => ({
    type: 'number' as const,
    inputMode: 'numeric' as const,
    dir: 'ltr' as const,
    className: 'w-32',
    value: Number.isFinite(draft[k]) ? String(draft[k]) : '',
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      setDraft({ ...draft, [k]: e.target.value === '' ? NaN : Number(e.target.value) }),
  })

  const submit = () =>
    save.mutate(draft, {
      onSuccess: () => toast.success('ההגדרות נשמרו'),
      onError: (e) => toast.error(errorMessage(e)),
    })

  return (
    <Card>
      <CardHeader
        title="התראה כשהרכב לא יצא"
        subtitle="לפני משמרת של עובד שהוא הנהג הקבוע של רכב מקושר לוייפר פליט"
        icon={<BellRing size={ICON.md} strokeWidth={STROKE} />}
      />
      <CardBody className="space-y-5">
        <Switch
          checked={draft.enabled}
          onChange={(v) => setDraft({ ...draft, enabled: v })}
          label="לשלוח התראות"
          description="למנהלי המערכת, באפליקציה ובפוש. כשהרכב זז אחרי ההתראה — נשלח גם ״יצא לדרך״."
        />

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="כמה דקות לפני המשמרת" hint="ההתחלה לפי מה שמסומן לעובד: מחסן או שטח">
            <Input {...num('minutes_before')} min={5} max={180} />
          </Field>
          <Field label="מה נחשב ״זז״ (מטרים)" hint="מרחק מהמקום שבו הרכב עמד">
            <Input {...num('min_meters')} min={50} max={5000} step={50} />
          </Field>
          <Field label="מאיזו נקודה סופרים תזוזה (דקות)" hint="כמה דקות לפני תחילת המשמרת">
            <Input {...num('lookback_minutes')} min={15} max={480} step={15} />
          </Field>
        </div>

        <p className="rounded-xl bg-subtle px-3 py-2.5 type-body-sm text-ink-secondary">
          {problem ??
            `לדוגמה: משמרת ב-07:00 — בשעה ${minusLabel('07:00', draft.minutes_before)} בודקים אם הרכב זז לפחות ${draft.min_meters} מ׳ מאז ${minusLabel('07:00', draft.lookback_minutes)}. אם לא — נשלחת התראה.`}
        </p>

        <div className="flex items-center gap-3">
          <Button onClick={submit} disabled={!dirty || !!problem} loading={save.isPending}>
            שמירה
          </Button>
          {dirty && (
            <Button variant="ghost" onClick={() => setDraft(saved)} disabled={save.isPending}>
              ביטול השינויים
            </Button>
          )}
        </div>
      </CardBody>
    </Card>
  )
}

/** "07:00" פחות N דקות, להמחשה בלבד. */
function minusLabel(hhmm: string, minutes: number): string {
  const [h, m] = hhmm.split(':').map(Number)
  const total = (((h * 60 + m - minutes) % 1440) + 1440) % 1440
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

function RecentChecksCard() {
  const list = useFleetDepartureChecks()
  return (
    <Card>
      <CardHeader
        title="בדיקות אחרונות"
        subtitle="20 המשמרות האחרונות שנבדקו — לא נשמר מיקום, רק אם הרכב זז ומתי"
        icon={<History size={ICON.md} strokeWidth={STROKE} />}
      />
      <CardBody>
        {list.isLoading ? (
          <Skeleton className="h-24 w-full" />
        ) : list.error ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        ) : (list.data ?? []).length === 0 ? (
          <EmptyState compact text="עוד לא נבדקה אף משמרת" />
        ) : (
          <ul className="divide-y divide-line-subtle rounded-xl border border-line-subtle">
            {list.data!.map((c) => (
              <CheckRow key={c.id} check={c} />
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  )
}

function CheckRow({ check: c }: { check: FleetDepartureCheck }) {
  const car = c.vehicle
    ? [c.vehicle.name, c.vehicle.plate_number ? formatPlate(c.vehicle.plate_number) : null].filter(Boolean).join(' · ')
    : '—'
  return (
    <li className="space-y-0.5 px-3 py-2.5 type-body-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-semibold">{c.profile?.full_name ?? '—'}</span>
        <span className="tabular text-ink-secondary">
          {fmtDate(c.shift_start)} · <span dir="ltr">{clockLabel(c.shift_start)}</span>
          {c.work_site === 'warehouse' ? ' · מחסן' : ' · שטח'}
        </span>
        <Badge tone={DEPARTURE_STATUS_COLORS[c.status]} dot className="ms-auto">
          {DEPARTURE_STATUS_LABELS[c.status]}
        </Badge>
      </div>
      <p className="text-ink-tertiary">
        {car}
        {c.first_moved_at && <> · זז ב-<span dir="ltr">{clockLabel(c.first_moved_at)}</span></>}
        {!c.first_moved_at && c.status !== 'ok' && c.last_report_at && (
          <> · דיווח אחרון <span dir="ltr">{clockLabel(c.last_report_at)}</span></>
        )}
      </p>
    </li>
  )
}
