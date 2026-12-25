import { useMemo, useState } from 'react'
import type { LucideIcon } from 'lucide-react'
import { useNavigate, useParams } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Banknote,
  Boxes,
  Briefcase,
  Building2,
  Calendar,
  CalendarClock,
  Check,
  ChevronDown,
  Circle,
  ClipboardList,
  Clock,
  FileText,
  HardHat,
  ICON,
  LayoutGrid,
  List,
  Lock,
  LockOpen,
  MapPin,
  Navigation,
  Package,
  Paperclip,
  PartyPopper,
  Pencil,
  PencilLine,
  Phone,
  Plus,
  PlusCircle,
  ReceiptText,
  Rows3,
  STROKE,
  Trash2,
  Truck,
  User,
  Users,
  XCircle,
} from '../../components/ui/icons'
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  DataTable,
  EmptyState,
  LinkedText,
  LocationText,
  MenuItem,
  MenuLabel,
  PageHeader,
  Popover,
  ProgressBar,
  SegmentedControl,
  Select,
  SkeletonCard,
  ErrorState,
  SkeletonTable,
  StatusPill,
  cx,
  fmtMoney,
  useConfirm,
  useToast,
} from '../../components/ui'
import type { Column } from '../../components/ui'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../state/auth'
import { PERM } from '../../lib/permissions'
import { useCustomFormFields, useStatuses } from '../../lib/queries'
import { errorMessage } from '../../lib/errors'
import { fmtDate, fmtDateLong, fmtHours, fmtTime } from '../../lib/dates'
import { byTaskDateTime } from '../workboard/grouping'
import { usePageTitle } from '../../app/breadcrumbs'
import { EventFormModal } from './EventFormModal'
import { formatCustomValue } from './CustomFieldInput'
import { TaskDrawer, useCanOpenTaskCard } from '../tasks/TaskDrawer'
import { EventActivityLog } from './EventActivityLog'
import { lacksTravel, useEventTravelGaps } from '../pricing/travelGap'
import { TravelGapNote } from '../pricing/TravelGapNote'
import { EventQuoteModal } from './EventQuoteModal'
import { EventSpecsModal } from './EventSpecsModal'
import { CustomerSignatureModal } from './CustomerSignatureModal'
import { useEventSpecs } from './specQueries'
import { useSetEventSyncLock, useViperflowLink } from './furnitureQueries'
import { EventPaymentsCard } from '../finance/EventPaymentsCard'
import { EventWarehouseCard } from '../warehouse/EventWarehouseCard'
import { crewPeople, crewSize } from '../tasks/crew'
import { useCrewVisibility } from '../tasks/crewVisibility'
import { sumAddons, useEventPriceAddons } from '../pricing/addonQueries'
import { useEventSignatures } from './signatureQueries'
import { useEventViperflowTaskLinks } from '../tasks/viperflowTaskLinkQueries'
import { ViperflowTaskLinkButton } from '../tasks/ViperflowTaskLinkButton'
import { TaskApprovalControl } from './TaskApprovalControl'
import { approvalProgress, stateOf, type ApprovalChoice } from './taskApproval'
import { useEventTaskApprovals, useSetEventApproval, useSetTaskApproval } from './taskApprovalQueries'
import type { EventPriceAddon, EventRow, PerformedBy, WorkBoardRow } from '../../types/domain'

type TaskTab = 'all' | 'setup' | 'teardown' | 'other'
type TaskViewMode = 'cards' | 'table'

export default function EventDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const toast = useToast()
  const { has, hasAny, me, canViewField, showsEventField } = useAuth()
  const { confirm, dialog } = useConfirm()
  const [editOpen, setEditOpen] = useState(false)
  const [specsOpen, setSpecsOpen] = useState(false)
  const [signOpen, setSignOpen] = useState(false)
  const [quoteOpen, setQuoteOpen] = useState(false)
  const [taskDrawer, setTaskDrawer] = useState<{ open: boolean; taskId: string | null }>({ open: false, taskId: null })
  const [activeTab, setActiveTab] = useState<TaskTab>('all')
  const [viewMode, setViewMode] = useState<TaskViewMode>('cards')

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['events', 'one', id],
    queryFn: async () => {
      const [e, contact, sup] = await Promise.all([
        supabase
          .from('events')
          .select('*, customers(name, color, performed_by_enabled, quote_enabled, event_payments_enabled, warehouse_schedule_enabled), statuses(name, color)')
          .eq('id', id)
          .single(),
        supabase.from('event_contacts').select('*').eq('event_id', id).maybeSingle(),
        supabase.from('event_suppliers').select('supplier_id, suppliers(name)').eq('event_id', id),
      ])
      if (e.error) throw e.error
      return {
        event: e.data as EventRow,
        contact: contact.data as { contact_name: string | null; contact_phone: string | null } | null,
        /* ‏`suppliers` הוא nullable, וזו אינה הגנת יתר: הפוליסה על
           `event_suppliers` נגזרת מהאירוע, וזו שעל `suppliers` דורשת מפתח
           משלה. קבלן שרואה את האירוע מקבל את שורות הקישור בלי הספק שמאחוריהן,
           וקריאה עיוורת של `.name` היא בדיוק מה שהפיל לו את המסך. */
        suppliers: (sup.data ?? []) as unknown as {
          supplier_id: string
          suppliers: { name: string } | null
        }[],
      }
    },
  })

  /**
   * ‏0148: אותה עדשה של הלו״ז — קבלן שאינו מתכנן רואה רק משימות שפורסמו.
   * בלעדיה דף האירוע שנפתח *מהלו״ז* היה מציג לקבלן את הטיוטות שהלוח עצמו
   * זה עתה הסתיר ממנו. דו-כובע עם tasks.create/edit נשאר עם התמונה המלאה.
   */
  const contractorScheduleOnly =
    !!me?.profile.contractor_id && !has(PERM.TASKS_CREATE) && !has(PERM.TASKS_EDIT)

  const { data: tasks = [], isLoading: loadingTasks, error: tasksError, refetch: refetchTasks } = useQuery({
    queryKey: ['workboard', 'byEvent', id, contractorScheduleOnly],
    queryFn: async () => {
      let q = supabase
        .from('work_board_view')
        .select('*')
        .eq('event_id', id)
        /* התאריך ואז השעה. בלי השעה, הקמה ופירוק שנופלים על אותו יום חוזרים
           בסדר שרירותי — ובאירוע שבו הפירוק ב-06:00 וההקמה ב-18:00 המסך סיפר
           את היום הפוך. `DataTable` מחזיר את השורות כפי שהן כשאין מיון פעיל,
           ולכן זה לבדו מסדר את הטבלה. */
        .order('task_date')
        .order('onsite_start_time', { nullsFirst: false })
      if (contractorScheduleOnly) q = q.eq('status_code', 'assigned')
      const { data, error } = await q
      if (error) throw error
      return data as WorkBoardRow[]
    },
  })

  const { data: customFields } = useCustomFormFields(data?.event.customer_id ?? null)

  // רק בשביל המונה על הכפתור. המסך עצמו נטען כשהמודאל נפתח.
  const { data: specs = [] } = useEventSpecs(id ?? '', !!id && has(PERM.EVENTS_SPECS_VIEW))

  /* אירוע שהגיע מ-ViperFlow (0177). שורה אחת, והיא עונה על שתי שאלות:
     מה לכתוב בכותרת, וכמה שורות ריהוט יש לפתוח מאחורי כפתור המפרט. */
  const { data: viperflowLink = null } = useViperflowLink(id, !!id)

  /**
   * ראש צוות ההקמה — לא מפתח במרשם אלא תפקיד על משימת ההקמה של האירוע (0107),
   * נגזר מהמשימות שכבר נשלפו. השרת מכריע את אותו דבר ב-`is_event_setup_team_lead`,
   * וכאן זה רק מה שמחליט אם להציע את כפתור החתימה.
   */
  const isSetupLead =
    !!me?.profile.id && tasks.some((t) => t.task_type_code === 'setup' && t.team_lead_id === me.profile.id)
  // הקהל שעשוי לראות חתימות: מי שיש לו מפתח, ראש צוות ההקמה, או משתמש הלקוח
  // (שרואה רק את האירועים שלו ממילא). RLS היא השער האמיתי — זה רק חוסך שליפה.
  const signAudience =
    hasAny(PERM.EVENTS_SIGN_VIEW, PERM.EVENTS_SIGN_CAPTURE) ||
    isSetupLead ||
    me?.profile.user_kind === 'customer_user'
  const { data: signatures = [] } = useEventSignatures(id ?? '', !!id && signAudience)

  /* ‏0243: באירוע מ-ViperFlow ראש הצוות מבצע את ההקמה והפירוק — כולל חתימת
     הלקוח — בדף הביצוע של ViperFlow. RLS מחזירה רק את הקישורים שמותר לקורא
     לראות (ראש הצוות של המשימה, או `events.viperflow_task_link`). */
  const { data: taskLinks = [] } = useEventViperflowTaskLinks(id, !!id && !!viperflowLink)

  usePageTitle(data?.event.end_client_name ?? null)

  /**
   * תוספות המחיר של האירוע (0113) — הן ואת ההערה שמסבירה כל אחת מהן.
   *
   * שאילתה נפרדת ולא עמודה ב-`work_board_view`: התוספת היא רשימה ולא מספר,
   * וכל הנקודה שלה היא המשפט שנלווה לסכום. ‏RLS על `task_price_addons` היא
   * שמכריעה מי רואה מה, ולכן הלקוח מקבל כאן בדיוק את התוספות של האירוע שלו.
   */
  const { data: priceAddons = [] } = useEventPriceAddons(id ?? null, !!id && has(PERM.PRICING_VIEW))

  /* מחיר שחושב בלי זמן נסיעה (0197): אין פין, הפין מחוץ לאזורי התמחור, או
     מיקום ידני. השרת מחזיר שורה רק כשיש משימה שהמחיר שלה באמת תלוי בזה. */
  const travelGapIds = useMemo(() => (id ? [id] : []), [id])
  const { data: travelGaps } = useEventTravelGaps(travelGapIds, has(PERM.PRICING_VIEW))
  const travelGap = id ? travelGaps?.get(id) : undefined

  const pricing = useMemo(() => {
    const priced = tasks.filter((t) => t.customer_price != null)
    if (!priced.length && !priceAddons.length) return null
    const base = priced.reduce((sum, t) => sum + Number(t.customer_price), 0)
    return {
      rows: priced.map((t) => ({
        id: t.id,
        label: t.title || t.task_type_name,
        price: Number(t.customer_price),
        isManual: !!t.price_is_manual,
        noTravel: lacksTravel(travelGap, t),
        /* התוספות של אותה משימה יושבות מתחתיה, ולא בגוש נפרד: "המתנה בשער"
           היא משפט על ההקמה, ומי שקורא את השורה שלה צריך לראות אותו שם. */
        addons: priceAddons.filter((a) => a.task_id === t.id),
      })),
      /* תוספת על משימה שאין לה מחיר עדיין אינה נעלמת — היא נספרת בסך הכול
         ומקבלת שורה משלה מתחת לרשימה. */
      orphanAddons: priceAddons.filter((a) => !priced.some((t) => t.id === a.task_id)),
      total: base + sumAddons(priceAddons),
      unpriced: tasks.length - priced.length,
    }
  }, [tasks, priceAddons, travelGap])

  /* מנהל הקבלן רואה כמה הוא מקבל על האירוע: סכום התשלום על משימותיו, מתוך
     `contractor_price` שה-view כבר הגביל לתמחור שהוא רשאי לראות ולמשימות
     שהואצלו לקבלן שלו (0091). מוצג רק לקבלן — למשרד יש כרטיס תמחור הלקוח. */
  const isContractor = !!me?.profile.contractor_id
  const contractorPay = useMemo(() => {
    if (!isContractor) return null
    const rows = tasks.filter((t) => t.contractor_price != null)
    if (!rows.length) return null
    return {
      rows: rows.map((t) => ({
        id: t.id,
        label: t.title || t.task_type_name,
        price: Number(t.contractor_price),
      })),
      total: rows.reduce((sum, t) => sum + Number(t.contractor_price), 0),
    }
  }, [tasks, isContractor])

  const filteredTasks = useMemo(() => {
    if (activeTab === 'setup') return tasks.filter((t) => t.task_type_code === 'setup')
    if (activeTab === 'teardown') return tasks.filter((t) => t.task_type_code === 'teardown')
    if (activeTab === 'other') return tasks.filter((t) => t.task_type_code !== 'setup' && t.task_type_code !== 'teardown')
    return tasks
  }, [tasks, activeTab])

  const taskStats = useMemo(() => {
    const setupCount = tasks.filter((t) => t.task_type_code === 'setup').length
    const teardownCount = tasks.filter((t) => t.task_type_code === 'teardown').length
    const otherCount = tasks.length - setupCount - teardownCount
    /* אנשים ולא שורות שיבוץ (0162): ראש צוות שגם נוהג הוא אדם אחד, וכך גם
       עובד ששובץ גם כנהג. */
    const totalWorkers = tasks.reduce((sum, t) => sum + crewSize(t), 0)
    return { setupCount, teardownCount, otherCount, totalWorkers }
  }, [tasks])

  /* team / lead / contractor all read joins RLS empties for a reader who is
     not staff. An always-blank column reads as a broken table rather than as
     one that isn't theirs, so the key decides whether it exists. */
  const showStaffing = has(PERM.BOARD_VIEW_STAFFING)
  /**
   * ומה שהמפתח פותח, הקונפיגורציה של הלקוח עדיין יכולה לסגור.
   *
   * ‏`customer_board_fields` (0109) הוא המקום שבו מנהל המערכת כבר קבע ללקוח
   * מסוים ש"כמות עובדים", "צוות", "ראש צוות", "משך" ו"סיום בשטח" אינם שלו
   * לראות — והלו״ז כיבד את זה מהיום הראשון בעוד דף האירוע, שמצייר את אותם
   * נתונים בדיוק, המשיך להציג את כולם. ההכרעה נקראת מ-`useCrewVisibility`
   * כדי שכל המסכים יענו עליה אותו דבר. אצל המשרד `board_config` ריקה ולכן
   * דבר לא משתנה.
   */
  const crewShows = useCrewVisibility()
  // הלקוח אינו רואה את משבצת "צוות משובץ" — מי מבצע בשטח אינו עניינו של הלקוח.
  const isCustomerUser = me?.profile.user_kind === 'customer_user'
  /* אותו אריח, ושתי סיבות בלתי תלויות להעלים אותו: הלקוח, ומי שהצוות נסגר
     לו בקונפיגורציה. אריח שסופר אנשים ששמם אינו מוצג הוא חצי תשובה. */
  const showCrewTile = !isCustomerUser && crewShows.names

  // ‏0120: בורר "בוצע ע"י" מופיע רק אצל לקוח שהאפשרות מופעלת אצלו (ארקו).
  const performedByEnabled = !!data?.event.customers?.performed_by_enabled

  /* ‏0170: הצעת מחיר ללקוח הקצה — אותו דפוס בדיוק, דגל פר-לקוח ולא שם.
     בנוסף למפתח נדרש `pricing.view`: הצעה שנבנתה ממחירים שה-view מיסך
     למי שאינו רשאי לקרוא אותם היא מסמך שגוי, לא מסמך חלקי. */
  const quoteEnabled = !!data?.event.customers?.quote_enabled
  const canSendQuote = quoteEnabled && has(PERM.EVENTS_QUOTE_SEND) && has(PERM.PRICING_VIEW)
  /* ‏0205: תשלומים על האירוע — אותו דפוס, דגל פר-לקוח ולא שם. השרת עונה
     גם הוא `enabled: false` ללקוח שהמודול סגור לו; כאן זה רק חוסך שאילתה. */
  const showPayments = !!data?.event.customers?.event_payments_enabled && has(PERM.FINANCE_EVENT_PAYMENTS_VIEW)
  /* ‏0226: הכנה והחזרה במחסן, למי שרואה את לו״ז המחסן של הלקוח הזה.
     לא אצל מנהל מערכת (בקשת בעל המערכת): המחסן הוא של הלקוח (ארקו), ובדף
     האירוע זה רעש למשרד. אדמין מחזיק כל מפתח, ולכן ההכרעה כאן ולא במפתח;
     ‏`/warehouse` עצמו נשאר פתוח לו. */
  const showWarehouse =
    !!data?.event.customers?.warehouse_schedule_enabled && has(PERM.WAREHOUSE_VIEW) && !me?.profile.is_admin
  const canSetPerformedBy = !!me?.profile.is_admin || has(PERM.TASKS_EDIT) || isCustomerUser
  const setPerformedBy = useMutation({
    mutationFn: async ({ taskId, value }: { taskId: string; value: PerformedBy }) => {
      const { error } = await supabase.rpc('set_task_performed_by', { p_task_id: taskId, p_value: value })
      if (error) throw error
    },
    onSuccess: () => void refetchTasks(),
    onError: (e) => toast.error(errorMessage(e)),
  })
  /**
   * כרטיס המשימה הוא מסך עריכה, ואותו מפתח ששולט בו בלו״ז שולט בו גם כאן
   * (0079). בלעדיו שורת המשימה נשארת מה שהיא — מידע — ואינה מציעה לחיצה
   * שתיפתח למסך שאין בו מה לשנות.
   */
  /* ‏0108: כרטיס המשימה — פתיחה ויצירה כאחת — הוא של מנהל המערכת. */
  const canOpenTaskCard = useCanOpenTaskCard()
  const canOpenTask = has(PERM.BOARD_OPEN_TASK) && canOpenTaskCard
  /* משימה חדשה נפתחת באותו כרטיס, ולכן היא הולכת אחריו. */
  const canCreateTask = has(PERM.TASKS_CREATE) && canOpenTaskCard
  /** סכומי כסף הם מפתח, ולא "מה שיש בנתונים": בלעדיו הכרטיס אינו קיים */
  const canSeePricing = has(PERM.PRICING_VIEW)
  /**
   * אישור לביצוע (0109) — של מנהל המערכת, ולא של מפתח.
   *
   * ‏`set_event_approved` דוחה כל אחד אחר, וטריגר חוסם כתיבה ישירה לעמודה,
   * ולכן המתג כאן אינו השער אלא רק הדלת: מי שאינו אדמין פשוט לא רואה אותו.
   */
  const isAdmin = !!me?.profile.is_admin
  /**
   * ‏0244: האישור הוא פר משימה, והכפתור למעלה חל על כל משימות וייפר באירוע.
   * ‏`events.approved_at` = כולן מאושרות; השרת שומר אותו כך. "לא מאושר"
   * מעביר את המשימה לביצוע ארקו — רק אצל לקוח שמבצע בעצמו (`performed_by_enabled`).
   */
  const { data: approvals = [] } = useEventTaskApprovals(id)
  const approvalOf = useMemo(() => new Map(approvals.map((a) => [a.id, a.approval])), [approvals])
  const progress = approvalProgress(approvals)
  const showTaskApproval = performedByEnabled && (isAdmin || isCustomerUser)
  const setTaskApproval = useSetTaskApproval(id)
  const setEventApproval = useSetEventApproval(id)
  const approvalBusy = setTaskApproval.isPending || setEventApproval.isPending

  const changeTaskApproval = async (taskId: string, choice: ApprovalChoice) => {
    if (
      choice === 'declined' &&
      !(await confirm(
        'המשימה תעבור לביצוע ארקו: המחיר יתאפס, השיבוצים של וייפר יוסרו והיא תיעלם מהלו״ז. ' +
          'ארקו יקבלו התראה ויוכלו להחזיר אותה אליכם.',
        { title: 'לא מאושר לביצוע', confirmLabel: 'לא מאשר', tone: 'danger' },
      ))
    )
      return
    // המשימה האחרונה של וייפר שלא אושרה — האירוע כולו יוצא מהראייה שלנו.
    const lastViperTask = choice === 'declined' && progress.total <= 1
    setTaskApproval.mutate(
      { taskId, state: stateOf(choice) },
      {
        onSuccess: () => {
          toast.success(
            choice === 'declined'
              ? 'המשימה לא אושרה ועברה לארקו'
              : choice === 'approved'
                ? 'המשימה אושרה לביצוע'
                : 'המשימה חזרה להמתין לאישור',
          )
          if (lastViperTask) navigate('/events')
        },
        onError: (e) => toast.error(errorMessage(e)),
      },
    )
  }

  const approveEvent = (on: boolean) =>
    setEventApproval.mutate(on ? 'approved' : null, {
      onSuccess: () => toast.success(on ? 'האירוע אושר לביצוע' : 'האישור בוטל'),
      onError: (e) => toast.error(errorMessage(e)),
    })

  const declineEvent = async () => {
    if (
      !(await confirm(
        'כל משימות וייפר באירוע יעברו לביצוע ארקו, והאירוע ייעלם לכם מהלו״ז ומלוח השנה. ' +
          'ארקו יקבלו התראה ויוכלו להחזיר משימות אליכם.',
        { title: 'האירוע לא מאושר לביצוע', confirmLabel: 'לא מאשר', tone: 'danger' },
      ))
    )
      return
    setEventApproval.mutate('declined', {
      onSuccess: () => {
        toast.success('האירוע לא אושר והועבר לארקו')
        navigate('/events')
      },
      onError: (e) => toast.error(errorMessage(e)),
    })
  }

  /**
   * עצירת הסנכרון מ-ViperFlow לאירוע הזה (0204). אותו מפתח שמנהל את החיבור
   * ומריץ משלוחים מחדש — הנעילה היא הכרעה על מה ש-ViperFlow רשאי לכתוב,
   * לא עריכה של האירוע. השרת דוחה כל אחד אחר; כאן זו רק הדלת.
   */
  const syncLocked = !!viperflowLink?.sync_locked_at
  const canLockSync = !!viperflowLink && has(PERM.INTEGRATIONS_MANAGE)
  const setSyncLock = useSetEventSyncLock(id)
  const toggleSyncLock = async () => {
    const lock = !syncLocked
    const ok = await confirm(
      lock
        ? 'כל עוד הסנכרון עצור, שום דבר מההזמנה ב-ViperFlow לא ישנה את האירוע: לא סכומים, לא שעות, לא כמויות, לא סטטוס ולא מפרט. המפרט יוצג כפי שהוא שמור עכשיו, והסכומים (ריהוט חדש, ישן, כיסאות, פריטים חופשיים והובלות) ייפתחו לעריכה ידנית.'
        : 'הסנכרון יחודש, והאירוע יחזור למה שההזמנה ב-ViperFlow אומרת עכשיו — כולל סכומים, כמויות ומפרט. סכומים שנערכו ביד בזמן העצירה יוחלפו בנתונים מ-ViperFlow. עמלה שנקבעה ביד נשארת.',
      {
        title: lock ? 'עצירת הסנכרון לאירוע' : 'חידוש הסנכרון לאירוע',
        confirmLabel: lock ? 'עצירת סנכרון' : 'חידוש סנכרון',
        tone: lock ? 'danger' : 'primary',
      },
    )
    if (!ok) return
    setSyncLock.mutate(lock, {
      onSuccess: (r) =>
        toast.success(
          r.locked
            ? 'הסנכרון לאירוע נעצר'
            : r.caught_up
              ? 'הסנכרון חודש, והשינויים מ-ViperFlow הוחלו'
              : r.reapplied
                ? 'הסנכרון חודש, והנתונים מ-ViperFlow הוחלו מחדש'
                : 'הסנכרון חודש',
        ),
      onError: (e) => toast.error(errorMessage(e)),
    })
  }

  /* נגזר מהשאילתה ולא נבנה בתוך ה-JSX: `.map()` שם מייצר מערך חדש בכל
     רינדור, כלומר prop שמתחלף בלי ששום דבר השתנה. יושב מעל ה-early return
     כי hook מתחתיו הוא הפרה של rules-of-hooks. */
  const supplierIds = useMemo(() => (data?.suppliers ?? []).map((s) => s.supplier_id), [data])

  const columns = useMemo<Column<WorkBoardRow>[]>(
    () => [
      {
        key: 'type',
        header: 'משימה',
        width: 180,
        fixed: true,
        wrap: true,
        sortValue: (t) => t.title ?? t.task_type_name,
        render: (t) => <span className="font-medium">{t.title || t.task_type_name}</span>,
      },
      {
        key: 'date',
        header: 'תאריך',
        width: 110,
        sortValue: (t) => t.task_date,
        render: (t) => <span className="tabular">{fmtDate(t.task_date)}</span>,
      },
      {
        key: 'window',
        header: 'שעות בשטח',
        width: 130,
        sortValue: (t) => t.onsite_start_time,
        render: (t) => (
          <span className="tabular" dir="ltr">
            {fmtTime(t.onsite_start_time) || '—'}
            {crewShows.endTime && t.onsite_end_time ? `–${fmtTime(t.onsite_end_time)}` : ''}
          </span>
        ),
      },
      ...(crewShows.hours
        ? ([
            {
              key: 'hours',
              header: 'משך',
              width: 80,
              align: 'end',
              sortValue: (t) => t.hours_count,
              render: (t) => <span className="tabular">{fmtHours(t.hours_count) || '—'}</span>,
            },
          ] as Column<WorkBoardRow>[])
        : []),
      ...(crewShows.names ? ([{
        key: 'team',
        header: 'צוות',
        width: 150,
        render: (t) => {
          /* בלי ראש הצוות: יש לו עמודה משלו, ואדם אחד יושב במקום אחד (0162).
             המונה שלצדם סופר את כולם, ראש הצוות בכללם — זו כמות העובדים. */
          const names = crewPeople(t).map((p) => p.name)
          const count = crewSize(t)
          /* שמות מלאים ולא ראשי תיבות: מי שקורא את המסך הזה בשטח צריך לדעת
             את מי הוא פוגש, ו-"א.כ." אינו עונה על זה. */
          return count > 0 ? (
            <span className="flex flex-wrap items-center gap-1">
              {names.map((n) => (
                <span key={n} className="rounded bg-subtle px-1.5 py-px type-caption text-ink-secondary">
                  {n}
                </span>
              ))}
              {/* המונה הוא שדה בפני עצמו: לקוח שנסגר לו "כמות עובדים" ולא
                  "צוות" רואה את מי שמגיע, ולא כמה נדרשו. */}
              {crewShows.count && (
                <span className="type-caption tabular text-ink-tertiary">
                  {count}/{t.worker_count || '—'}
                </span>
              )}
            </span>
          ) : (
            <span className="type-caption text-ink-tertiary">לא שובץ</span>
          )
        },
      }] as Column<WorkBoardRow>[]) : []),
      {
        key: 'method',
        header: 'אופן ביצוע',
        width: 140,
        sortValue: (t) => t.execution_method_name,
        render: (t) => t.execution_method_name || <span className="text-ink-tertiary">—</span>,
      },
      ...(crewShows.lead
        ? ([
            {
              key: 'lead',
              header: 'ראש צוות',
              width: 130,
              sortValue: (t) => t.team_lead_name,
              render: (t) => t.team_lead_name || <span className="text-ink-tertiary">—</span>,
            },
          ] as Column<WorkBoardRow>[])
        : []),
      ...(showStaffing
        ? ([
            {
              key: 'contractor',
              header: 'קבלן',
              width: 130,
              sortValue: (t) => t.contractor_name,
              render: (t) => t.contractor_name || <span className="text-ink-tertiary">—</span>,
            },
          ] as Column<WorkBoardRow>[])
        : []),
      {
        key: 'status',
        header: 'סטטוס',
        width: 130,
        sortValue: (t) => t.status_name,
        render: (t) => <StatusPill color={t.status_color}>{t.status_name}</StatusPill>,
      },
      ...(performedByEnabled
        ? ([
            {
              key: 'performed_by',
              header: 'בוצע ע"י',
              width: 130,
              sortValue: (t) => t.performed_by,
              render: (t) => (
                <Select
                  selectSize="sm"
                  aria-label={'בוצע ע"י'}
                  value={t.performed_by}
                  disabled={!canSetPerformedBy || setPerformedBy.isPending}
                  onChange={(e) =>
                    setPerformedBy.mutate({ taskId: t.id, value: e.target.value as PerformedBy })
                  }
                >
                  <option value="viper">וייפר</option>
                  <option value="arko">ארקו</option>
                </Select>
              ),
            },
          ] as Column<WorkBoardRow>[])
        : []),
      ...(showTaskApproval
        ? ([
            {
              key: 'approval',
              header: 'אישור לביצוע',
              width: 150,
              sortValue: (t) => approvalOf.get(t.id) ?? '',
              render: (t) => (
                <span onClick={(e) => e.stopPropagation()}>
                  <TaskApprovalControl
                    approval={approvalOf.get(t.id)}
                    performedBy={t.performed_by}
                    editable={isAdmin}
                    canDecline={performedByEnabled}
                    disabled={approvalBusy}
                    onChange={(c) => void changeTaskApproval(t.id, c)}
                  />
                </span>
              ),
            },
          ] as Column<WorkBoardRow>[])
        : []),
      ...(pricing
        ? ([
            {
              key: 'price',
              header: 'מחיר ללקוח',
              width: 120,
              align: 'end',
              sortValue: (t) => t.customer_price,
              render: (t) =>
                t.customer_price == null ? (
                  <span className="text-ink-tertiary">—</span>
                ) : (
                  <span className="inline-flex items-center gap-1">
                    {lacksTravel(travelGap, t) && travelGap && <TravelGapNote reason={travelGap} compact />}
                    <span dir="ltr" className={cx('tabular font-medium', lacksTravel(travelGap, t) && 'text-error-text')}>
                      {fmtMoney(t.customer_price)}
                    </span>
                  </span>
                ),
            },
          ] as Column<WorkBoardRow>[])
        : []),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- changeTaskApproval נבנה בכל רינדור; מה שהוא קורא נמצא ברשימה
    [pricing, travelGap, showStaffing, crewShows, performedByEnabled, canSetPerformedBy, setPerformedBy,
     showTaskApproval, approvalOf, isAdmin, approvalBusy, progress.total],
  )

  if (isLoading || !data) {
    // ראה CustomerDetailPage: בלי זה כישלון טעינה נראה כטעינה שלא נגמרת.
    if (error) return <ErrorState error={error} onRetry={() => void refetch()} />
    return (
      <div className="space-y-4">
        <SkeletonCard lines={1} />
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-8">
            <SkeletonCard lines={6} />
            <SkeletonTable rows={5} cols={5} />
          </div>
          <div className="lg:col-span-4">
            <SkeletonCard lines={10} />
          </div>
        </div>
      </div>
    )
  }

  const { event, contact, suppliers } = data
  /** הספקים שהקורא באמת רשאי לקרוא את שמם — ראו ההערה בשאילתה. */
  const namedSuppliers = suppliers.filter((s) => s.suppliers)

  /**
   * מי הלקוח *במערכת*, כפי שהמנהל רואה אותו — עכשיו גם למי שאינו פותח את
   * מודול הלקוחות.
   *
   * שני מקורות ולא אחד: ההטמעה ‏`customers(...)` בשאילתת האירוע עוברת תחת
   * ‏`customers_select`, שדורשת `customers.view`, ולכן היא ריקה לעובד שטח.
   * ‏`work_board_view` נושא את אותה זהות בדיוק — שם וצבע — למי שרואה את
   * המשימה (0079), ולכן משימה של האירוע היא הנפילה הטבעית: מי שהגיע לכאן
   * בלי המפתח הגיע דרך שיבוץ, כלומר יש לו לפחות אחת.
   */
  const customer = event.customers ??
    (() => {
      const named = tasks.find((t) => t.customer_name)
      return named ? { name: named.customer_name!, color: named.customer_color } : null
    })()

  /**
   * ראש הצוות של האירוע הזה — לא מפתח במרשם אלא תפקיד על השורה: אותו אדם
   * הוא ראש צוות באירוע אחד ועובד מן השורה בבא (0082). הוא נגזר מהמשימות
   * שכבר נשלפו, ולכן אין כאן שאילתה נוספת; השרת מכריע את אותו דבר בעצמו
   * ב-`app.is_event_team_lead`, וכאן זה רק מה שמצויר.
   */
  const isEventLead = !!me?.profile.id && tasks.some((t) => t.team_lead_id === me.profile.id)
  const canSeeLog = has(PERM.EVENTS_ACTIVITY_LOG) || isEventLead
  const canSeeContact = canViewField('event', 'contact_phone') || isEventLead

  /* החתמת לקוח (0107): הכפתור לראש צוות ההקמה, למנהל המערכת, וללקוח — ולא
     לעובד מן השורה ולא לרכז אקראי. `has()` מחזיר true לאדמין על כל מפתח. */
  const isEventCustomerUser =
    me?.profile.user_kind === 'customer_user' && me?.profile.customer_id === event.customer_id
  /* ‏0243: באירוע שמגיע מ-ViperFlow אין החתמה כאן — היא בדף הביצוע של ViperFlow
     (השרת חוסם גם הוא, `event_signatures_insert`). חתימה שכבר נקלטה נשארת
     גלויה, ולכן הכפתור נשאר רק כשיש מה לראות. */
  const fromViperflow = !!viperflowLink
  const signAllowed = has(PERM.EVENTS_SIGN_CAPTURE) || isSetupLead || isEventCustomerUser
  const canCaptureSignature = !fromViperflow && signAllowed
  const canViewSignature = fromViperflow
    ? signatures.length > 0 && (signAllowed || has(PERM.EVENTS_SIGN_VIEW))
    : canCaptureSignature || has(PERM.EVENTS_SIGN_VIEW)

  const remove = async () => {
    if (
      !(await confirm('למחוק את האירוע וכל המשימות שלו? ניתן לשחזר מסל המיחזור.', {
        title: 'מחיקת אירוע',
        confirmLabel: 'מחיקה',
      }))
    )
      return
    const { error } = await supabase.rpc('soft_delete', { p_table: 'events', p_id: event.id })
    if (error) return toast.error(errorMessage(error))
    /* מאז 0209 מחיקת אירוע מוחקת גם את משימותיו — הלו״ז, לוח השנה והדשבורד
       צריכים לשמוע על זה בלשונית הזו ולא לחכות לשידור החי. */
    const refresh = () =>
      ['events', 'workboard', 'calendar', 'dashboard', 'tasks'].forEach(
        (k) => void qc.invalidateQueries({ queryKey: [k] }),
      )
    const eventId = event.id
    toast.success('האירוע נמחק', {
      undo: has(PERM.EVENTS_RESTORE)
        ? async () => {
            const { error: e2 } = await supabase.rpc('soft_delete', {
              p_table: 'events',
              p_id: eventId,
              p_restore: true,
            })
            if (e2) return toast.error(errorMessage(e2))
            refresh()
            toast.success('האירוע שוחזר')
            navigate(`/events/${eventId}`)
          }
        : undefined,
    })
    refresh()
    navigate('/events')
  }

  /* מתי — בשורה הראשונה; כמה ואיך — מתחתיה, בטון משני. */
  const sectionLine = (t: WorkBoardRow) => {
    const when = [fmtDate(t.task_date), fmtTime(t.onsite_start_time)].filter(Boolean).join(' · ')
    const how = [
      crewShows.count && t.worker_count ? `${t.worker_count} עובדים` : null,
      crewShows.hours && t.hours_count != null ? `${fmtHours(t.hours_count)} שעות` : null,
      t.execution_method_name,
    ]
      .filter(Boolean)
      .join(' · ')
    if (!when && !how) return null
    return (
      <>
        {when && <span className="block tabular">{when}</span>}
        {how && <span className="block type-caption tabular text-ink-tertiary">{how}</span>}
      </>
    )
  }

  /**
   * שורת סיכום לכל משימה, לפי מי שקודם.
   *
   * הסדר "הקמה ואז פירוק" נכון כמעט תמיד, ולכן הוא היה מקובע — אבל כשהשניים
   * נופלים על אותו יום הוא מקובע גם כשהוא הפוך: פירוק ב-06:00 של ציוד מאתמול
   * והקמה ב-18:00 לערב הם יום אחד שמתחיל בפירוק. המיון הוא כרונולוגי לגמרי
   * (תאריך ואז שעה), ולכן בתאריכים שונים הוא ממילא נותן את הסדר המוכר.
   *
   * ‏`byTaskDateTime` הוא אותו כלל שהלו״ז ממיין בו את היום — שם שעה חסרה
   * שוקעת לתחתית, וכאן זה אומר שמשימה בלי שעה יורדת למטה.
   *
   * **שורה לכל משימה, ולא שתיים.** עד כאן זה היה זוג מקובע עם `find` על שני
   * הקודים, ולכן אירוע עם משימה שלישית — או עם הקמה שנייה — הציג במיכל הזה
   * פחות ממה שהמונה שמעליו סופר. התווית היא הכותרת כשיש, ואחרת שם סוג
   * המשימה; משימה שנייה מאותו סוג מקבלת מספר סידורי כדי ששתי שורות לא
   * ייקראו כאותה שורה.
   */
  /* בלי useMemo: הקטע הזה יושב אחרי היציאות המוקדמות של הקומפוננטה, והוק
     שנקרא אחרי `return` מותנה נקרא בסדר שונה בין רינדורים. */
  const sectionRows: [string, React.ReactNode][] = (() => {
    const seen = new Map<string, number>()
    return [...tasks].sort(byTaskDateTime).map((t) => {
      const base = t.title?.trim() || t.task_type_name || 'משימה'
      const n = (seen.get(base) ?? 0) + 1
      seen.set(base, n)
      return [n > 1 ? `${base} ${n}` : base, sectionLine(t)] as [string, React.ReactNode]
    })
  })()

  /* The same rule that shapes the form shapes the read view: a field the
     reader's company configured off, or their field permissions hide, should
     not reappear here. `showsEventField` answers both at once. */
  const show = showsEventField

  const info: [string, React.ReactNode][] = [
    [
      'לקוח במערכת',
      customer ? (
        <span key="customer" className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-full" style={{ background: customer.color ?? undefined }} />
          {customer.name}
        </span>
      ) : null,
    ],
    ['שם לקוח האירוע', event.end_client_name],
    ...(show('event_number') ? ([['מספר אירוע', event.event_number]] as [string, React.ReactNode][]) : []),
    /* השדה נבנה רק כשיש כתובת — אלמנט הוא תמיד "לא ריק" מבחינת הפילטר למטה,
       ובלעדי התנאי הזה הייתה נשארת שורת "מיקום" ריקה */
    ...(show('location') && event.location_text
      ? ([['מיקום', <LocationText key="location" value={event.location_text} />]] as [
          string,
          React.ReactNode,
        ][])
      : []),
    ...(show('location_notes')
      ? ([['הערות למיקום', event.location_notes]] as [string, React.ReactNode][])
      : []),
    ...(show('volume_m') ? ([['נפח במטר', event.volume_m]] as [string, React.ReactNode][]) : []),
    ...(show('truck_count') ? ([['כמות משאיות', event.truck_count]] as [string, React.ReactNode][]) : []),
    ...(canSeeContact
      ? ([
          ['איש קשר', contact?.contact_name],
          [
            'טלפון איש קשר',
            contact?.contact_phone ? (
              <a key="phone" href={`tel:${contact.contact_phone}`} dir="ltr" className="text-primary-text hover:underline">
                {contact.contact_phone}
              </a>
            ) : null,
          ],
        ] as [string, React.ReactNode][])
      : []),
    ...sectionRows,
    ...(show('notes') ? ([['הערות', event.notes]] as [string, React.ReactNode][]) : []),
    /* the customer's own fields, under the same rule as everything above */
    ...(customFields
      .filter((f) => show(f.field_key))
      .map((f) => [f.label_he, formatCustomValue(f, event.custom_fields?.[f.field_key])]) as [
      string,
      React.ReactNode,
    ][]),
  ]

  const addons = show('addons')
    ? [
        event.no_parking && 'אין חניה',
        event.porterage && 'סבלות',
        event.supplier_pickup && 'איסוף מספקים',
      ].filter(Boolean)
    : []

  return (
    <div className="vl-fresh space-y-5">
      {dialog}

      {/* ‏`data-theme` על הראש בלבד: כל מה שבתוכו נצבע בטוקנים של הכהה */}
      <div data-theme="dark" className="vl-hero px-5 py-5 sm:px-7 sm:py-6">
      <HeroRoad />
      <PageHeader
        titleClassName="sm:min-w-96"
        title={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[1.625rem] leading-9 sm:text-[2rem] sm:leading-10">
            {event.end_client_name || 'אירוע'}
            {/* גובה שורה משלו: בתוך הכותרת הגדולה הפיל ירש ממנה את קו הבסיס וירד נמוך */}
            <span className="inline-flex items-center text-xs leading-4 tracking-normal">
              <StatusPicker event={event} />
            </span>
            {/* ‏0109: מה שמנהל המערכת אישר, כל מי שרואה את האירוע קורא —
                ובראשם הלקוח, שזו כל הסיבה שהסימון קיים. */}
            {event.approved_at && (
              <Badge tone="success">
                <Check size={ICON.xs} strokeWidth={STROKE} />
                מאושר לביצוע
              </Badge>
            )}
            {/* ‏0244: אושר בחלקו — כמה ממשימות וייפר כבר מאושרות. */}
            {!event.approved_at && progress.approved > 0 && (
              <Badge tone="neutral">
                <Check size={ICON.xs} strokeWidth={STROKE} />
                {`אושרו ${progress.approved} מתוך ${progress.total}`}
              </Badge>
            )}
          </span>
        }
        subtitle={
          <span className="mt-2 mb-2 flex flex-wrap items-center gap-x-5 gap-y-1.5 type-body text-ink-secondary">
            {/* הכותרת היא שם לקוח האירוע — מי שהזמין בפועל — ומתחתיה הלקוח
                *במערכת*, כי שני אירועים באותו שם קצה יכולים להיות של שני
                לקוחות, וזה ההקשר שהעובד בשטח צריך לפני כל היתר. */}
            {customer && (
              <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                <span
                  className="size-2.5 shrink-0 rounded-full ring-2 ring-white/70"
                  style={{ background: customer.color ?? undefined }}
                />
                {customer.name}
              </span>
            )}
            <HeaderFact icon={<Calendar size={ICON.sm} strokeWidth={STROKE} />}>{fmtDateLong(event.event_date)}</HeaderFact>
            {event.location_text && (
              <HeaderFact icon={<MapPin size={ICON.sm} strokeWidth={STROKE} />}>
                <LocationText value={event.location_text} />
              </HeaderFact>
            )}
            {event.event_number && <span className="tabular">אירוע #{event.event_number}</span>}
            {/* מאיפה האירוע הגיע. רק כשהוא לא נוצר כאן — לרוב האירועים
                במערכת אין קישור, ושורת כותרת אינה מקום להערות שקטות. */}
            {viperflowLink && (
              <span className="tabular">
                מ-ViperFlow{viperflowLink.order_number ? ` · הזמנה ${viperflowLink.order_number}` : ''}
              </span>
            )}
            {/* ‏0204: נאמר לכל מי שרואה את הקישור, ולא רק למי שרשאי לשחרר —
                אירוע שלא זז אחרי שינוי בהזמנה נראה אחרת כמו תקלה. */}
            {syncLocked && (
              <Badge tone="warning">
                <Lock size={ICON.xs} strokeWidth={STROKE} />
                הסנכרון עצור
              </Badge>
            )}
          </span>
        }
        actions={
          <>
            {has(PERM.EVENTS_SPECS_VIEW) && (
              <Button size="sm" onClick={() => setSpecsOpen(true)}>
                <Paperclip size={ICON.sm} strokeWidth={STROKE} />
                מפרט
                {specs.length > 0 && <Badge tone="primary">{specs.length}</Badge>}
                {/* אירוע מ-ViperFlow: המונה הוא שורות הריהוט, כי זה מה
                    שנפתח מאחורי הכפתור כשאין מסמך שהועלה (0176). */}
                {(viperflowLink?.furniture_lines ?? 0) > 0 && (
                  <Badge tone="info">{viperflowLink?.furniture_lines}</Badge>
                )}
              </Button>
            )}
            {canLockSync && (
              <Button
                size="sm"
                variant={syncLocked ? 'primary' : 'secondary'}
                loading={setSyncLock.isPending}
                onClick={() => void toggleSyncLock()}
              >
                {syncLocked ? (
                  <LockOpen size={ICON.sm} strokeWidth={STROKE} />
                ) : (
                  <Lock size={ICON.sm} strokeWidth={STROKE} />
                )}
                {syncLocked ? 'חידוש סנכרון' : 'עצירת סנכרון'}
              </Button>
            )}
            {canSendQuote && (
              <Button size="sm" onClick={() => setQuoteOpen(true)}>
                <FileText size={ICON.sm} strokeWidth={STROKE} />
                הצעת מחיר
              </Button>
            )}
            {taskLinks.map((l) => (
              <ViperflowTaskLinkButton key={l.task_id} link={l} />
            ))}
            {canViewSignature && (
              <Button size="sm" onClick={() => setSignOpen(true)}>
                <PencilLine size={ICON.sm} strokeWidth={STROKE} />
                החתמת לקוח
                {signatures.length > 0 && <Badge tone="success">נחתם</Badge>}
              </Button>
            )}
            {/* המתג עצמו הוא של מנהל המערכת, וה-RPC דוחה כל אחד אחר (0109). */}
            {isAdmin && (
              <Button
                size="sm"
                variant={event.approved_at ? 'ghost' : 'primary'}
                loading={setEventApproval.isPending && setEventApproval.variables !== 'declined'}
                disabled={approvalBusy}
                onClick={() => approveEvent(!event.approved_at)}
              >
                <Check size={ICON.sm} strokeWidth={STROKE} />
                {event.approved_at ? 'ביטול אישור לביצוע' : 'אישור לביצוע'}
              </Button>
            )}
            {/* ‏0244: לא מאושר — כל משימות וייפר עוברות לארקו. רק אצל לקוח שמבצע בעצמו. */}
            {isAdmin && performedByEnabled && progress.total > 0 && (
              <Button
                size="sm"
                variant="ghost"
                loading={setEventApproval.isPending && setEventApproval.variables === 'declined'}
                disabled={approvalBusy}
                onClick={() => void declineEvent()}
              >
                <XCircle size={ICON.sm} strokeWidth={STROKE} />
                לא מאושר לביצוע
              </Button>
            )}
            {has(PERM.EVENTS_EDIT) && (
              /* פעולה ראשית אחת בכל רגע: כל עוד האירוע ממתין לאישור של מנהל,
                 האישור הוא הראשית והעריכה משנית לו */
              <Button
                size="sm"
                variant={isAdmin && !event.approved_at ? 'secondary' : 'primary'}
                onClick={() => setEditOpen(true)}
              >
                <Pencil size={ICON.sm} strokeWidth={STROKE} />
                עריכה
              </Button>
            )}
            {has(PERM.EVENTS_DELETE) && (
              /* שקט עד הריחוף: פעולה נדירה, עם חלון אישור משלה */
              <Button
                size="sm"
                variant="ghost"
                className="text-error-text! hover:bg-error-subtle"
                onClick={() => void remove()}
              >
                <Trash2 size={ICON.sm} strokeWidth={STROKE} />
                מחיקה
              </Button>
            )}
          </>
        }
      />
      </div>

      {/* Main 2-column grid layout: Right side = Content & Tasks; Left side = Activity Log full-height sidebar */}
      {/* ‏`grid-cols-1` ו-`min-w-0` על העמודות: בלעדיהם תוכן רחב אחד (קישור ארוך
          ביומן, למשל) מרחיב את עמודת הגריד, ובמובייל כל הדף נמתח מעבר למסך */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        {/* Right Main Column (in RTL, lg:col-span-7 xl:col-span-8) */}
        <div className="min-w-0 space-y-6 lg:col-span-7 xl:col-span-8">
          {/* Top Cards Grid: Event Info + Pricing */}
          <div className={`grid gap-4 ${pricing ? 'md:grid-cols-2' : 'grid-cols-1'}`}>
            <Card className="shadow-xs">
              <CardHeader
                title="פרטי האירוע"
                subtitle="לקוח, מיקום וזמנים"
                icon={<ClipboardList size={ICON.lg} strokeWidth={STROKE} />}
                iconTone="primary"
              />
              <CardBody>
                <dl className="divide-y divide-line-subtle">
                  {info
                    .filter(([, v]) => v != null && v !== '')
                    .map(([k, v]) => (
                      <div key={k} className="flex items-start justify-between gap-4 py-2.5 first:pt-0 last:pb-0">
                        <InfoLabel icon={sectionRows.some(([label]) => label === k) ? CalendarClock : undefined}>{k}</InfoLabel>
                        {/* ערך שהוא מלל — שדה מותאם של הלקוח, הערה — עובר
                            דרך LinkedText: כתובת שנכתבה בתוכו היא קישור
                            שאפשר ללחוץ עליו, ולא מחרוזת להעתיק. שורה שהיא
                            כבר אלמנט (מיקום, טלפון) נשארת כפי שנבנתה. */}
                        <dd className="min-w-0 text-end type-body font-medium">
                          {typeof v === 'string' ? <LinkedText value={v} /> : v}
                        </dd>
                      </div>
                    ))}
                  {addons.length > 0 && (
                    <div className="flex items-start justify-between gap-4 py-2.5">
                      <InfoLabel>תוספות</InfoLabel>
                      <dd className="flex flex-wrap justify-end gap-1">
                        {addons.map((a) => (
                          <Badge key={String(a)} tone="info">
                            {a}
                          </Badge>
                        ))}
                      </dd>
                    </div>
                  )}
                  {suppliers.length > 0 && (
                    <div className="flex items-start justify-between gap-4 py-2.5 last:pb-0">
                      <InfoLabel>ספקים לאיסוף</InfoLabel>
                      <dd className="flex flex-wrap justify-end gap-1">
                        {/* אותה הכרעה של 0147 בלו״ז: מי שאינו רשאי לקרוא את
                            טבלת הספקים עדיין צריך לדעת *שיש* איסוף — זה מה
                            שמשנה לו את היום — ולא את שמו של הספק. */}
                        {namedSuppliers.length > 0 ? (
                          namedSuppliers.map((s) => (
                            <Badge key={s.supplier_id}>{s.suppliers!.name}</Badge>
                          ))
                        ) : (
                          <Badge tone="neutral">יש איסוף מספקים</Badge>
                        )}
                      </dd>
                    </div>
                  )}
                </dl>
              </CardBody>
            </Card>

            {pricing && (
              <Card className="shadow-xs">
                <CardHeader
                  title="תמחור"
                  subtitle="המחיר שהלקוח משלם"
                  icon={<Banknote size={ICON.lg} strokeWidth={STROKE} />}
                  iconTone="success"
                />
                <CardBody>
                  <dl className="divide-y divide-line-subtle">
                    {pricing.rows.map((r) => (
                      <div key={r.id} className="py-2.5 first:pt-0">
                        <div className="flex items-baseline justify-between gap-3">
                          <dt className="min-w-0 shrink type-body text-ink-secondary">
                            {r.label}
                            {r.isManual && <span className="ms-1.5 type-caption text-warning-text">ידני</span>}
                            {r.noTravel && travelGap && (
                              <TravelGapNote reason={travelGap} compact className="ms-1.5 align-middle" />
                            )}
                          </dt>
                          <dd className="shrink-0 tabular-nums type-body font-medium">
                            {fmtMoney(r.price)}
                          </dd>
                        </div>
                        {r.addons.map((a) => (
                          <PriceAddonLine key={a.id} addon={a} />
                        ))}
                      </div>
                    ))}
                    {/* תוספת על משימה שעדיין אין לה מחיר. היא נספרת בסך הכול
                        ממילא, ולכן היא חייבת להיראות — אחרת הסכום למטה גדול
                        מסך השורות שמעליו בלי הסבר. */}
                    {pricing.orphanAddons.length > 0 && (
                      <div className="py-2">
                        {pricing.orphanAddons.map((a) => (
                          <PriceAddonLine key={a.id} addon={a} withTask />
                        ))}
                      </div>
                    )}
                    <div className="flex items-baseline justify-between gap-3 mt-3 vl-total rounded-lg px-4 py-3">
                      <dt className="type-body font-semibold">סך הכול</dt>
                      <dd className="tabular-nums text-xl font-bold">
                        {fmtMoney(pricing.total)}
                      </dd>
                    </div>
                  </dl>
                  {travelGap && pricing.rows.some((r) => r.noTravel) && (
                    <TravelGapNote reason={travelGap} className="mt-3" />
                  )}
                  {pricing.unpriced > 0 && (
                    <p className="mt-2 type-caption text-ink-tertiary">
                      {pricing.unpriced} משימות ללא מחיר עדיין
                    </p>
                  )}
                </CardBody>
              </Card>
            )}

            {contractorPay && (
              <Card className="shadow-xs">
                <CardHeader
                  title="התשלום שלך"
                  subtitle="כמה אתה מקבל על האירוע"
                  icon={<Banknote size={ICON.lg} strokeWidth={STROKE} />}
                  iconTone="success"
                />
                <CardBody>
                  <dl className="divide-y divide-line-subtle">
                    {contractorPay.rows.map((r) => (
                      <div key={r.id} className="flex items-baseline justify-between gap-3 py-2.5 first:pt-0">
                        <dt className="min-w-0 shrink type-body text-ink-secondary">{r.label}</dt>
                        <dd className="shrink-0 tabular-nums type-body font-medium">
                          {fmtMoney(r.price)}
                        </dd>
                      </div>
                    ))}
                    <div className="flex items-baseline justify-between gap-3 mt-3 vl-total rounded-lg px-4 py-3">
                      <dt className="type-body font-semibold">סך הכול</dt>
                      <dd className="tabular-nums text-xl font-bold">
                        {fmtMoney(contractorPay.total)}
                      </dd>
                    </div>
                  </dl>
                </CardBody>
              </Card>
            )}
          </div>

          {showPayments && <EventPaymentsCard eventId={event.id} />}

          {showWarehouse && <EventWarehouseCard eventId={event.id} />}

          {/* Redesigned Tasks Section */}
          <div className="space-y-4">
            {/* Tasks Summary KPI Bar */}
            <div
              className={cx(
                'grid grid-cols-2 gap-3',
                { 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-3', 4: 'sm:grid-cols-4' }[
                  2 + (showCrewTile ? 1 : 0) + (canSeePricing ? 1 : 0)
                ],
              )}
            >
              <TaskStat label="סך משימות" tone="blue" icon={<ClipboardList size={ICON.md} strokeWidth={STROKE} />}>
                {tasks.length}
              </TaskStat>

              <TaskStat label="חלוקת משימות" tone="amber" icon={<Rows3 size={ICON.md} strokeWidth={STROKE} />}>
                {/* ‏`flex-wrap`: הפריט השלישי מופיע בדיוק כשיש משימה שאינה
                    הקמה/פירוק, והאריח צר בטלפון. */}
                <span className="flex flex-wrap items-center gap-x-2.5 type-caption font-semibold tracking-normal text-ink-secondary">
                  <TaskKindCount tone="setup" label="הקמה" count={taskStats.setupCount} />
                  <TaskKindCount tone="teardown" label="פירוק" count={taskStats.teardownCount} />
                  {taskStats.otherCount > 0 && (
                    <TaskKindCount tone="other" label="אחר" count={taskStats.otherCount} />
                  )}
                </span>
              </TaskStat>

              {showCrewTile && (
                <TaskStat label="צוות משובץ" tone="violet" icon={<Users size={ICON.md} strokeWidth={STROKE} />}>
                  {taskStats.totalWorkers}
                  <span className="ms-1.5 type-caption font-normal text-ink-tertiary">עובדים</span>
                </TaskStat>
              )}

              {/* לא "—" למי שאינו רשאי לראות כסף: משבצת ריקה נקראת כמחיר
                  שלא הוזן, וזו אמירה על האירוע ולא על הקורא. */}
              {canSeePricing && (
                <TaskStat label="סך תמחור" tone="green" icon={<Banknote size={ICON.md} strokeWidth={STROKE} />}>
                  {pricing ? fmtMoney(pricing.total) : '—'}
                </TaskStat>
              )}
            </div>

            {/* Tasks Container Card */}
            <Card className="shadow-xs">
              {/* Header & Controls Toolbar */}
              <div className="p-4 border-b border-line-subtle flex flex-wrap items-center justify-between gap-3">
                {/* ‏`flex-wrap` ו-`min-w-0`: לשונית "אחר" הרביעית נוספת באותו
                    תנאי בדיוק, והרצועה בלעדיהם דוחסת את כל הכפתורים. */}
                <div className="flex min-w-0 flex-wrap items-center gap-3">
                  <h2 className="type-title font-semibold flex items-center gap-2">
                    <span>משימות האירוע</span>
                    <Badge tone="neutral" className="tabular">{filteredTasks.length}</Badge>
                  </h2>

                  <SegmentedControl
                    className="flex-wrap"
                    value={activeTab}
                    onChange={setActiveTab}
                    items={[
                      { key: 'all', label: 'הכול' },
                      { key: 'setup', label: `הקמה (${taskStats.setupCount})` },
                      { key: 'teardown', label: `פירוק (${taskStats.teardownCount})` },
                      ...(taskStats.otherCount > 0
                        ? [{ key: 'other' as const, label: `אחר (${taskStats.otherCount})` }]
                        : []),
                    ]}
                  />
                </div>

                <div className="flex items-center gap-2 ms-auto">
                  <SegmentedControl
                    value={viewMode}
                    onChange={setViewMode}
                    items={[
                      {
                        key: 'cards',
                        label: (
                          <span role="img" aria-label="תצוגת כרטיסים" title="תצוגת כרטיסים">
                            <LayoutGrid size={ICON.md} strokeWidth={STROKE} aria-hidden />
                          </span>
                        ),
                      },
                      {
                        key: 'table',
                        label: (
                          <span role="img" aria-label="תצוגת טבלה" title="תצוגת טבלה">
                            <List size={ICON.md} strokeWidth={STROKE} aria-hidden />
                          </span>
                        ),
                      },
                    ]}
                  />

                  {canCreateTask && (
                    <Button size="sm" variant="primary" onClick={() => setTaskDrawer({ open: true, taskId: null })}>
                      <Plus size={ICON.sm} strokeWidth={STROKE} />
                      משימה חדשה
                    </Button>
                  )}
                </div>
              </div>

              {/* Tasks Body Content */}
              <CardBody className="p-4">
                {loadingTasks ? (
                  <SkeletonTable rows={4} cols={4} />
                ) : filteredTasks.length === 0 ? (
                  <EmptyState
                    art="table"
                    title="אין משימות להצגה"
                    description="נסה לשנות את הסינון או להוסיף משימה חדשה"
                    action={
                      canCreateTask && (
                        <Button size="sm" variant="primary" onClick={() => setTaskDrawer({ open: true, taskId: null })}>
                          <Plus size={ICON.sm} />
                          משימה חדשה
                        </Button>
                      )
                    }
                  />
                ) : viewMode === 'cards' ? (
                  /* Cards / Visual Grid View */
                  <div className="grid gap-3 sm:grid-cols-2">
                    {filteredTasks.map((t) => {
                      /* ראש הצוות נאמר בכרטיס בשורה משלו, ולכן אינו חוזר כאן;
                         המונה סופר אנשים, והוא בכללם (0162). */
                      const names = crewPeople(t).map((p) => p.name)
                      const count = crewSize(t)
                      return (
                        <div
                          key={t.id}
                          onClick={canOpenTask ? () => setTaskDrawer({ open: true, taskId: t.id }) : undefined}
                          className={cx(
                            'group relative flex flex-col justify-between rounded-xl border border-line bg-surface bg-linear-to-b to-transparent to-45% p-4 shadow-xs transition-[border-color,box-shadow,translate] duration-200',
                            /* גוון עדין לפי סוג המשימה, כדי שהקמה ופירוק יובחנו לפני שקוראים */
                            t.task_type_code === 'setup'
                              ? 'from-info-subtle'
                              : t.task_type_code === 'teardown'
                                ? 'from-warning-subtle'
                                : 'from-subtle',
                            canOpenTask && 'cursor-pointer hover:-translate-y-0.5 hover:border-primary-border hover:shadow-lg motion-reduce:hover:translate-y-0',
                          )}
                        >
                          <div className="space-y-3">
                            {/* Card Top Row: Task Type / Code Badge + Status */}
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5">
                                {t.task_type_code === 'setup' ? (
                                  <Badge tone="info">הקמה</Badge>
                                ) : t.task_type_code === 'teardown' ? (
                                  <Badge tone="warning">פירוק</Badge>
                                ) : (
                                  <Badge tone="neutral">משימה</Badge>
                                )}
                                <StatusPill color={t.status_color}>{t.status_name}</StatusPill>
                              </div>
                              {t.customer_price != null && (
                                <span className="type-title font-bold text-ink tabular">
                                  {fmtMoney(t.customer_price)}
                                </span>
                              )}
                            </div>

                            {/* Task Title */}
                            <div>
                              <h3 className="text-xl leading-7 font-bold tracking-tight group-hover:text-primary-text transition-colors">
                                {t.title || t.task_type_name}
                              </h3>
                            </div>

                            {/* Date & Time Badges */}
                            <div className="flex flex-wrap items-center gap-2 type-caption text-ink-secondary">
                              <span className="inline-flex items-center gap-1.5 rounded-md bg-surface px-2.5 py-1.5 type-body font-semibold text-ink ring-1 ring-line tabular">
                                <Calendar size={ICON.xs} className="text-ink-tertiary" />
                                {fmtDate(t.task_date)}
                              </span>
                              <span className="inline-flex items-center gap-1.5 rounded-md bg-surface px-2.5 py-1.5 type-body font-semibold text-ink ring-1 ring-line tabular">
                                <Clock size={ICON.xs} className="text-ink-tertiary" />
                                <span dir="ltr">
                                  {fmtTime(t.onsite_start_time) || '—'}
                                  {crewShows.endTime && t.onsite_end_time
                                    ? `–${fmtTime(t.onsite_end_time)}`
                                    : ''}
                                </span>
                              </span>
                              {crewShows.hours && t.hours_count != null && (
                                <span className="type-caption tabular text-ink-tertiary">
                                  {fmtHours(t.hours_count)} שעות
                                </span>
                              )}
                            </div>

                            {/* בוצע ע"י (0120) — רק אצל לקוח שהאפשרות מופעלת אצלו */}
                            {performedByEnabled && (
                              <div
                                className="flex items-center gap-2 pt-1"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <span className="w-14 shrink-0 whitespace-nowrap type-caption text-ink-tertiary">בוצע ע"י</span>
                                <Select
                                  selectSize="sm"
                                  aria-label={'בוצע ע"י'}
                                  value={t.performed_by}
                                  disabled={!canSetPerformedBy || setPerformedBy.isPending}
                                  onChange={(e) =>
                                    setPerformedBy.mutate({ taskId: t.id, value: e.target.value as PerformedBy })
                                  }
                                >
                                  <option value="viper">וייפר</option>
                                  <option value="arko">ארקו</option>
                                </Select>
                              </div>
                            )}

                            {/* אישור לביצוע (0244) — בורר למנהל, תג לארקו */}
                            {showTaskApproval && (
                              <div
                                className="flex items-center gap-2"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {isAdmin && <span className="w-14 shrink-0 type-caption text-ink-tertiary">אישור</span>}
                                <TaskApprovalControl
                                  approval={approvalOf.get(t.id)}
                                  performedBy={t.performed_by}
                                  editable={isAdmin}
                                  canDecline={performedByEnabled}
                                  disabled={approvalBusy}
                                  onChange={(c) => void changeTaskApproval(t.id, c)}
                                />
                              </div>
                            )}

                            {/* Team Lead & Contractor info if available */}
                            {((crewShows.lead && t.team_lead_name) || t.contractor_name || t.execution_method_name) && (
                              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line-subtle pt-3 type-table">
                                {crewShows.lead && t.team_lead_name && (
                                  <span className="inline-flex items-center gap-1.5 text-ink-secondary">
                                    <HardHat size={ICON.xs} className="text-warning-text" />
                                    <span>ר"צ: {t.team_lead_name}</span>
                                  </span>
                                )}
                                {t.contractor_name && (
                                  <span className="inline-flex items-center gap-1.5 text-ink-secondary">
                                    <Briefcase size={ICON.xs} className="text-info-text" />
                                    <span>{t.contractor_name}</span>
                                  </span>
                                )}
                                {t.execution_method_name && !t.contractor_name && (
                                  <span className="text-ink-tertiary">{t.execution_method_name}</span>
                                )}
                              </div>
                            )}
                          </div>

                          {/* כמה מהצוות כבר שובץ — אותו מונה שלמטה, במבט אחד */}
                          {crewShows.names && crewShows.count && t.worker_count > 0 && (
                            <ProgressBar
                              className="mt-3"
                              value={count}
                              max={t.worker_count}
                              tone={count < t.worker_count ? 'warning' : 'success'}
                            />
                          )}

                          {/* Card Footer: Team Assigned Avatars */}
                          <div className="mt-3 flex items-center justify-between gap-2">
                            {crewShows.names && count > 0 ? (
                              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                {names.map((n) => (
                                  <span
                                    key={n}
                                    className="inline-flex items-center gap-1.5 rounded-full bg-subtle py-0.5 ps-0.5 pe-2.5 type-caption font-medium text-ink-secondary"
                                  >
                                    <Avatar name={n} size="xs" />
                                    {n}
                                  </span>
                                ))}
                                {crewShows.count && (
                                  <span
                                    className={cx(
                                      'ms-1 type-caption font-semibold tabular',
                                      /* חסרים אנשים — זה מה שצריך לקפוץ לעין בכרטיס */
                                      t.worker_count && count < t.worker_count
                                        ? 'text-warning-text'
                                        : 'text-ink-tertiary',
                                    )}
                                  >
                                    {count}/{t.worker_count || '—'} עובדים
                                  </span>
                                )}
                              </div>
                            ) : crewShows.names ? (
                              <span className="type-caption font-semibold text-warning-text">לא שובצו עובדים</span>
                            ) : (
                              <span />
                            )}
                            {canOpenTask && (
                              <span className="shrink-0 type-caption text-primary-text opacity-0 group-hover:opacity-100 transition-opacity font-medium">
                                פרטים ←
                              </span>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                ) : (
                  /* Table View */
                  <DataTable
                    rows={filteredTasks}
                    columns={columns}
                    getRowId={(t) => t.id}
                    loading={loadingTasks}
                    error={tasksError}
                    onRetry={() => void refetchTasks()}
                    dense
                    storageKey="event-tasks"
                    onRowClick={canOpenTask ? (t) => setTaskDrawer({ open: true, taskId: t.id }) : undefined}
                    defaultSort={{ key: 'date', dir: 'asc' }}
                  />
                )}
              </CardBody>
            </Card>
          </div>
        </div>

        {/* Left Sidebar Column - Full Height Activity Log (in RTL, lg:col-span-5 xl:col-span-4) */}
        {canSeeLog && (
          <div className="min-w-0 lg:col-span-5 xl:col-span-4 lg:sticky lg:top-4 h-[calc(100vh-2rem)] flex flex-col">
            <EventActivityLog eventId={event.id} canNote={isEventLead} className="h-full shadow-xs" />
          </div>
        )}
      </div>

      <EventFormModal
        open={editOpen}
        onClose={() => {
          setEditOpen(false)
          void qc.invalidateQueries({ queryKey: ['events', 'one', id] })
          void qc.invalidateQueries({ queryKey: ['workboard', 'byEvent', id] })
          void qc.invalidateQueries({ queryKey: ['event_activity', id] })
        }}
        event={event}
        contact={contact}
        supplierIds={supplierIds}
      />
      {canSendQuote && (
        <EventQuoteModal
          open={quoteOpen}
          onClose={() => setQuoteOpen(false)}
          event={event}
          customerName={customer?.name ?? ''}
          contact={contact}
          tasks={tasks}
          addons={priceAddons}
          customFields={customFields}
        />
      )}
      <EventSpecsModal
        eventId={event.id}
        eventTitle={event.end_client_name ?? fmtDateLong(event.event_date)}
        open={specsOpen}
        onClose={() => setSpecsOpen(false)}
      />
      {canViewSignature && (
        <CustomerSignatureModal
          eventId={event.id}
          eventTitle={event.end_client_name ?? fmtDateLong(event.event_date)}
          open={signOpen}
          onClose={() => setSignOpen(false)}
          canCapture={canCaptureSignature}
        />
      )}
      <TaskDrawer
        open={taskDrawer.open}
        onClose={() => {
          setTaskDrawer({ open: false, taskId: null })
          void qc.invalidateQueries({ queryKey: ['workboard', 'byEvent', id] })
        }}
        taskId={taskDrawer.taskId}
        initial={{ event_id: event.id, customer_id: event.customer_id, task_date: event.event_date }}
      />
    </div>
  )
}

/** שתי הדרכים של הלוגו, כסימן מים בקצה הראש. קישוט בלבד. */
function HeroRoad() {
  return (
    <svg className="vl-hero-road" viewBox="0 300 440 240" preserveAspectRatio="xMinYMid slice" aria-hidden="true">
      <path d="M316 315.5C139.4 331.1 13.9 366.5 -18 560L78 560C55.7 379.1 163.5 340.3 316 315.5Z" fill="#fff" opacity="0.07" />
      <path d="M376 315.5C228.1 327.5 103 393.2 198 560L376 560C218.3 464.4 157.2 358.6 376 315.5Z" fill="#6ea0ff" opacity="0.22" />
    </svg>
  )
}

const INFO_ICONS: Record<string, LucideIcon> = {
  'לקוח במערכת': Building2,
  'שם לקוח האירוע': PartyPopper,
  'מספר אירוע': ReceiptText,
  מיקום: MapPin,
  'הערות למיקום': Navigation,
  'נפח במטר': Boxes,
  'כמות משאיות': Truck,
  'איש קשר': User,
  'טלפון איש קשר': Phone,
  הערות: FileText,
  תוספות: PlusCircle,
  'ספקים לאיסוף': Package,
}

/** תווית בכרטיס הפרטים. שורה בלי אייקון משלה היא משימה או שדה מותאם. */
function InfoLabel({ children, icon }: { children: string; icon?: LucideIcon }) {
  const Icon = icon ?? INFO_ICONS[children] ?? Circle
  return (
    <dt className="flex h-[1.3125rem] shrink-0 items-center gap-2 type-table text-ink-secondary">
      <Icon size={ICON.md} strokeWidth={STROKE} className="text-ink-tertiary" aria-hidden />
      {children}
    </dt>
  )
}

/** עובדה בשורת המשנה של הכותרת — אייקון וערך, במקום נקודות מפרידות. */
function HeaderFact({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <span className="shrink-0 text-ink-tertiary" aria-hidden>
        {icon}
      </span>
      <span className="min-w-0">{children}</span>
    </span>
  )
}

/** אריח סיכום מעל המשימות: תווית ואייקון למעלה, הערך למטה — תמיד על אותו קו. */
const STAT_TILES = {
  blue: 'vl-tile-blue',
  amber: 'vl-tile-amber',
  violet: 'vl-tile-violet',
  green: 'vl-tile-green',
} as const

function TaskStat({
  label,
  icon,
  tone,
  children,
}: {
  label: string
  icon: React.ReactNode
  tone: keyof typeof STAT_TILES
  children: React.ReactNode
}) {
  return (
    <div className="surface flex flex-col justify-between gap-2 p-4 shadow-xs">
      <div className="flex items-center justify-between gap-2 text-ink-tertiary">
        <span className="type-caption font-medium">{label}</span>
        <span
          aria-hidden
          className={cx('flex size-8 shrink-0 items-center justify-center rounded-lg', STAT_TILES[tone])}
        >
          {icon}
        </span>
      </div>
      <div className="flex min-h-9 flex-wrap items-center text-[1.625rem] leading-9 font-bold tracking-tight tabular">{children}</div>
    </div>
  )
}

const KIND_DOTS = { setup: 'bg-info', teardown: 'bg-warning', other: 'bg-ink-tertiary' } as const

function TaskKindCount({ tone, label, count }: { tone: keyof typeof KIND_DOTS; label: string; count: number }) {
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      <span className={cx('size-1.5 rounded-full', KIND_DOTS[tone])} aria-hidden />
      {label}
      <span className="text-ink">{count}</span>
    </span>
  )
}

/* ===== StatusPicker =======================================================
   The status pill next to the title, which is also how the status is changed.
   Moving an event along its lifecycle is the one edit that happens over and
   over — opening the whole form for it, stepping through it and saving is
   four interactions for a value with four options.

   The write goes through `update_event` and not straight at the table: the
   RPC is the only path that runs the customer's form config, and it takes the
   keys it is given, so a one-key patch moves nothing else on the event. The
   `events.change_status` column trigger still has the last word — this only
   decides whether to offer the control.                                     */

function StatusPicker({ event }: { event: EventRow }) {
  const qc = useQueryClient()
  const toast = useToast()
  const { has } = useAuth()
  const { data: statuses = [] } = useStatuses('event')
  const canChange = has(PERM.EVENTS_CHANGE_STATUS)

  const current = event.statuses
  const pill = <StatusPill color={current?.color}>{current?.name ?? 'ללא סטטוס'}</StatusPill>

  const change = useMutation({
    mutationFn: async (statusId: string) => {
      const { error } = await supabase.rpc('update_event', {
        p_event_id: event.id,
        payload: { status_id: statusId },
      })
      if (error) throw error
    },
    onSuccess: (_d, statusId) => {
      const next = statuses.find((s) => s.id === statusId)
      toast.success(next ? `הסטטוס שונה ל"${next.name}"` : 'הסטטוס עודכן', {
        undo: event.status_id
          ? () => change.mutate(event.status_id!)
          : undefined,
      })
      void qc.invalidateQueries({ queryKey: ['events'] })
      void qc.invalidateQueries({ queryKey: ['calendar'] })
      void qc.invalidateQueries({ queryKey: ['event_activity', event.id] })
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  // nothing to pick from, or no key for it: the pill stays a pill
  if (!canChange || statuses.length === 0) return current ? pill : null

  return (
    <Popover
      align="start"
      trigger={({ toggle, ...aria }) => (
        <button
          type="button"
          onClick={toggle}
          {...aria}
          disabled={change.isPending}
          title="שינוי סטטוס"
          className={cx(
            'inline-flex items-center gap-1 rounded-md transition-opacity',
            'hover:opacity-80 focus-visible:outline-none focus-visible:focus-ring',
            change.isPending && 'opacity-60',
          )}
        >
          {pill}
          <ChevronDown size={ICON.sm} strokeWidth={STROKE} className="text-ink-tertiary" aria-hidden />
        </button>
      )}
    >
      {(close) => (
        <>
          <MenuLabel>סטטוס האירוע</MenuLabel>
          {statuses.map((s) => (
            <MenuItem
              key={s.id}
              icon={<span className="size-2.5 rounded-full" style={{ background: s.color }} />}
              shortcut={s.id === event.status_id ? <Check size={ICON.sm} /> : undefined}
              onClick={() => {
                if (s.id !== event.status_id) change.mutate(s.id)
                close()
              }}
            >
              {s.name}
            </MenuItem>
          ))}
        </>
      )}
    </Popover>
  )
}

/**
 * שורת תוספת מחיר בכרטיס התמחור — הסכום, וההערה שמסבירה אותו (0113).
 *
 * זו הסיבה שהתוספת קיימת בכלל: הלקוח רואה למה החשבון גדל, במילים של מי
 * שהיה שם, במקום להתקשר ולשאול. הסכום נוטה ימינה כדי להיקרא כתת-שורה של
 * המשימה שמעליה, ולא כפריט נפרד ברשימה.
 */
function PriceAddonLine({ addon, withTask }: { addon: EventPriceAddon; withTask?: boolean }) {
  const amount = Number(addon.amount)
  return (
    <div className="mt-1 flex items-start justify-between gap-3 ps-3">
      <span className="min-w-0 shrink type-caption text-ink-tertiary">
        {withTask && <span className="font-medium">{addon.task_label} · </span>}
        {addon.note}
      </span>
      <span
        dir="ltr"
        className={cx(
          'shrink-0 tabular-nums type-caption font-medium',
          amount < 0 ? 'text-success-text' : 'text-warning-text',
        )}
      >
        {amount > 0 ? '+' : ''}
        {fmtMoney(amount)}
      </span>
    </div>
  )
}
