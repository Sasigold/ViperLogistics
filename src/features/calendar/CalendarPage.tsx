import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import FullCalendar from '@fullcalendar/react'
import dayGridPlugin from '@fullcalendar/daygrid'
import listPlugin from '@fullcalendar/list'
import interactionPlugin from '@fullcalendar/interaction'
import heLocale from '@fullcalendar/core/locales/he'
import type { DayCellContentArg, DayHeaderContentArg, EventContentArg, EventDropArg } from '@fullcalendar/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import {
  CalendarDays,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  Filter,
  ICON,
  LayoutGrid,
  List,
  MapPin,
  Plus,
  STROKE,
  Save,
  Truck,
  X,
} from '../../components/ui/icons'
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Hero,
  IconButton,
  Input,
  MenuItem,
  MenuLabel,
  Modal,
  PageHeader,
  Popover,
  Select,
  Switch,
  Tooltip,
  cx,
  useContextMenu,
  useConfirm,
  usePrompt,
  useToast,
} from '../../components/ui'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../state/auth'
import { PERM } from '../../lib/permissions'
import { useCustomers, useStatuses } from '../../lib/queries'
import { fmtDate, toISODate } from '../../lib/dates'
import { shortAddress } from '../../lib/address'
import { KIND_LABEL, holidaysInRange, isDayOff } from '../../lib/hebrewHolidays'
import type { Holiday } from '../../lib/hebrewHolidays'
import { useIsMobile } from '../../lib/useMediaQuery'
import { useSwipeNav } from '../../lib/useSwipeNav'
import { EventFormModal } from '../events/EventFormModal'
import { NEUTRAL } from '../../lib/colors'
import type { SavedFilter } from '../../types/domain'
import { errorMessage } from '../../lib/errors'

/** The calendar shows *events* — the thing that is scheduled on a date. Their
 *  tasks (הקמה, פירוק, …) live on the work board, where a day's worth of
 *  operational detail has room to breathe. */
interface CalEvent {
  id: string
  event_date: string
  end_client_name: string | null
  event_number: string | null
  location_text: string | null
  volume_m: number | null
  truck_count: number | null
  notes: string | null
  no_parking: boolean
  porterage: boolean
  supplier_pickup: boolean
  customer_id: string
  status_id: string | null
  /** מתי מנהל המערכת אישר את האירוע לביצוע (0109). null = לא אושר. */
  approved_at: string | null
  customers: { name: string; color: string } | null
  statuses: { name: string; color: string; code: string | null } | null
}

interface Filters {
  customer: string
  status: string
  q: string
  /** A cancelled event is still an event — it keeps its date and its history —
   *  but it is not work anyone is doing, so it stays out of the grid until
   *  asked for. The one filter that is on by *not* being set. */
  showCancelled: boolean
}

const emptyFilters: Filters = { customer: '', status: '', q: '', showCancelled: false }

const FILTER_LABELS: Record<keyof Filters, string> = {
  q: 'חיפוש',
  customer: 'לקוח',
  status: 'סטטוס',
  showCancelled: 'מבוטלים',
}

/** A saved filter may predate this screen (it once filtered tasks, by worker,
 *  contractor and task type). Keep only the keys that still mean something. */
function readSavedFilters(raw: Record<string, unknown>): Filters {
  const str = (v: unknown) => (typeof v === 'string' ? v : '')
  return {
    customer: str(raw.customer),
    status: str(raw.status),
    q: str(raw.q),
    showCancelled: raw.showCancelled === true,
  }
}

/** The status whose events the grid hides by default. Matched on `code` and
 *  not on the name, which the settings screen lets anyone rewrite. */
const CANCELLED = 'cancelled'

/* ── views ──────────────────────────────────────────────────────────────────
   The month grid is the calendar people mean when they say "לוח שנה", so it
   is what every screen size opens on. The other two stay one tap away — from
   the toolbar on a desktop, and from the "תצוגה" menu on a phone, where three
   more buttons in the toolbar cost a row the grid needs.                    */

type ViewKey = 'dayGridMonth' | 'dayGridWeek' | 'listMonth'

const VIEWS: { key: ViewKey; label: string; icon: typeof CalendarDays }[] = [
  { key: 'dayGridMonth', label: 'חודש', icon: CalendarDays },
  { key: 'dayGridWeek', label: 'שבוע', icon: LayoutGrid },
  { key: 'listMonth', label: 'סדר יום', icon: List },
]

/* ── לאן הלוח חוזר ───────────────────────────────────────────────────────
   פתיחת אירוע היא ניווט למסך אחר, והמסך הזה יורד מהעץ איתה — עם החודש
   שעמדו עליו ועם הסינון שהגיעו אליו. החזרה נחתה תמיד על החודש הנוכחי ובלי
   סינון, ומי שעבר על מרץ אירוע-אירוע התחיל את מרץ מחדש בכל פעם.

   ‏`sessionStorage` ולא `localStorage`: זו **המשכיות של ישיבה**, לא העדפה.
   מחר בבוקר הלוח נפתח על היום, וכך גם בלשונית חדשה — הזיכרון חי כל עוד
   הלשונית חיה. הכתיבה נכשלת בשקט: מיקום שלא נשמר אינו סיבה לשבור מסך.   */

const STATE_KEY = 'vl-calendar-state'

interface CalendarState {
  view: ViewKey
  /** תחילת התקופה שהתצוגה עמדה עליה — החודש עצמו, לא היום שנראה בפינה. */
  date: string
  filters: Filters
}

function loadCalendarState(): CalendarState | null {
  try {
    const raw = sessionStorage.getItem(STATE_KEY)
    if (!raw) return null
    const saved = JSON.parse(raw) as Partial<CalendarState>
    /* תצוגה שאינה קיימת עוד, או תאריך שאינו תאריך, אינם שגיאה — הם פשוט
       אינם משחזרים דבר. */
    if (typeof saved.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(saved.date)) return null
    return {
      view: VIEWS.some((v) => v.key === saved.view) ? (saved.view as ViewKey) : 'dayGridMonth',
      date: saved.date,
      filters: readSavedFilters((saved.filters ?? {}) as Record<string, unknown>),
    }
  } catch {
    return null
  }
}

export default function CalendarPage() {
  const qc = useQueryClient()
  const toast = useToast()
  const { confirm, dialog: confirmDialog } = useConfirm()
  const navigate = useNavigate()
  const { me, has, canCreateEvent } = useAuth()
  const { openMenu, menu } = useContextMenu()
  const { prompt, dialog: promptDialog } = usePrompt()
  const isMobile = useIsMobile()

  /**
   * התקופה שהתצוגה עומדת עליה — החודש, לא רשת הימים שמציגה אותו. גריד של
   * חודש פורש שש שורות מלאות, ולכן הוא גולש כמעט תמיד לימים של החודש שלפני
   * ושל זה שאחרי. הימים האלה נשארים במקומם כדי שהשבוע יהיה שלם, אבל מה
   * שנמצא עליהם — אירועים וחגים כאחד — שייך לחודש אחר ואינו מוצג כאן.
   */
  const [period, setPeriod] = useState<{ from: string; to: string } | null>(null)
  /**
   * החודש והסינון שהמסך ירד מהעץ איתם — ‏`initialDate` ו-`initialView` של
   * ‏FullCalendar נקראים ברינדור הראשון בלבד, ולכן זו קריאה אחת ב-ref.
   *
   * הסינון משוחזר רק למי שיש לו את המפתח: בלי סרגל הסינון אין דרך לצאת
   * ממנו, ולוח שמסתיר מחצית מהאירועים בלי לומר למה הוא לוח שבור.
   */
  const restored = useRef(loadCalendarState()).current
  const [filters, setFilters] = useState<Filters>(
    restored && has(PERM.CALENDAR_FILTER) ? restored.filters : emptyFilters,
  )
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [eventModal, setEventModal] = useState(false)
  const [view, setView] = useState<ViewKey>(restored?.view ?? 'dayGridMonth')
  /** What the toolbar would have said — the phone draws it itself now. */
  const [nav, setNav] = useState<{ title: string; showsToday: boolean }>({ title: '', showsToday: true })
  const calRef = useRef<FullCalendar>(null)

  const changeView = useCallback((next: ViewKey) => {
    calRef.current?.getApi().changeView(next)
    setView(next)
  }, [])

  /* מה שיוחזר בכניסה הבאה. נכתב מהתקופה שהתצוגה דיווחה עליה ולא ממה שנלחץ,
     ולכן גם החלקה, "היום" ומעבר תצוגה נשמרים. */
  useEffect(() => {
    if (!period) return
    try {
      sessionStorage.setItem(STATE_KEY, JSON.stringify({ view, date: period.from, filters }))
    } catch {
      /* מיקום שלא נשמר אינו סיבה לשבור מסך */
    }
  }, [view, period, filters])

  /* ── swiping the grid ───────────────────────────────────────────────────
     A phone has no room for a row of navigation buttons over a month that is
     already fighting for every pixel, so the grid itself is the control: drag
     it right for the next period, left for the previous one — the direction
     the page reads in, with the grid following the finger the whole way. A
     drag that starts on an event belongs to the event (that is how it is
     moved to another day), and a drag that is mostly vertical belongs to the
     page's scroll.                                                          */

  const {
    surfaceRef: swipeRef,
    trackStyle,
    active: swiping,
    swipeHandlers,
  } = useSwipeNav({
    onNext: useCallback(() => calRef.current?.getApi().next(), []),
    onPrev: useCallback(() => calRef.current?.getApi().prev(), []),
    enabled: isMobile,
    pointers: 'touch',
    ignore: '.fc-event, .fc-popover, button, a, input, select',
  })

  // dragging an event rewrites events.event_date, which the column trigger
  // judges against events.change_date — gate the UI by the same key
  const canEdit = has(PERM.CALENDAR_DRAG)
  const canOpenEvent = has(PERM.EVENTS_VIEW)
  /**
   * מי שמסנן. עובד שטח רואה בלוח את מה ששובץ אליו — ‏RLS כבר צמצמה אותו
   * לזה — וסרגל שמציע לו לסנן בין לקוח אחד לסטטוס אחד הוא ארבע פקדים מעל
   * חודש של חמישה אירועים. בלי המפתח הלוח מוצג כפי שהוא: בלי שורת הסינון,
   * בלי הצ׳יפים, ובלי הפריט "סינון לפי..." בתפריט ההקשר.
   */
  const canFilter = has(PERM.CALENDAR_FILTER)

  const { data: customers = [] } = useCustomers()
  const { data: statuses = [] } = useStatuses('event')

  const { data: events = [], isFetching, error: eventsError, refetch: refetchEvents } = useQuery({
    queryKey: ['calendar', 'events', period],
    enabled: !!period,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('events')
        .select(
          'id, event_date, end_client_name, event_number, location_text, volume_m, truck_count, notes, no_parking, porterage, supplier_pickup, customer_id, status_id, approved_at, customers(name, color), statuses(name, color, code)',
        )
        .gte('event_date', period!.from)
        .lte('event_date', period!.to)
        .is('deleted_at', null)
      if (error) throw error
      return data as unknown as CalEvent[]
    },
  })

  const statusById = useMemo(() => new Map(statuses.map((s) => [s.id, s])), [statuses])
  const cancelledStatus = useMemo(() => statuses.find((s) => s.code === CANCELLED), [statuses])

  const filtered = useMemo(() => {
    return events.filter((e) => {
      /* השאילתה כבר תחומה לתקופה. הבדיקה הזאת היא על נתונים שהגיעו מטווח
         אחר — תשובה מ-cache של חודש שכן, או ריענון שקדם למעבר החודש */
      if (period && (e.event_date < period.from || e.event_date > period.to)) return false
      // an explicit "status: בוטל" filter outranks the toggle — asking for the
      // cancelled ones by name is asking to see them
      if (!filters.showCancelled && filters.status !== cancelledStatus?.id) {
        if (e.statuses?.code === CANCELLED) return false
      }
      if (filters.customer && e.customer_id !== filters.customer) return false
      if (filters.status && e.status_id !== filters.status) return false
      if (filters.q) {
        const hay = [e.end_client_name, e.event_number, e.location_text, e.customers?.name, e.notes]
          .filter(Boolean)
          .join(' ')
        if (!hay.includes(filters.q)) return false
      }
      return true
    })
  }, [events, filters, cancelledStatus, period])

  const eventChips = useMemo(
    () =>
      filtered.map((e) => {
        const label = e.end_client_name || e.customers?.name || 'אירוע'
        return {
          id: e.id,
          title: label,
          start: e.event_date,
          allDay: true,
          extendedProps: { event: e, label, holidayRank: 1 },
        }
      }),
    [filtered],
  )

  /* ── חגים ומועדים ────────────────────────────────────────────────────────
     מחושבים מקומית לטווח שהתצוגה ביקשה, ולכן הם שם עוד לפני שהאירועים
     חוזרים מהשרת. כצ׳יפים ולא כרקע של התא: כך אותו מועד נראה גם בחודש, גם
     בשבוע וגם בסדר היום, ובלי הנחות על ה-DOM הפנימי של FullCalendar.      */

  const holidays = useMemo(
    () => (period ? holidaysInRange(period.from, period.to) : new Map<string, Holiday>()),
    [period],
  )

  const holidayChips = useMemo(
    () =>
      [...holidays.values()].map((h) => ({
        id: `holiday:${h.date}`,
        title: h.name,
        start: h.date,
        allDay: true,
        // חג אינו אירוע שאפשר לגרור ליום אחר
        editable: false,
        startEditable: false,
        durationEditable: false,
        extendedProps: { holiday: h, holidayRank: 0 },
      })),
    [holidays],
  )

  /**
   * החג יושב בראש התא, צמוד למספר היום — לא כצ׳יפ בשורת האירועים.
   *
   * בגריד הוא אינו אירוע: צ׳יפ של "חול המועד סוכות" אכל שורה מתוך ארבע על כל
   * אחד משבעת הימים, ובטלפון אחת משלוש. כשהשם עולה לשורת התאריך הוא נקרא
   * ראשון — כהקשר של היום — ולא לוקח מקום ממה שיש לתכנן בו. ב"סדר יום" הוא
   * נשאר צ׳יפ: שם ליום יש שורה משלו ואין במה להתחרות.
   */
  const holidaysAsChips = view === 'listMonth'
  const calEvents = useMemo(
    () => (holidaysAsChips ? [...holidayChips, ...eventChips] : eventChips),
    [holidaysAsChips, holidayChips, eventChips],
  )

  /**
   * מספר היום, ולידו החג. בטלפון רק נקודה: תא ברוחב אצבע לא נושא גם שם, ולחיצה
   * על היום אומרת מה הוא (`dateClick` למטה). במסך הגדול השם עצמו, מקוצץ לרוחב
   * שהתא נותן.
   */
  const renderDayCell = useCallback(
    (arg: DayCellContentArg) => {
      const h = holidays.get(toISODate(arg.date))
      return (
        <span className="vl-day-top">
          <span className="vl-day-num">{arg.dayNumberText}</span>
          {h && (
            <>
              <span aria-hidden className={cx('vl-holiday-mark', isDayOff(h) && 'vl-holiday-mark-off')} />
              {!isMobile && (
                <span
                  className={cx('vl-holiday-name', isDayOff(h) && 'font-bold')}
                  title={`${h.name} — ${KIND_LABEL[h.kind]}`}
                >
                  {h.name}
                </span>
              )}
              {/* מה שהסימון אומר, למי שקורא את המסך ולא רואה אותו. במסך הגדול
                  השם כבר כתוב, ונשאר רק סוג המועד */}
              <span className="sr-only">{isMobile ? `${h.name} — ${KIND_LABEL[h.kind]}` : ` — ${KIND_LABEL[h.kind]}`}</span>
            </>
          )}
        </span>
      )
    },
    [holidays, isMobile],
  )

  /** בשבוע הכותרת נושאת את התאריך: היום מעל, המספר גדול מתחתיו. */
  const renderDayHeader = useCallback((arg: DayHeaderContentArg) => {
    if (arg.view.type === 'listMonth') {
      return (
        <span className="flex items-baseline gap-2">
          <span className="font-bold">{arg.text}</span>
          <span className="font-medium text-ink-tertiary">{arg.sideText}</span>
        </span>
      )
    }
    if (arg.view.type !== 'dayGridWeek') return arg.text
    return (
      <span className="vl-cal-weekday" aria-label={fmtDate(toISODate(arg.date))}>
        <span>{arg.date.toLocaleDateString('he-IL', { weekday: 'long' })}</span>
        <b>{arg.date.getDate()}</b>
      </span>
    )
  }, [])

  /** The key to the grid's colours: every status, whether or not the range
   *  happens to hold one, because a legend that appears and disappears is not
   *  a legend. The count next to each is what the range does hold. */
  const statusLegend = useMemo(() => {
    const counts = new Map<string, number>()
    for (const e of filtered) if (e.status_id) counts.set(e.status_id, (counts.get(e.status_id) ?? 0) + 1)
    return statuses.map((s) => ({ ...s, count: counts.get(s.id) ?? 0 }))
  }, [filtered, statuses])

  /** Customers present in the current view — doubles as a colour legend. */
  const legend = useMemo(() => {
    const seen = new Map<string, { name: string; color: string; count: number }>()
    for (const e of filtered) {
      if (!e.customers) continue
      const key = e.customer_id ?? e.customers.name
      const hit = seen.get(key)
      if (hit) hit.count++
      else seen.set(key, { name: e.customers.name, color: e.customers.color, count: 1 })
    }
    return [...seen.entries()].sort((a, b) => b[1].count - a[1].count).slice(0, 8)
  }, [filtered])

  /* ── the calendar's only write path: dragging an event to another day ──── */

  const moveEvent = useMutation({
    /**
     * Through the RPC rather than straight at the table. `events_update` is
     * staff-only since 0014 — the RPC is the only path that runs the customer's
     * form config — so a direct write here would mean the drag handle works for
     * some people and silently fails for others. The patch carries one key, and
     * both `validate_event_payload` and `apply_event_task_block` only act on
     * the keys they are given, so nothing else on the event moves with it. The
     * column trigger still runs, so `events.change_date` is still required.
     */
    mutationFn: async ({
      id,
      date,
      blocks,
    }: {
      id: string
      date: string
      /** ‏setup_date / teardown_date — רק כשנבחר להזיז גם את המשימות */
      blocks?: Record<string, string>
      undo?: string
      undoBlocks?: Record<string, string>
      message?: string
    }) => {
      const { error } = await supabase.rpc('update_event', {
        p_event_id: id,
        payload: { event_date: date, ...blocks },
      })
      if (error) throw error
    },
    onSuccess: (_d, vars) => {
      toast.success(vars.message ?? 'האירוע עודכן', {
        undo: vars.undo
          ? () =>
              moveEvent.mutate({ id: vars.id, date: vars.undo!, blocks: vars.undoBlocks, message: 'השינוי בוטל' })
          : undefined,
      })
      void qc.invalidateQueries({ queryKey: ['calendar'] })
      void qc.invalidateQueries({ queryKey: ['events'] })
      if (vars.blocks) {
        void qc.invalidateQueries({ queryKey: ['workboard'] })
        void qc.invalidateQueries({ queryKey: ['tasks'] })
      }
    },
    onError: (e) => {
      toast.error(errorMessage(e))
      void qc.invalidateQueries({ queryKey: ['calendar'] })
    },
  })

  const onDrop = useCallback(
    (arg: EventDropArg) => {
      if (!canEdit) {
        arg.revert()
        toast.warning('אין לך הרשאה לשנות אירועים')
        return
      }
      const d = arg.event.start
      if (!d) return
      const ev = arg.event.extendedProps.event as CalEvent
      const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      const id = arg.event.id
      void (async () => {
        /**
         * ‏`update_event` מזיז רק את תאריך האירוע — ההקמה והפירוק נשארו ביום
         * הישן, והצוות נשאר משובץ אליו בזמן שההודעה אמרה "הועבר". כאן שואלים:
         * אם יש להן תאריך, הן זזות באותו מספר ימים, באותה קריאה (המפתחות
         * ‏`setup_date`/`teardown_date` של הטופס, 0136). נשלחים רק מפתחות של
         * משימה שקיימת — מפתח של משימה שנמחקה היה יוצר אותה מחדש.
         */
        const shift = Math.round((Date.parse(date) - Date.parse(ev.event_date)) / 86_400_000)
        const { data: tasks } = await supabase
          .from('tasks')
          .select('task_date, task_types!inner(code)')
          .eq('event_id', id)
          .is('deleted_at', null)
          .in('task_types.code', ['setup', 'teardown'])
        const blocks: Record<string, string> = {}
        const undoBlocks: Record<string, string> = {}
        for (const t of (tasks ?? []) as unknown as { task_date: string | null; task_types: { code: string } }[]) {
          if (!t.task_date || shift === 0) continue
          const k = `${t.task_types.code}_date`
          if (k in blocks) continue
          blocks[k] = toISODate(new Date(Date.parse(t.task_date) + shift * 86_400_000 + 43_200_000))
          undoBlocks[k] = t.task_date
        }
        let moveTasks = false
        if (Object.keys(blocks).length > 0) {
          const days = Math.abs(shift) === 1 ? 'ביום אחד' : `ב-${Math.abs(shift)} ימים`
          moveTasks = await confirm(
            `להזיז גם את משימות ההקמה והפירוק של האירוע ${days} ${shift > 0 ? 'קדימה' : 'אחורה'}? הצוות המשובץ עובר איתן.`,
            { title: 'הזזת אירוע', tone: 'primary', confirmLabel: 'הזז גם את המשימות', cancelLabel: 'רק את האירוע' },
          )
        }
        moveEvent.mutate({
          id,
          date,
          blocks: moveTasks ? blocks : undefined,
          undo: ev.event_date,
          undoBlocks: moveTasks ? undoBlocks : undefined,
          message: moveTasks ? `האירוע והמשימות הועברו ל-${fmtDate(date)}` : `הועבר ל-${fmtDate(date)}`,
        })
      })()
    },
    [canEdit, moveEvent, toast, confirm],
  )

  /* ── saved filters ────────────────────────────────────────────────────── */

  const { data: savedFilters = [] } = useQuery({
    queryKey: ['saved_filters', 'calendar'],
    enabled: !!me,
    queryFn: async () => {
      const { data, error } = await supabase.from('saved_filters').select('*').eq('screen', 'calendar').order('name')
      if (error) throw error
      return data as SavedFilter[]
    },
  })

  const saveFilter = async () => {
    const name = await prompt('שם הפילטר', '', {
      title: 'שמירת סינון נוכחי',
      placeholder: 'למשל: אירועי אלפא שאושרו',
    })
    if (!name || !me) return
    const { error } = await supabase.from('saved_filters').insert({ profile_id: me.profile.id, screen: 'calendar', name, filters })
    if (error) toast.error(errorMessage(error))
    else {
      toast.success('הסינון נשמר')
      void qc.invalidateQueries({ queryKey: ['saved_filters'] })
    }
  }

  const activeFilters = (Object.keys(filters) as (keyof Filters)[]).filter((k) => filters[k])
  const clearFilter = (k: keyof Filters) =>
    setFilters((f) => ({ ...f, [k]: k === 'showCancelled' ? false : '' }))

  const filterValueLabel = (k: keyof Filters): string => {
    if (k === 'showCancelled') return 'מוצגים'
    const v = filters[k]
    if (k === 'q') return v
    if (k === 'customer') return customers.find((c) => c.id === v)?.name ?? v
    return statusById.get(v)?.name ?? v
  }

  /* ── event rendering ──────────────────────────────────────────────────── */

  const renderEvent = useCallback(
    (arg: EventContentArg) => {
      const holiday = arg.event.extendedProps.holiday as Holiday | undefined
      if (holiday) {
        /* בלי מילוי מלא גם כשזה שבתון: הצבע של הצ׳יפים שייך לסטטוסים, וחג
           שנצבע כמותם היה נקרא כאירוע. הרקע של היום עצמו נושא את המשקל. */
        return (
          <span
            className={cx(
              'flex w-fit min-w-0 items-center gap-1 rounded-full px-2 py-px type-caption',
              'vl-holiday-chip',
              isDayOff(holiday) && 'font-bold',
            )}
            title={`${holiday.name} — ${KIND_LABEL[holiday.kind]}`}
          >
            <span aria-hidden className="vl-holiday-dot" />
            <span className="truncate">{holiday.name}</span>
          </span>
        )
      }
      const ev = arg.event.extendedProps.event as CalEvent | undefined
      if (!ev) return <span className="truncate px-1">{arg.event.title}</span>
      const label = arg.event.extendedProps.label as string
      const list = arg.view.type.startsWith('list')
      const status = ev.statuses
      /* The chip is painted by *status*, not by customer. On a phone the chip
         is nine pixels of text — a border or a dot at that size is decoration,
         while the fill is the only thing that reads across a whole month. The
         customer keeps a dot at the leading edge, and only where there is more
         than one customer to tell apart. */
      const chipColor = { '--chip': status?.color ?? ev.customers?.color ?? NEUTRAL } as CSSProperties
      const cancelled = status?.code === CANCELLED
      /* ‏0109: ווי, לא צבע. הצבע של הצ׳יפ שייך לסטטוס, וסימון האישור חייב
         להיקרא *לצידו* — לקוח שרואה ווי יודע שהעבודה שלו ננעלה, בלי לשאול
         מה הסטטוס אומר. */
      const approved = !!ev.approved_at
      const showCustomerDot = customers.length > 1 && !!ev.customers

      const contextItems = [
        /* מושמט ולא מוצג מנוטרל: מי שאין לו events.view רואה כאן את הלוח
           בלבד, ופריט שמוביל ל"אין הרשאה" אינו פעולה שהוצעה לו. */
        ...(canOpenEvent
          ? [
              {
                key: 'open',
                label: 'פתיחת האירוע',
                icon: <ExternalLink size={ICON.sm} />,
                onClick: () => navigate(`/events/${ev.id}`),
              },
            ]
          : []),
        ...(canFilter
          ? [
              {
                key: 'filter',
                label: `סינון לפי ${ev.customers?.name ?? 'לקוח'}`,
                icon: <Filter size={ICON.sm} />,
                disabled: !ev.customer_id,
                onClick: () => setFilters((f) => ({ ...f, customer: ev.customer_id ?? '' })),
              },
            ]
          : []),
        {
          key: 'copy',
          label: 'העתקת פרטי האירוע',
          icon: <Copy size={ICON.sm} />,
          onClick: () => {
            const text = [
              label,
              ev.customers?.name,
              fmtDate(ev.event_date),
              ev.event_number && `אירוע #${ev.event_number}`,
              shortAddress(ev.location_text),
              ev.truck_count != null ? `${ev.truck_count} משאיות` : null,
            ]
              .filter(Boolean)
              .join(' · ')
            void navigator.clipboard?.writeText(text).then(
              () => toast.success('הפרטים הועתקו'),
              () => toast.error('ההעתקה נכשלה'),
            )
          },
        },
      ]

      if (list) {
        return (
          <span
            className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1"
            onContextMenu={(e) => openMenu(e, contextItems)}
          >
            {/* same key as the grid: the dot is the status, not the customer */}
            <span
              className="size-2 shrink-0 rounded-full"
              style={{ background: status?.color ?? ev.customers?.color ?? NEUTRAL }}
            />
            {approved && (
              <Check
                size={ICON.sm}
                strokeWidth={3}
                className="shrink-0 text-success"
                aria-label="מאושר לביצוע"
              />
            )}
            <span className={cx('truncate font-medium', cancelled && 'line-through opacity-70')}>{label}</span>
            {ev.customers && <span className="truncate type-caption text-ink-tertiary">{ev.customers.name}</span>}
            {ev.location_text && (
              <span className="inline-flex min-w-0 items-center gap-0.5 type-caption text-ink-tertiary">
                <MapPin size={ICON.xs} className="shrink-0" />
                <span className="truncate">{shortAddress(ev.location_text)}</span>
              </span>
            )}
            {status && <Badge color={status.color}>{status.name}</Badge>}
          </span>
        )
      }

      /* בשבוע יש לכל יום עמודה שלמה בגובה המסך, ולכן האירוע הוא כרטיס שאומר
         בעצמו את מה שבחודש מחכה בריחוף. בטלפון העמודה צרה מדי — שם נשאר הצ׳יפ. */
      if (arg.view.type === 'dayGridWeek' && !isMobile) {
        return (
          <span
            onContextMenu={(e) => openMenu(e, contextItems)}
            className={cx(
              'vl-cal-chip flex min-w-0 flex-col gap-1 rounded-lg border-s-[3px] border-s-[var(--chip)] p-2',
              'transition-[background,box-shadow] duration-150 hover:shadow-md',
              cancelled && 'opacity-60 saturate-50',
            )}
            style={chipColor}
          >
            <span className="flex min-w-0 items-start gap-1">
              <span className={cx('min-w-0 flex-1 whitespace-normal type-body font-bold leading-5', cancelled && 'line-through')}>
                {label}
              </span>
              {approved && (
                <Check size={ICON.sm} strokeWidth={3} className="mt-0.5 shrink-0" aria-label="מאושר לביצוע" />
              )}
            </span>
            {ev.customers && (
              <span className="flex min-w-0 items-center gap-1.5 type-caption">
                <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: ev.customers.color }} />
                <span className="truncate">{ev.customers.name}</span>
              </span>
            )}
            {ev.location_text && (
              <span className="flex min-w-0 items-start gap-1 type-caption opacity-80">
                <MapPin size={ICON.xs} className="mt-0.5 shrink-0" />
                <span className="min-w-0 whitespace-normal">{shortAddress(ev.location_text)}</span>
              </span>
            )}
            {ev.truck_count != null && ev.truck_count > 0 && (
              <span className="flex items-center gap-1 type-caption opacity-80">
                <Truck size={ICON.xs} className="shrink-0" />
                {ev.truck_count === 1 ? 'משאית אחת' : `${ev.truck_count} משאיות`}
              </span>
            )}
            {status && <span className="type-caption font-semibold">{status.name}</span>}
          </span>
        )
      }

      return (
        <Tooltip
          placement="bottom"
          content={
            <span className="block space-y-1 py-0.5">
              <span className="block font-bold">{label}</span>
              {ev.customers && <span className="block opacity-90">{ev.customers.name}</span>}
              {ev.location_text && (
                <span className="flex items-center gap-1 opacity-80">
                  <MapPin size={ICON.xs} className="shrink-0" />
                  {shortAddress(ev.location_text)}
                </span>
              )}
              {ev.truck_count != null && (
                <span className="flex items-center gap-1 opacity-80">
                  <Truck size={ICON.xs} className="shrink-0" />
                  {ev.truck_count} משאיות
                </span>
              )}
              {ev.volume_m != null && <span className="block opacity-80">נפח {ev.volume_m}</span>}
              {status && <span className="block opacity-80">● {status.name}</span>}
              {approved && <span className="block font-semibold">✓ מאושר לביצוע</span>}
              {ev.event_number && <span className="block opacity-60">#{ev.event_number}</span>}
            </span>
          }
        >
          <span
            onContextMenu={(e) => openMenu(e, contextItems)}
            className={cx(
              // `vl-cal-chip` is the handle the day popover styles itself by:
              // inside it the chip is a row you read, not a marker in a 50px cell
              'vl-cal-chip group/ev relative flex h-full min-w-0 items-center gap-1 overflow-hidden rounded-md',
              'transition-[filter,box-shadow] duration-150 hover:shadow-md',
              // every pixel of a phone's month cell belongs to the name: the
              // chip shrinks to a marker so two or three of them fit a cell
              isMobile ? 'px-1 py-0.5 max-sm:rounded-sm max-sm:px-0.5 max-sm:py-0' : 'px-1.5 py-1',
              // a cancelled event is shown only when asked for, and when it is
              // shown it must never be mistaken for live work
              cancelled && 'opacity-60 saturate-50',
            )}
            style={chipColor}
          >
            {!isMobile && (
              <span aria-hidden className="h-3.5 w-[3px] shrink-0 rounded-full bg-[var(--chip)]" />
            )}
            {showCustomerDot && (
              <span
                aria-hidden
                className={cx('size-1.5 shrink-0 rounded-full', isMobile && 'max-sm:size-1')}
                style={{ background: ev.customers!.color }}
                title={ev.customers!.name}
              />
            )}
            {approved && (
              <Check
                size={isMobile ? 9 : ICON.xs}
                strokeWidth={3.5}
                className="shrink-0"
                aria-label="מאושר לביצוע"
              />
            )}
            <span
              className={cx(
                'min-w-0 flex-1 truncate type-caption font-semibold',
                isMobile && 'max-sm:text-[0.5rem] max-sm:leading-[0.8125rem]',
                cancelled && 'line-through',
              )}
            >
              {label}
            </span>
            {/* a month cell on a phone is ~50px wide — the name has to win it */}
            {!isMobile && ev.truck_count != null && ev.truck_count > 0 && (
              <span className="inline-flex shrink-0 items-center gap-0.5 type-caption font-bold tabular opacity-80">
                {ev.truck_count}
                <Truck size={ICON.xs} strokeWidth={STROKE} aria-label="משאיות" />
              </span>
            )}
            {/* no status dot: the chip itself is the status colour now */}
          </span>
        </Tooltip>
      )
    },
    [openMenu, navigate, toast, isMobile, customers.length, canOpenEvent, canFilter],
  )

  /* ── filter controls, shared by the desktop panel and the mobile sheet ─── */

  const filterControls = (
    <>
      <Input
        placeholder="חיפוש חופשי..."
        inputSize="sm"
        value={filters.q}
        onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value }))}
        aria-label="חיפוש אירועים"
      />
      {/* `customers_select` already scoped the list, so a filter over one
          option can only offer the filter you are already in */}
      {customers.length > 1 && (
        <Select
          selectSize="sm"
          value={filters.customer}
          onChange={(e) => setFilters((f) => ({ ...f, customer: e.target.value }))}
          aria-label="לקוח"
        >
          <option value="">כל הלקוחות</option>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      )}
      <Select
        selectSize="sm"
        value={filters.status}
        onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}
        aria-label="סטטוס"
      >
        <option value="">כל הסטטוסים</option>
        {statuses.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </Select>
      {cancelledStatus && (
        <div className="flex items-center sm:col-span-2 lg:col-span-1">
          <Switch
            checked={filters.showCancelled}
            onChange={(v) => setFilters((f) => ({ ...f, showCancelled: v }))}
            label={`הצגת אירועים בסטטוס "${cancelledStatus.name}"`}
          />
        </div>
      )}
      {savedFilters.length > 0 && (
        <Select
          selectSize="sm"
          value=""
          aria-label="פילטרים שמורים"
          onChange={(e) => {
            const f = savedFilters.find((s) => s.id === e.target.value)
            if (f) setFilters(readSavedFilters(f.filters))
          }}
        >
          <option value="">פילטרים שמורים...</option>
          {savedFilters.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </Select>
      )}
    </>
  )

  /* ── the header, minus its title on a phone ─────────────────────────────
     The bottom bar already says "לוח שנה" and the screen is unmistakably a
     calendar, so on a phone the title and its event count are two rows of
     glass between the toolbar and the grid. The actions and the active-filter
     chips stay — those are controls, not labels. */

  const headerActions = (
    <>
      {/* on a phone the three view buttons would take a toolbar row of
          their own — they fold into a menu next to "סינון" instead */}
      {isMobile && (
        <Popover
          trigger={({ toggle, ...aria }) => (
            <Button size="sm" variant="secondary" onClick={toggle} {...aria}>
              <CalendarDays size={ICON.sm} strokeWidth={STROKE} />
              {VIEWS.find((v) => v.key === view)?.label ?? 'תצוגה'}
              <ChevronDown size={ICON.sm} strokeWidth={STROKE} />
            </Button>
          )}
        >
          {(close) => (
            <>
              <MenuLabel>תצוגה</MenuLabel>
              {VIEWS.map((v) => (
                <MenuItem
                  key={v.key}
                  icon={<v.icon size={ICON.sm} />}
                  shortcut={view === v.key ? <Check size={ICON.sm} /> : undefined}
                  onClick={() => {
                    changeView(v.key)
                    close()
                  }}
                >
                  {v.label}
                </MenuItem>
              ))}
            </>
          )}
        </Popover>
      )}
      {canFilter && (
        <Button
          size="sm"
          variant={activeFilters.length > 0 ? 'outlined' : 'secondary'}
          onClick={() => setFiltersOpen((v) => !v)}
          aria-expanded={filtersOpen}
        >
          <Filter size={ICON.sm} strokeWidth={STROKE} />
          סינון
          {activeFilters.length > 0 && (
            <span className="inline-flex size-4 items-center justify-center rounded-full bg-primary type-caption font-bold tabular text-on-primary">
              {activeFilters.length}
            </span>
          )}
        </Button>
      )}
      {canFilter && has(PERM.CALENDAR_SAVE_FILTERS) && (
        <IconButton
          label="שמירת הסינון הנוכחי"
          size="sm"
          onClick={() => void saveFilter()}
          disabled={activeFilters.length === 0}
        >
          <Save size={ICON.md} strokeWidth={STROKE} />
        </IconButton>
      )}
      {canCreateEvent() && (
        <Button size="sm" variant="primary" onClick={() => setEventModal(true)}>
          <Plus size={ICON.sm} strokeWidth={STROKE} />
          אירוע חדש
        </Button>
      )}
    </>
  )

  const headerExtras = !canFilter ? null : (
    <>
      {/* active-filter chips stay visible even when the panel is folded */}
      {activeFilters.length > 0 && (
        <div className="scroll-row gap-1.5 sm:flex-wrap">
          {activeFilters.map((k) => (
            <span
              key={k}
              className="scroll-row-item inline-flex items-center gap-1 rounded-full border border-primary-border bg-primary-subtle py-0.5 pe-1 ps-2 type-caption font-medium text-primary-text"
            >
              <span className="opacity-70">{FILTER_LABELS[k]}:</span>
              <span className="max-w-40 truncate">{filterValueLabel(k)}</span>
              <button
                onClick={() => clearFilter(k)}
                aria-label={`הסרת סינון ${FILTER_LABELS[k]}`}
                className="rounded-full p-0.5 opacity-60 transition-opacity hover:opacity-100"
              >
                <X size={11} />
              </button>
            </span>
          ))}
          <button
            onClick={() => setFilters(emptyFilters)}
            className="scroll-row-item rounded-md px-2 py-0.5 type-caption text-ink-tertiary transition-colors hover:bg-hover hover:text-ink"
          >
            ניקוי הכל
          </button>
        </div>
      )}
    </>
  )

  return (
    /* ‏המסך הוא עמודה בגובה החלון: הכותרת, המקרא ושורת הסינון לוקחות את מה
       שהן צריכות, והלוח מקבל את כל מה שנשאר. `min-h-full` ולא `h-full` —
       במסך נמוך, כשגם אחרי שהלוח התכווץ אין מקום למקרא, העמוד עדיין יכול
       לגלול במקום לדחוס. הריפוד לפס הניווט התחתון מגיע מ-`main` ב-AppLayout,
       ולכן אין כאן `pb-shell` משלו — הוא היה נספר פעמיים ומחזיר גלילה. */
    <div className="vl-fresh flex min-h-full flex-col gap-4">
      {promptDialog}
      {menu}

      {isMobile ? (
        <Hero className="vl-hero-bar shrink-0 space-y-3 px-2 py-2.5">
          <div className="flex w-full flex-wrap items-center gap-1.5">{headerActions}</div>
          {headerExtras}
        </Hero>
      ) : (
        <Hero className="vl-hero-bar shrink-0 px-5 py-4">
        <PageHeader
          title={<span className="text-2xl font-bold tracking-tight">לוח שנה</span>}
          subtitle={period ? `${filtered.length} אירועים בתקופה המוצגת` : 'טוען...'}
          actions={headerActions}
        >
          {headerExtras}
        </PageHeader>
        </Hero>
      )}

      {/* on desktop the panel unfolds in place; on mobile it becomes a dialog
          so it can never push the calendar off the bottom of the screen */}
      {canFilter && filtersOpen && !isMobile && (
        <div className="surface grid shrink-0 animate-slide-up gap-2 p-3 sm:grid-cols-2 lg:grid-cols-4">{filterControls}</div>
      )}

      <Modal
        open={canFilter && filtersOpen && isMobile}
        onClose={() => setFiltersOpen(false)}
        title="סינון אירועים"
        description={`${filtered.length} אירועים מוצגים`}
        footer={
          <>
            <Button onClick={() => setFilters(emptyFilters)} disabled={activeFilters.length === 0}>
              ניקוי
            </Button>
            <Button variant="primary" onClick={() => setFiltersOpen(false)}>
              הצגה
            </Button>
          </>
        }
      >
        <div className="grid gap-3">{filterControls}</div>
      </Modal>

      {/* not `overflow-hidden`: the day's popover ("+2") is portalled inside
          this card and a day in the last row would have it clipped away */}
      <div
        ref={swipeRef}
        /* ‏הכרטיס הוא מה שנמתח: `flex-1` לוקח את כל הגובה שנשאר מהעמודה.
           ה-`min-h` הוא מה שמרשה לו גם להתכווץ מתחת לגובה התוכן שלו —
           בלעדיו הלוח היה דוחף את המקרא מתחת לקצה המסך — אבל לא עד אינסוף:
           מתחת ל-24rem חודש כבר לא קריא, ומשם העמוד גולל במקום לדחוס. */
        className="vl-calendar surface relative flex min-h-96 flex-1 flex-col p-2 sm:p-3 touch-pan-y"
        {...swipeHandlers}
      >
        {/* thin top progress line instead of a spinner that blanks the grid */}
        <div
          aria-hidden
          className={cx(
            'pointer-events-none absolute inset-x-3 top-0 h-0.5 rounded-b-full bg-primary transition-opacity duration-200',
            isFetching ? 'animate-shimmer opacity-100' : 'opacity-0',
          )}
        />
        {/* the phone's toolbar: the period's name, and nothing else — moving
            between periods is the swipe. "היום" is the one jump a swipe cannot
            make in one gesture, so it appears only once you have swiped away
            from the period today is in, and leaves again when you are back. */}
        {isMobile && (
          <div className="mb-2 flex shrink-0 items-center justify-center gap-2 px-1">
            <h2 className="truncate type-title font-bold">{nav.title}</h2>
            {!nav.showsToday && (
              <button
                onClick={() => calRef.current?.getApi().today()}
                className="shrink-0 rounded-full border border-line px-2.5 py-0.5 type-caption font-medium text-primary-text transition-colors hover:bg-hover"
              >
                היום
              </button>
            )}
          </div>
        )}
        {/* the clip is only on while the grid is off its mark: with it on for
            good, a day's "+2" popover in the last row would be cut away */}
        {eventsError != null ? (
          <ErrorState error={eventsError} onRetry={() => void refetchEvents()} />
        ) : (
        <div className={cx('min-h-0 flex-1', swiping && 'overflow-hidden')}>
          {/* ‏שרשרת הגובה עד ל-FullCalendar: `height="100%"` נמדד מול ההורה
              הישיר, ולכן גם מסילת הגרירה חייבת להיות בגובה מלא */}
          <div className="h-full" style={trackStyle}>
            <FullCalendar
              ref={calRef}
              plugins={[dayGridPlugin, listPlugin, interactionPlugin]}
              initialView={restored?.view ?? 'dayGridMonth'}
              /* ‏0162: החזרה מאירוע נוחתת על החודש שיצאו ממנו */
              initialDate={restored?.date}
              // on a phone the grid carries its own title above, and the swipe
              // replaces prev/next — the toolbar is a row the month can have back
              headerToolbar={
                isMobile
                  ? false
                  : {
                      start: 'prev,next today',
                      center: 'title',
                      end: 'dayGridMonth,dayGridWeek,listMonth',
                    }
              }
              buttonText={{ month: 'חודש', week: 'שבוע', day: 'יום', list: 'סדר יום', today: 'היום' }}
              locale={heLocale}
              direction="rtl"
              /* ‏"auto" נתן ללוח לגדול לפי התוכן והשאיר חצי מסך ריק מתחתיו.
                 עכשיו הוא ממלא את הגובה שהכרטיס נותן לו: שורות השבוע נמתחות
                 יחד, ואם גם הגובה המינימלי של השורות לא נכנס (מסך נמוך,
                 "סדר יום" ארוך) — הגלילה היא בתוך הלוח, לא של העמוד. */
              height="100%"
              /* ‏רשת החודש נפרשת לפי מה שהחודש צריך, ולא לשש שורות תמיד:
                 שורה שכל שבעת ימיה שייכים לחודש שכן אינה מציגה דבר מהחודש
                 הזה — לא אירועים ולא חגים — והיא רק שורה ריקה שגונבת גובה
                 מהשאר. הימים השכנים שמשלימים את השבוע הראשון והאחרון
                 נשארים, כדי שהשבוע עצמו לא ייקטע באמצע. */
              fixedWeekCount={false}
              editable={canEdit}
              eventStartEditable={canEdit}
              eventDurationEditable={false}
              events={calEvents}
              eventContent={renderEvent}
              eventDrop={onDrop}
              datesSet={(info) => {
                /* ‏`currentEnd` הוא הבוקר שאחרי התקופה — יום אחורה, וזה
                   התאריך האחרון ששייך לה. השאילתה נשענת על אותם גבולות:
                   מה שלא מוצג גם לא נשלף. */
                const lastDay = new Date(info.view.currentEnd)
                lastDay.setDate(lastDay.getDate() - 1)
                setPeriod({ from: toISODate(info.view.currentStart), to: toISODate(lastDay) })
                setView(info.view.type as ViewKey)
                const now = new Date()
                // the *period* the view is on (the month, the week), not the grid's
                // visible days — a month grid also shows a few of its neighbours'
                setNav({
                  title: info.view.title,
                  showsToday: now >= info.view.currentStart && now < info.view.currentEnd,
                })
              }}
              eventClick={(info) => {
                // חג הוא תווית, לא יעד
                if (info.event.extendedProps.holiday) return
                // ‏events.view הוא מפתח נפרד מ-calendar.view, ו-0067 §2 סגר
                // אותו לצוות בזמן שהשאיר להם את הלוח — כמו שעשה 0071 לקבלן.
                // בלי התנאי הזה כל לחיצה על צ׳יפ נוחתת על "אין הרשאה".
                if (!canOpenEvent) return
                navigate(`/events/${info.event.id}`)
              }}
              /* החג פותח את היום; אחריו האירועים בסדר הרגיל */
              eventOrder="holidayRank,start,-duration,allDay,title"
              /* היום עצמו נצבע, כדי שגם כשהצ׳יפ נבלע ב-"+3" עדיין רואים
                 שזה יום שאי אפשר לתכנן עליו עבודה */
              dayCellClassNames={(arg) => {
                const h = holidays.get(toISODate(arg.date))
                if (!h) return []
                return isDayOff(h) ? ['vl-holiday-day', 'vl-holiday-day-off'] : ['vl-holiday-day']
              }}
              /* החג צמוד למספר היום — שם, ובטלפון נקודה. ראה למעלה */
              dayCellContent={renderDayCell}
              dayHeaderContent={renderDayHeader}
              dateClick={
                isMobile
                  ? (info) => {
                      const h = holidays.get(info.dateStr.slice(0, 10))
                      if (h) toast.info(`${h.name} — ${KIND_LABEL[h.kind]}`)
                    }
                  : undefined
              }
              /* events, not rows: a cell shows three of them and says how many it
                 is holding back, rather than spending one of the three saying it.
                 ‏נשאר מספר ולא `true` גם עכשיו כשהתא נמתח: `true` מודד כמה
                 נכנסים בבטחה ומשאיר מקום ל-"+N", ובפועל הראה צ׳יפ אחד במקום
                 שלושה — פחות ממה שהתא באמת יכול להכיל. */
              dayMaxEvents={isMobile ? 3 : 4}
              /* "+2" and nothing else — "עוד 2" costs half the width of a cell on
                 a phone, and the number is the whole message */
              moreLinkContent={(arg) => `+${arg.num}`}
              moreLinkHint={(n) => `עוד ${n} אירועים ביום הזה`}
              /* the link opens the day itself: every event it has, in a panel over
                 the grid, each one still a tap away from its own screen */
              moreLinkClick="popover"
              dayPopoverFormat={{ weekday: 'long', day: 'numeric', month: 'long' }}
              noEventsContent={() => <EmptyState compact art="calendar" title="אין אירועים בטווח הזה" />}
            />
          </div>
        </div>
        )}
      </div>

      {/* the key to the grid's colours. Each entry is also the filter for its
          own status, and the cancelled one carries the toggle that reveals it
          — it is where you look when you wonder where a cancelled event went */}
      {statusLegend.length > 0 && (
        <div className="scroll-row shrink-0 gap-x-1 gap-y-1.5 px-1 sm:flex-wrap sm:gap-x-2">
          <span className="scroll-row-item type-overline pe-1">סטטוס</span>
          {statusLegend.map((s) => {
            const isCancelled = s.code === CANCELLED
            const hidden = isCancelled && !filters.showCancelled && filters.status !== s.id
            const active = filters.status === s.id
            return (
              <button
                key={s.id}
                onClick={() => setFilters((f) => ({ ...f, status: f.status === s.id ? '' : s.id }))}
                aria-pressed={active}
                className={cx(
                  'scroll-row-item inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 type-caption transition-colors',
                  active
                    ? 'border-primary-border bg-selected font-semibold text-ink'
                    : 'border-line bg-surface text-ink-secondary hover:bg-hover',
                  hidden && 'opacity-50',
                )}
              >
                <span
                  className="size-2 shrink-0 rounded-full"
                  style={{ background: s.color, opacity: hidden ? 0.5 : 1 }}
                />
                <span className={cx(hidden && 'line-through')}>{s.name}</span>
                {!hidden && <span className="tabular text-ink-tertiary">{s.count}</span>}
              </button>
            )
          })}
          {cancelledStatus && (
            <button
              onClick={() => setFilters((f) => ({ ...f, showCancelled: !f.showCancelled }))}
              className="scroll-row-item rounded-md px-2 py-0.5 type-caption text-primary-text transition-colors hover:bg-hover"
            >
              {filters.showCancelled ? 'הסתרת מבוטלים' : 'הצגת מבוטלים'}
            </button>
          )}
        </div>
      )}

      {/* a legend of one is not a legend — it just names the company you are
          already inside, which is what a client sees once RLS has scoped the rows */}
      {legend.length > 1 && (
        <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1.5 px-1">
          <span className="type-overline">לקוחות בתצוגה</span>
          {/* the customer's colour is the dot on the chip, not its fill */}
          {legend.map(([id, c]) => (
            <button
              key={id}
              onClick={() => setFilters((f) => ({ ...f, customer: f.customer === id ? '' : id }))}
              className={cx(
                'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 type-caption transition-colors',
                filters.customer === id
                  ? 'border-primary-border bg-selected font-semibold text-ink'
                  : 'border-line bg-surface text-ink-secondary hover:bg-hover',
              )}
            >
              <span className="size-2 shrink-0 rounded-full" style={{ background: c.color }} />
              {c.name}
              <span className="tabular text-ink-tertiary">{c.count}</span>
            </button>
          ))}
        </div>
      )}

      <EventFormModal open={eventModal} onClose={() => setEventModal(false)} />
      {confirmDialog}
    </div>
  )
}
