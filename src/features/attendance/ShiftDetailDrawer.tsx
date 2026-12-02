/**
 * ממה מורכבת המשמרת.
 *
 * המסך היחיד שמתרגם את task_ids לרצף שאפשר לקרוא: מה קודם, מה אחר כך, ומתי
 * כל דבר קורה. הוא משרת גם את לוח המנהל וגם את הלוח האישי בלי הסתעפות —
 * ההרשאה מוכרעת ב-RPC, וענף ה"עצמי" שלו דורש בדיוק את המפתח שהמסך האישי
 * כבר מגודר עליו.
 *
 * **לעובד נכתבות שעות; משכים הם של מי שמתכנן.** ‏"המתנה 1:30" ו"נסיעה חזרה
 * 0:45" הם מספרים שמנהל משבץ לפיהם, ולעובד שקורא את היום שלו הם ענו על שאלה
 * שלא שאל — ובעיקר נקראו כמו הבטחה על שכר. בלוח האישי אותם שני מקומות אומרים
 * עכשיו **מתי**: הגעה למחסן, תחילת העבודה בשטח, סיום העבודה והיציאה חזרה,
 * וסיום המשמרת. הנתונים לא השתנו — שעת הסיום כללה מאז ומתמיד את הנסיעה
 * (0079), והמסך רק מפריד אותה לשתי שעות במקום לשעה ולמשך.
 */
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import {
  AlertTriangle,
  ChevronRight,
  Clock,
  ExternalLink,
  ICON,
  MapPin,
  Navigation,
  Package,
  STROKE,
  Timer,
  Truck,
  User,
  Users,
} from '../../components/ui/icons'
import { Badge, Button, Drawer, ErrorState, LocationText, Skeleton, cx } from '../../components/ui'
import { useAuth } from '../../state/auth'
import { PERM } from '../../lib/permissions'
import { chipPaint } from '../../lib/colors'
import { errorMessage } from '../../lib/errors'
import { navLinks } from '../../lib/navLinks'

const NAV_BTN =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-line bg-surface px-3 type-button text-ink shadow-xs transition-colors hover:bg-hover active:scale-[.98]'
import { useShiftTasks } from './attendanceQueries'
import { useTaskViperflowLink } from '../tasks/viperflowTaskLinkQueries'
import { ViperflowTaskLinkButton } from '../tasks/ViperflowTaskLinkButton'
import {
  ASSIGNMENT_ROLE_LABELS,
  WORK_SITE_LABELS,
  fmtDayLabel,
  fmtDuration,
  fmtShiftRange,
  fmtWorkEnd,
} from './shiftFormat'
import type { ShiftGroupMember } from './shiftBoard'
import type { PlannedShift, ShiftTaskRow, StaffRole } from '../../types/domain'

const NEUTRAL = '#64748b'

const hhmm = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', hour12: false }) : ''

/**
 * כל משאיות המשימה, ולא רק אחת: משימה יכולה להיות משובצת ליותר ממשאית אחת
 * (0035), ומי שקורא את המשמרת צריך לראות את כולן. `truck_list` הוא המקור;
 * `truck_name` הוא הנפילה חזרה לטקסט חופשי כשאין משאיות מהמאגר.
 */
const truckNames = (t: Pick<ShiftTaskRow, 'truck_list' | 'truck_name'>): string | null =>
  t.truck_list && t.truck_list.length > 0
    ? t.truck_list.map((tr) => tr.name).join(', ')
    : t.truck_name

/** כל התפקידים של העובד במשימה: "נהג + עובד" (0094). */
const roleLabel = (roles: StaffRole[] | null | undefined): string | null =>
  roles && roles.length > 0 ? roles.map((r) => ASSIGNMENT_ROLE_LABELS[r]).join(' + ') : null

/** מאיפה הגיע מי שעובד לצידך במשימה, כשזה לא הצוות הפנימי (0201). */
const CREW_KIND_LABELS = { contractor: 'קבלן', customer: 'לקוח' } as const

export function ShiftDetailDrawer({
  shift,
  employeeName,
  team,
  onClose,
}: {
  shift: PlannedShift | null
  /** שם העובד. נשאר ריק בלוח האישי, שבו "המשמרת שלי" מדויק יותר. */
  employeeName?: string | null
  /**
   * כל מי שעובד במשמרת, כשהיא נפתחה מצ׳יפ מקובץ בציר השעות. הרצף שמתחתיו
   * זהה לכולם — אותן משימות — ולכן ההבדל היחיד ששווה להראות כאן הוא מי מהם
   * מתחיל במחסן.
   */
  team?: ShiftGroupMember[]
  onClose: () => void
}) {
  const { data, isLoading, error } = useShiftTasks(shift?.profile_id ?? null, shift?.task_ids ?? null)
  /**
   * המשימה שנפתחה מתוך הרצף. פאנל בתוך אותה מגירה ולא מגירה שנייה מעליה:
   * שתי שכבות עם מלכודת פוקוס משלהן נלחמות על Tab ועל Escape, ובטלפון
   * השנייה מכסה את הראשונה ממילא. החזרה היא כפתור, והכותרת אומרת איפה אנחנו.
   */
  const [openTaskId, setOpenTaskId] = useState<string | null>(null)
  /* משמרת אחרת היא רצף אחר — משימה שנבחרה בקודמת אינה בו */
  const shiftKey = shift ? `${shift.profile_id}:${shift.work_date}:${shift.seq}` : null
  useEffect(() => setOpenTaskId(null), [shiftKey])

  if (!shift) return null

  const tasks = data?.tasks ?? []
  const totals = data?.totals
  // הכותרת נשענת על השורה שנלחצה כדי להצטייר מיד, ומתיישבת מול השרת כשהוא חוזר
  const startsAtWarehouse = (data?.shift.work_site ?? shift.work_site) === 'warehouse'
  const warehouseName = data?.shift.warehouse_name ?? shift.warehouse_name
  /* לאן חוזרים בסוף, ולא מאיפה יצאו בבוקר: אלה שתי שאלות שיכולות להיענות
     אחרת באותה משמרת (0166). נופל למחסן היציאה כשאין לסיום מחסן משלו. */
  const endWarehouse =
    data?.shift.end_warehouse_name ?? shift.end_warehouse_name ?? warehouseName
  const travel = totals?.travel_hours ?? shift.travel_hours ?? 0
  /* שעות שנספרו פעם אחת אף שהן כתובות פעמיים: משימות שהזמנים שלהן חופפים */
  const overlap = totals?.overlap_hours ?? 0
  const selected = tasks.find((t) => t.task_id === openTaskId) ?? null
  /**
   * מי קורא. הלוח האישי פותח את המגירה בלי שם — "המשמרת שלי" מדויק יותר —
   * ולוח המשמרות תמיד עם שם. זו ההבחנה שקובעת אם מוצגים משכים או שעות.
   */
  const managerView = employeeName != null
  /* ‏0094: בלו״ז האישי, עובד שמגיע לשטח אינו רואה את זמן ההגעה למחסן — אלא אם
     הוא ראש צוות. למנהל שצופה בעובד (employeeName קיים) מוצג הכול. */
  const iAmTeamLead = tasks.some((t) => (t.my_role ?? []).includes('team_lead'))
  const showWarehouseArrival =
    startsAtWarehouse && (managerView || iAmTeamLead || tasks[0]?.work_site === 'warehouse')
  /* השעה שבה מפסיקים לעבוד, כשסוף המשמרת כולל את הנסיעה חזרה. ריק בלי
     נסיעה — אז שתי השעות הן אותה שעה, ואין מה להפריד. */
  const workEnd = fmtWorkEnd(data?.shift.end ?? shift.shift_end, travel)

  return (
    <Drawer
      open={!!shift}
      onClose={onClose}
      title={selected ? selected.title : employeeName || data?.full_name || 'המשמרת שלי'}
      description={
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span>{selected ? selected.task_type_name : fmtDayLabel(shift.work_date)}</span>
          {selected ? (
            <span className="opacity-70">· {fmtDayLabel(shift.work_date)}</span>
          ) : (
            shift.seq > 1 && <span className="opacity-70">· משמרת {shift.seq}</span>
          )}
        </span>
      }
    >
      {selected ? (
        <TaskDetails task={selected} showGap={managerView} onBack={() => setOpenTaskId(null)} />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone="info">
              <Clock size={ICON.sm} strokeWidth={STROKE} />
              <span dir="ltr" className="tabular">
                {fmtShiftRange(data?.shift.start ?? shift.shift_start, data?.shift.end ?? shift.shift_end)}
              </span>
            </Badge>
            <Badge tone="neutral">{fmtDuration(shift.planned_hours)} ש׳</Badge>
            <Badge tone="neutral">
              {tasks.length || shift.task_ids.length} {tasks.length === 1 ? 'משימה' : 'משימות'}
            </Badge>
            {showWarehouseArrival && (
              <Badge tone="warning">
                <Package size={ICON.sm} strokeWidth={STROKE} />
                {warehouseName ? `הגעה ל${warehouseName}` : 'הגעה למחסן'}
              </Badge>
            )}
          </div>

          {team && team.length > 1 && (
            <div className="space-y-1.5">
              <div className="type-overline">מי במשמרת</div>
              <div className="flex flex-wrap gap-1.5">
                {team.map((m) => (
                  <span
                    key={m.shift.profile_id}
                    className={cx(
                      'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 type-caption',
                      m.fromWarehouse
                        ? 'border-warning-border bg-warning-subtle text-warning-text'
                        : 'border-line bg-subtle',
                    )}
                  >
                    {m.fromWarehouse && <Package size={ICON.xs} strokeWidth={STROKE} />}
                    {m.name}
                    {m.fromWarehouse && (
                      <span className="tabular opacity-80" dir="ltr">
                        {hhmm(m.shift.shift_start)}
                      </span>
                    )}
                  </span>
                ))}
              </div>
            </div>
          )}

          {error ? (
            <ErrorState error={errorMessage(error)} />
          ) : isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-24 w-full" />
            </div>
          ) : (
            <ol className="relative">
              {/* פס אחד ומוחלט, כדי שהוא לא ייקטע בין הפריטים */}
              <span aria-hidden className="absolute inset-y-2 start-[7px] w-px bg-line" />

              {showWarehouseArrival && (
                /* תחילת המשמרת היא ההגעה למחסן, לא היציאה ממנו — וזו גם השעה
                   שמולה נמדדת ההחתמה. השעה נלקחת מ-`warehouse_start_at`
                   (ההגעה למחסן) ולא מ-`start_at` (תחילת העבודה בשטח). */
                <RailNode
                  icon={<Package size={ICON.xs} strokeWidth={STROKE} />}
                  time={hhmm(tasks[0]?.warehouse_start_at ?? data?.shift.start ?? shift.shift_start)}
                  text={warehouseName ? `הגעה ל${warehouseName}` : 'הגעה למחסן'}
                />
              )}

              {/* השעה שהיוצא מהמחסן באמת מחפש: מתי הוא באתר. היא קיימת בנתונים
                  מאז 0083 (`start_at` הוא המשימה עצמה), ועד כאן היחיד שאמר
                  אותה היה כרטיס המשימה — ליד שעת הסיום, בשורה אחת. */}
              {!managerView &&
                showWarehouseArrival &&
                tasks[0]?.warehouse_start_at != null &&
                tasks[0].warehouse_start_at !== tasks[0].start_at && (
                  <RailNode
                    icon={<Clock size={ICON.xs} strokeWidth={STROKE} />}
                    time={hhmm(tasks[0].start_at)}
                    text="תחילת העבודה בשטח"
                  />
                )}

              {tasks.map((t) => (
                <li key={t.task_id}>
                  {managerView && t.gap_minutes != null && t.gap_minutes > 0 && (
                    /* ההמתנה היא חלק מהמשמרת — רווח ריק היה מסתיר אותה.
                       בלוח האישי היא אינה נכתבת כלל: השעות של המשימה הבאה
                       אומרות את אותו דבר בלי למנות לעובד את זמן ההמתנה. */
                    <div className="relative py-1 ps-6">
                      <span
                        aria-hidden
                        className="absolute inset-y-0 start-[7px] w-0 border-s border-dashed border-line-strong"
                      />
                      <span className="inline-flex items-center gap-1 type-caption text-ink-tertiary">
                        <Timer size={ICON.xs} strokeWidth={STROKE} />
                        המתנה {fmtDuration(t.gap_minutes / 60)}
                      </span>
                    </div>
                  )}
                  <div className="relative py-1.5 ps-6">
                    <span
                      aria-hidden
                      className="absolute start-0 top-3.5 size-3.5 rounded-full ring-2 ring-surface"
                      style={{ background: t.customer_color ?? NEUTRAL }}
                    />
                    <TaskCard task={t} onOpen={() => setOpenTaskId(t.task_id)} />
                  </div>
                </li>
              ))}

              {travel > 0 &&
                (managerView ? (
                  <RailNode
                    icon={<Truck size={ICON.xs} strokeWidth={STROKE} />}
                    text={`נסיעה חזרה ${fmtDuration(travel)}`}
                  />
                ) : (
                  /* אותה נסיעה, כשעה ולא כמשך: זו הנקודה שבה יורדים מהעבודה,
                     ושעת הסיום שמתחתיה כוללת אותה מאז ומתמיד. */
                  <RailNode
                    icon={<Truck size={ICON.xs} strokeWidth={STROKE} />}
                    time={workEnd}
                    text={endWarehouse ? `סיום העבודה, יציאה ל${endWarehouse}` : 'סיום העבודה, יציאה חזרה למחסן'}
                  />
                ))}
              <RailNode
                terminal
                icon={<Clock size={ICON.xs} strokeWidth={STROKE} />}
                time={hhmm(data?.shift.end ?? shift.shift_end)}
                text={
                  travel > 0 && endWarehouse ? `סיום המשמרת ב${endWarehouse}` : 'סיום המשמרת'
                }
              />
            </ol>
          )}

          {/* משימות שהזמנים שלהן נופלים זה על זה. ההודעה כתובה גם לעובד וגם
              למנהל, כי היא עונה על אותה שאלה לשניהם: למה "עבודה" קטן מסכום
              המשימות שכתובות מעליו. השעות עצמן נספרות פעם אחת (0166). */}
          {overlap > 0 && (
            <p className="flex items-start gap-2 rounded-lg border border-warning-border bg-warning-subtle px-3 py-2 type-caption text-warning-text">
              <AlertTriangle size={ICON.sm} strokeWidth={STROKE} className="mt-px shrink-0" />
              <span>
                יש במשמרת משימות שהזמנים שלהן חופפים — {fmtDuration(overlap)} ש׳ בסך הכול. השעות
                החופפות נספרות פעם אחת, ולכן סך העבודה קטן מסכום המשימות.
              </span>
            </p>
          )}

          {totals &&
            (managerView ? (
              /* ארבעה מספרים ולא שלושה: מי שמשבץ צריך לדעת כמה מהיום הוא
                 עבודה, כמה דרך וכמה המתנה — ולצידם כמה המשמרת נמשכת מקצה
                 לקצה. */
              <div className="surface grid grid-cols-2 gap-2 p-3 text-center sm:grid-cols-4">
                <Total label="עבודה" value={`${fmtDuration(totals.work_hours)} ש׳`} />
                <Total label="נסיעה" value={`${fmtDuration(totals.travel_hours)} ש׳`} />
                <Total label="המתנה" value={`${fmtDuration(totals.idle_minutes / 60)} ש׳`} />
                <Total label="סך המשמרת" value={`${fmtDuration(shift.planned_hours)} ש׳`} />
              </div>
            ) : (
              /* לעובד שני מספרים: כמה עבודה יש ביום, וכמה הוא נמשך מקצה
                 לקצה. פירוק הפער בין השניים לדרך ולהמתנה הוא של המשבץ. */
              <div className="surface grid grid-cols-2 gap-2 p-3 text-center">
                <Total label="עבודה" value={`${fmtDuration(totals.work_hours)} ש׳`} />
                <Total label="סך המשמרת" value={`${fmtDuration(shift.planned_hours)} ש׳`} />
              </div>
            ))}
        </div>
      )}
    </Drawer>
  )
}

function Total({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="type-overline">{label}</div>
      <div className="type-subtitle tabular">{value}</div>
    </div>
  )
}

function RailNode({
  icon,
  time,
  text,
  terminal,
}: {
  icon: React.ReactNode
  time?: string
  text: string
  terminal?: boolean
}) {
  return (
    <li className="relative py-1.5 ps-6">
      <span
        aria-hidden
        className={cx(
          'absolute start-0 top-2.5 flex size-3.5 items-center justify-center rounded-full ring-2 ring-surface',
          terminal ? 'bg-ink-tertiary' : 'bg-subtle',
        )}
      />
      <span className="inline-flex items-center gap-1.5 type-caption text-ink-secondary">
        {icon}
        {time && (
          <span className="tabular" dir="ltr">
            {time}
          </span>
        )}
        <span>{text}</span>
      </span>
    </li>
  )
}

/**
 * משימה אחת ברצף המשמרת.
 *
 * הלחיצה פותחת את פרטי המשימה בתוך אותה מגירה, ולא מנווטת לדף האירוע: מתוך
 * המשמרת השאלה היא "מה אני עושה כאן" ולא "מה עוד יש באירוע", והדילוג לאירוע
 * גם הוציא את הקורא מהמשמרת ומיד חסם את מי שאין לו `events.view`. הקישור
 * לאירוע נשאר — הוא יושב בתוך הפאנל, למי שרשאי.
 */
function TaskCard({ task: t, onOpen }: { task: ShiftTaskRow; onOpen: () => void }) {
  const paint = chipPaint(t.customer_color)

  const meta = [
    t.task_type_name,
    t.customer_name,
    t.end_client_name || (t.event_number ? `אירוע #${t.event_number}` : null),
  ].filter(Boolean)

  return (
    <button
      type="button"
      onClick={onOpen}
      className="surface relative w-full overflow-hidden p-2.5 text-start ps-3.5 transition-colors hover:bg-hover"
    >
      <span
        aria-hidden
        className="absolute inset-y-0 start-0 w-1"
        style={{ background: paint.railColor }}
      />

      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
        <span className="type-subtitle font-semibold">{t.title}</span>
        <span className="flex shrink-0 items-center gap-1.5 type-caption text-ink-secondary">
          <span className="tabular" dir="ltr">
            {hhmm(t.start_at)}–{hhmm(t.end_at)}
          </span>
          {t.hours_count != null && <span className="tabular">({fmtDuration(t.hours_count)})</span>}
          <ChevronRight size={ICON.xs} strokeWidth={STROKE} className="opacity-60 rtl:rotate-180" />
        </span>
      </div>

      {meta.length > 0 && (
        <div className="mt-0.5 truncate type-caption text-ink-tertiary">{meta.join(' · ')}</div>
      )}

      <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 type-caption text-ink-secondary">
        <Chip icon={<MapPin size={ICON.xs} strokeWidth={STROKE} />}>
          {t.work_site === 'warehouse' && t.warehouse_name ? t.warehouse_name : WORK_SITE_LABELS[t.work_site]}
        </Chip>
        {t.location_text && (
          <Chip icon={<MapPin size={ICON.xs} strokeWidth={STROKE} />}>
            <LocationText value={t.location_text} />
          </Chip>
        )}
        {truckNames(t) && <Chip icon={<Truck size={ICON.xs} strokeWidth={STROKE} />}>{truckNames(t)}</Chip>}
        {roleLabel(t.my_role) && (
          <Chip icon={<User size={ICON.xs} strokeWidth={STROKE} />}>{roleLabel(t.my_role)}</Chip>
        )}
        {t.assigned_count > 1 && (
          <Chip icon={<Users size={ICON.xs} strokeWidth={STROKE} />}>{t.assigned_count} משובצים</Chip>
        )}
        {/* ‏0166: המשימה הזו רצה בזמן שכבר תפוס במשמרת. התג יושב על הכרטיס
            ולא רק בהודעה שמעל הרצף, כדי שיהיה ברור *איזו* משימה חופפת. */}
        {t.overlap_minutes > 0 && (
          <Badge tone="warning">
            <AlertTriangle size={ICON.xs} strokeWidth={STROKE} />
            חופף {fmtDuration(t.overlap_minutes / 60)}
          </Badge>
        )}
        {t.status_name && <Badge color={t.status_color ?? undefined}>{t.status_name}</Badge>}
      </div>

      {t.team && t.team.length > 0 && (
        <div className="mt-1 truncate type-caption text-ink-tertiary">
          עם: {t.team.map((m) => (m.kind && m.kind !== 'staff' ? `${m.name} (${CREW_KIND_LABELS[m.kind]})` : m.name)).join(', ')}
        </div>
      )}

      {t.notes && <div className="mt-1.5 rounded-md bg-subtle p-2 type-caption whitespace-pre-wrap">{t.notes}</div>}
    </button>
  )
}

/**
 * פרטי משימה אחת, בתוך המגירה של המשמרת.
 *
 * כל מה שמוצג כאן כבר הגיע ב-`shift_task_breakdown` יחד עם הרצף, ולכן אין
 * כאן שאילתה נוספת ואין מצב טעינה — הפאנל נפתח מיד.
 */
function TaskDetails({
  task: t,
  showGap,
  onBack,
}: {
  task: ShiftTaskRow
  /** ההמתנה שלפני המשימה — נכתבת למי שמשבץ, לא לעובד שקורא את יומו */
  showGap: boolean
  onBack: () => void
}) {
  const navigate = useNavigate()
  const has = useAuth((s) => s.has)
  const canOpenEvent = !!t.event_id && has(PERM.EVENTS_VIEW)
  const nav = navLinks(t)
  /* ‏0243: הקמה/פירוק של אירוע מ-ViperFlow — ראש הצוות מבצע אותם בדף של
     ViperFlow. RLS מחזירה את הקישור רק לו (ולמשרד עם המפתח). */
  const { data: taskLink = null } = useTaskViperflowLink(
    t.task_id,
    t.task_type_code === 'setup' || t.task_type_code === 'teardown',
  )

  const rows: [string, React.ReactNode][] = [
    ['לקוח במערכת', t.customer_name],
    ['שם לקוח האירוע', t.end_client_name],
    ['מספר אירוע', t.event_number],
    ['סוג משימה', t.task_type_name],
    [
      'נקודת התחלה',
      t.work_site === 'warehouse' && t.warehouse_name ? t.warehouse_name : WORK_SITE_LABELS[t.work_site],
    ],
    [
      'שעות',
      <span key="hours" className="tabular" dir="ltr">
        {hhmm(t.start_at)}–{hhmm(t.end_at)}
      </span>,
    ],
    ['משך', t.hours_count != null ? `${fmtDuration(t.hours_count)} ש׳` : null],
    ['מיקום', t.location_text ? <LocationText key="loc" value={t.location_text} /> : null],
    [(t.truck_list?.length ?? 0) > 1 ? 'משאיות' : 'משאית', truckNames(t)],
    ['אופן ביצוע', t.execution_method_name],
    ['התפקיד שלי', roleLabel(t.my_role)],
    [
      'משובצים',
      t.worker_count ? `${t.assigned_count} מתוך ${t.worker_count}` : t.assigned_count || null,
    ],
    ['איש קשר', t.contact_name],
    [
      'טלפון איש קשר',
      t.contact_phone ? (
        <a key="tel" href={`tel:${t.contact_phone}`} dir="ltr" className="text-primary-text hover:underline">
          {t.contact_phone}
        </a>
      ) : null,
    ],
    ['הערות', t.notes ? <span key="notes" className="whitespace-pre-wrap">{t.notes}</span> : null],
  ]

  return (
    <div className="space-y-4">
      <Button size="sm" variant="ghost" onClick={onBack}>
        <ChevronRight size={ICON.sm} strokeWidth={STROKE} className="rtl:rotate-180" />
        חזרה למשמרת
      </Button>

      <div className="flex flex-wrap items-center gap-1.5">
        {t.status_name && <Badge color={t.status_color ?? undefined}>{t.status_name}</Badge>}
        {t.work_site === 'warehouse' && (
          <Badge tone="warning">
            <Package size={ICON.sm} strokeWidth={STROKE} />
            {t.warehouse_name ? `הגעה ל${t.warehouse_name}` : 'הגעה למחסן'}
          </Badge>
        )}
        {showGap && t.gap_minutes != null && t.gap_minutes > 0 && (
          <Badge tone="neutral">
            <Timer size={ICON.sm} strokeWidth={STROKE} />
            המתנה {fmtDuration(t.gap_minutes / 60)}
          </Badge>
        )}
        {t.overlap_minutes > 0 && (
          <Badge tone="warning">
            <AlertTriangle size={ICON.sm} strokeWidth={STROKE} />
            חופף למשימה אחרת {fmtDuration(t.overlap_minutes / 60)}
          </Badge>
        )}
      </div>

      {taskLink && <ViperflowTaskLinkButton link={taskLink} size="lg" />}

      {/* ניווט לאתר האירוע — הדבר הראשון שעובד בדרך לאירוע מחפש. גם למי
          שמתחיל במחסן: משם הצוות נוסע לאותו אתר. */}
      {nav && (
        <div className="grid grid-cols-2 gap-2">
          <a href={nav.waze} target="_blank" rel="noreferrer" className={NAV_BTN}>
            <Navigation size={ICON.sm} strokeWidth={STROKE} />
            Waze
          </a>
          <a href={nav.google} target="_blank" rel="noreferrer" className={NAV_BTN}>
            <MapPin size={ICON.sm} strokeWidth={STROKE} />
            Google Maps
          </a>
        </div>
      )}

      <dl className="surface divide-y divide-line-subtle p-3">
        {rows
          .filter(([, v]) => v != null && v !== '')
          .map(([k, v]) => (
            <div key={k} className="flex items-start justify-between gap-3 py-2 first:pt-0 last:pb-0">
              <dt className="shrink-0 type-caption text-ink-tertiary">{k}</dt>
              <dd className="min-w-0 text-end type-body font-medium">{v}</dd>
            </div>
          ))}
      </dl>

      {/* מי מגיע למחסן ומי לשטח. זו ההבחנה שקובעת מתי כל אחד מתחיל, ולכן
          היא מוצגת ליד השם ולא נגזרת ממנו — ראש הצוות צריך לדעת את מי הוא
          פוגש במחסן בשש ואת מי באתר בשבע. */}
      {t.team && t.team.length > 0 && (
        <div className="space-y-1.5">
          <div className="type-overline">הצוות במשימה</div>
          <div className="flex flex-wrap gap-1.5">
            {t.team.map((m, i) => (
              <span
                key={m.key ?? `${m.name}:${i}`}
                className={cx(
                  'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 type-caption',
                  m.work_site === 'warehouse'
                    ? 'border-warning-border bg-warning-subtle text-warning-text'
                    : 'border-line bg-subtle',
                )}
              >
                {m.work_site === 'warehouse' && <Package size={ICON.xs} strokeWidth={STROKE} />}
                {m.name}
                {m.kind && m.kind !== 'staff' && <span className="opacity-70">· {CREW_KIND_LABELS[m.kind]}</span>}
                <span className="opacity-70">{WORK_SITE_LABELS[m.work_site]}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {canOpenEvent && (
        <Button size="sm" block onClick={() => navigate(`/events/${t.event_id}`)}>
          <ExternalLink size={ICON.sm} strokeWidth={STROKE} />
          פתיחת דף האירוע
        </Button>
      )}
    </div>
  )
}

function Chip({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1">
      <span className="shrink-0 opacity-70">{icon}</span>
      <span className="truncate">{children}</span>
    </span>
  )
}
