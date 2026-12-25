import { useState } from 'react'
import { format } from 'date-fns'
import {
  AlertTriangle,
  Banknote,
  HandCoins,
  ICON,
  Lock,
  Pencil,
  PencilLine,
  Plus,
  RotateCcw,
  STROKE,
  Trash2,
} from '../../components/ui/icons'
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  ErrorState,
  Field,
  IconButton,
  Input,
  Modal,
  ProgressBar,
  SegmentedControl,
  SkeletonList,
  Textarea,
  cx,
  fmtMoney,
  useConfirm,
  useToast,
} from '../../components/ui'
import { fmtDate } from '../../lib/dates'
import { errorMessage } from '../../lib/errors'
import type {
  EventFinalPrice,
  EventIncomeEditCategory,
  EventPayment,
  EventPaymentLine,
  PaymentMethod,
} from '../../types/domain'
import {
  METHOD_LABELS,
  STATE_LABELS,
  STATE_TONES,
  commissionError,
  commissionNote,
  finalPriceDiff,
  finalStaleNote,
  fmtSignedMoney,
  fmtSignedPct,
  incomeFieldHint,
  lineLabel,
  lockedHint,
  manualNote,
  overpayWarning,
  parseAmount,
  parseCommission,
  paymentState,
} from './eventPayments'
import {
  useAddEventCharge,
  useAddEventPayment,
  useEventPaymentSummary,
  useRemoveEventCharge,
  useRemoveEventPayment,
  useReleaseEventIncome,
  useSaveEventIncome,
  useSetEventFinalPrice,
  useSetIncomeCommission,
} from './eventPaymentQueries'

/**
 * תשלומים על אירוע (0205): כמה מגיע לוייפר, כמה התקבל, ומה נשאר.
 *
 * ‏`bare` — בלי מעטפת הכרטיס, לשימוש בתוך חלון (מסך התשלומים פותח את אותו
 * תוכן בדיוק, כדי שהיסטוריה ו"הוסף תשלום" יהיו אותו דבר בשני המקומות).
 *
 * אינו מצייר דבר כשהמודול סגור ללקוח של האירוע: השרת עונה `enabled: false`,
 * והדף אינו צריך לדעת למה.
 */
export function EventPaymentsCard({ eventId, bare }: { eventId: string; bare?: boolean }) {
  const { data, isLoading, error, refetch } = useEventPaymentSummary(eventId)
  const remove = useRemoveEventPayment()
  const removeCharge = useRemoveEventCharge()
  const release = useReleaseEventIncome()
  const toast = useToast()
  const { confirm, dialog } = useConfirm()
  const [collectOpen, setCollectOpen] = useState(false)
  const [chargeOpen, setChargeOpen] = useState(false)
  const [incomeOpen, setIncomeOpen] = useState(false)
  const [commissionLine, setCommissionLine] = useState<EventPaymentLine | null>(null)
  const [finalOpen, setFinalOpen] = useState(false)

  if (isLoading) {
    return bare ? (
      <SkeletonList rows={4} />
    ) : (
      <Card>
        <CardBody>
          <SkeletonList rows={4} />
        </CardBody>
      </Card>
    )
  }
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />
  if (!data || !data.enabled) return null

  const state = paymentState(data.due, data.paid)
  const canManage = data.can_manage
  const canEditIncome = data.can_edit_income
  /* ‏0212: באירוע מ-ViperFlow שהסנכרון שלו רץ, הסכומים שמגיעים משם סגורים
     לעריכה — עצירת הסנכרון (בראש הדף) היא שפותחת אותם. ‏0242: ההובלות כבר
     אינן ביניהם, ולכן ההערה נוקבת בשמות של מי שכן נעול. */
  const lockedLines = data.lines.filter((l) => l.synced)
  const editableCategories = (data.income_categories ?? []).filter((c) => c.editable)
  const staleLines = data.lines.filter((l) => l.commission_stale)
  /* ‏0249: המחיר הסופי. ‏`calculated` חסר מול שרת מלפני 0249 — אז גם אין לאן
     לשמור, והכפתור אינו מוצג. אירוע שבוטל אינו נספר במחיר הסופי שלו. */
  const finalSupported = data.calculated !== undefined
  const calculated = Number(data.calculated ?? data.due)
  const final = data.final_price ?? null
  const finalActive = !!final && !data.cancelled

  const removePayment = async (p: EventPayment) => {
    const ok = await confirm(`למחוק את התשלום של ${fmtMoney(p.amount)} מ-${fmtDate(p.received_at)}?`, {
      title: 'מחיקת תשלום',
      confirmLabel: 'מחיקה',
    })
    if (!ok) return
    remove.mutate(p.id, {
      onSuccess: () => toast.success('התשלום נמחק'),
      onError: (e) => toast.error(errorMessage(e)),
    })
  }

  const removeChargeLine = async (l: EventPaymentLine) => {
    if (!l.charge_id) return
    const ok = await confirm(`למחוק את החיוב "${l.label}" של ${fmtMoney(l.amount)}?`, {
      title: 'מחיקת חיוב',
      confirmLabel: 'מחיקה',
    })
    if (!ok) return
    removeCharge.mutate(l.charge_id, {
      onSuccess: () => toast.success('החיוב נמחק'),
      onError: (e) => toast.error(errorMessage(e)),
    })
  }

  /* ‏0242: ביטול עריכה ידנית — הסכום חוזר למה שההזמנה ב-ViperFlow אומרת. */
  const releaseLine = async (l: EventPaymentLine) => {
    if (!l.category_id) return
    const to = l.synced_amount == null ? null : Number(l.synced_amount)
    const ok = await confirm(
      to == null
        ? `לבטל את הסכום שהוזן ביד ב"${l.label}"? לא הגיע סכום מ-ViperFlow, ולכן השורה תרד.`
        : `להחזיר את "${l.label}" לסכום מ-ViperFlow (${fmtMoney(to)})? הסכום שהוזן ביד יימחק.`,
      { title: 'חזרה לסכום מ-ViperFlow', confirmLabel: 'חזרה' },
    )
    if (!ok) return
    release.mutate(
      { eventId, categoryId: l.category_id },
      {
        onSuccess: () => toast.success('הסכום חזר לסכום מ-ViperFlow'),
        onError: (e) => toast.error(errorMessage(e)),
      },
    )
  }

  const collectButton = canManage && (
    <Button size="sm" variant="primary" onClick={() => setCollectOpen(true)}>
      <Plus size={ICON.sm} strokeWidth={STROKE} />
      הוסף תשלום
    </Button>
  )

  /* חיוב ידני (0207): "עלות ייצור 1,000" — נוסף למה שמגיע. אירוע שבוטל
     אינו חייב דבר, ולכן אין עליו חיוב חדש. */
  const chargeButton = canManage && !data.cancelled && (
    <Button size="sm" variant="ghost" onClick={() => setChargeOpen(true)}>
      <Plus size={ICON.sm} strokeWidth={STROKE} />
      הוספת חיוב
    </Button>
  )

  /* ‏0249: "היה אמור להגיע לי 20,000, קיבלתי בפועל 10,000" — מחיר סופי במקום
     החישוב. כשכבר נקבע, העריכה עוברת לעיפרון שליד "סך הכול מגיע". */
  const finalButton = canEditIncome && finalSupported && !data.cancelled && !final && (
    <Button size="sm" variant="ghost" onClick={() => setFinalOpen(true)}>
      <PencilLine size={ICON.sm} strokeWidth={STROKE} />
      קביעת מחיר סופי
    </Button>
  )

  /* ‏0212: עריכת הסכומים — ריהוט חדש, ישן, כיסאות, הובלות. */
  const incomeButton = canEditIncome && !data.cancelled && editableCategories.length > 0 && (
    <Button size="sm" variant="ghost" onClick={() => setIncomeOpen(true)}>
      <Pencil size={ICON.sm} strokeWidth={STROKE} />
      עריכת סכומים
    </Button>
  )

  const body = (
    <div className="space-y-4">
      {dialog}

      {data.cancelled && (
        <p className="rounded-lg border border-warning-border bg-warning-subtle px-3 py-2 type-caption text-warning-text">
          האירוע בוטל — אין עליו סכום לגבייה. תשלום שכבר התקבל נשאר רשום.
        </p>
      )}

      {/* ‏0212: "המפרט השתנה לאחר קביעת העמלה" — בראש הכרטיס, לא רק בשורה */}
      {staleLines.length > 0 && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-warning-border bg-warning-subtle px-3 py-2 type-caption text-warning-text"
        >
          <AlertTriangle size={ICON.sm} strokeWidth={STROKE} className="mt-0.5 shrink-0" />
          <span>
            שים לב: המפרט השתנה לאחר קביעת העמלה ({staleLines.map((l) => l.label).join(', ')}) — יש לתמחר
            מחדש את העמלה.
          </span>
        </div>
      )}

      {/* ‏0249: החישוב זז אחרי שנקבע המחיר הסופי — באותו מקום של "המפרט השתנה" */}
      {finalActive && final.stale && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-warning-border bg-warning-subtle px-3 py-2 type-caption text-warning-text"
        >
          <AlertTriangle size={ICON.sm} strokeWidth={STROKE} className="mt-0.5 shrink-0" />
          <span>
            {finalStaleNote(Number(final.basis), calculated, fmtMoney)}
            {canEditIncome && ' כדי לאשר אותו מול החישוב החדש — עריכת המחיר הסופי ושמירה.'}
          </span>
        </div>
      )}

      {/* הפירוט: מה מגיע ועל מה */}
      <dl className="divide-y divide-line-subtle">
        {data.lines.map((l) => (
          <div key={l.key} className="flex items-baseline justify-between gap-3 py-2.5 first:pt-0">
            <dt className="min-w-0 shrink type-body text-ink-secondary">
              {lineLabel(l)}
              {l.pct != null && l.pct < 100 && l.gross != null && (
                <span className="ms-1.5 tabular-nums type-caption text-ink-tertiary">
                  ({Number(l.pct)}% מתוך {fmtMoney(l.gross)})
                </span>
              )}
              {l.charge_id && <Badge className="ms-1.5">חיוב ידני</Badge>}
              {l.note && <span className="block whitespace-pre-line type-caption text-ink-tertiary">{l.note}</span>}
              {l.manual_commission && <CommissionNote line={l} />}
              {l.is_manual && <ManualNote line={l} />}
            </dt>
            <dd className="flex shrink-0 items-center gap-1">
              <span className="tabular-nums type-body font-medium">
                {fmtMoney(l.amount)}
              </span>
              {canEditIncome && l.manual_commission && l.category_id && (
                <IconButton
                  label={l.commission == null ? 'קביעת עמלה' : 'עריכת עמלה'}
                  size="sm"
                  onClick={() => setCommissionLine(l)}
                >
                  <Pencil size={ICON.sm} strokeWidth={STROKE} />
                </IconButton>
              )}
              {canEditIncome && l.is_manual && l.category_id && (
                <IconButton
                  label="חזרה לסכום מ-ViperFlow"
                  size="sm"
                  loading={release.isPending && release.variables?.categoryId === l.category_id}
                  onClick={() => void releaseLine(l)}
                >
                  <RotateCcw size={ICON.sm} strokeWidth={STROKE} />
                </IconButton>
              )}
              {canManage && l.charge_id && (
                <IconButton
                  label="מחיקת חיוב"
                  size="sm"
                  loading={removeCharge.isPending && removeCharge.variables === l.charge_id}
                  onClick={() => void removeChargeLine(l)}
                >
                  <Trash2 size={ICON.sm} strokeWidth={STROKE} />
                </IconButton>
              )}
            </dd>
          </div>
        ))}
        {data.lines.length === 0 && !data.cancelled && (
          <p className="py-2 type-caption text-ink-tertiary">
            עדיין אין על האירוע מחיר או הכנסות — אין סכום לגבייה.
          </p>
        )}
        {(chargeButton || incomeButton || finalButton) && (
          <div className="py-1.5">
            {/* השוליים השליליים מיישרים את האייקון הראשון לקו של השורות */}
            <div className="-mx-2.5 flex flex-wrap gap-1">
              {chargeButton}
              {incomeButton}
              {finalButton}
            </div>
          </div>
        )}
        {canEditIncome && lockedLines.length > 0 && !data.cancelled && (
          <p className="flex items-start gap-1.5 py-1.5 type-caption text-ink-tertiary">
            <Lock size={ICON.sm} strokeWidth={STROKE} className="mt-0.5 shrink-0" />
            {lockedHint(lockedLines.map((l) => l.label))}
          </p>
        )}
        <div className="flex items-center justify-between gap-3 mt-3 vl-total rounded-lg px-4 py-3">
          <dt className="flex flex-wrap items-center gap-1.5 type-body font-semibold">
            סך הכול מגיע
            {finalActive && <Badge tone="info">מחיר סופי</Badge>}
          </dt>
          <dd className="flex shrink-0 items-center gap-1">
            <span className="tabular-nums text-xl font-bold">
              {fmtMoney(data.due)}
            </span>
            {canEditIncome && finalActive && (
              <IconButton
                label="עריכת המחיר הסופי"
                size="sm"
                className="text-white hover:bg-white/15 hover:text-white"
                onClick={() => setFinalOpen(true)}>
                <Pencil size={ICON.sm} strokeWidth={STROKE} />
              </IconButton>
            )}
          </dd>
        </div>
      </dl>

      {/* ‏0249: ההשוואה — מה שהחישוב אמר, מה שנקבע, וההפרש */}
      {finalActive && <FinalPriceComparison calculated={calculated} final={final} />}
      {final && data.cancelled && (
        <p className="type-caption text-ink-tertiary">
          לאירוע נקבע מחיר סופי של {fmtMoney(Number(final.amount))} — הוא אינו נספר כל עוד האירוע מבוטל.
        </p>
      )}

      {/* שולם מול יתרה */}
      <div className="space-y-2 rounded-xl bg-subtle/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge tone={STATE_TONES[state]}>{STATE_LABELS[state]}</Badge>
          {state !== 'paid' && state !== 'none' && (
            <span className="type-caption text-ink-tertiary">
              {state === 'credit' ? 'שולם יותר מהסכום שמגיע' : `נותרו ${fmtMoney(data.balance)} לגבייה`}
            </span>
          )}
        </div>
        {data.due > 0 && <ProgressBar value={Math.min(data.paid, data.due)} max={data.due} tone="success" />}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <p className="type-caption text-ink-tertiary">שולם</p>
            <p className="tabular-nums text-xl font-bold text-success-text">
              {fmtMoney(data.paid)}
            </p>
          </div>
          <div>
            <p className="type-caption text-ink-tertiary">{data.balance < 0 ? 'יתרת זכות' : 'יתרה'}</p>
            <p
              className={cx(
                'tabular-nums text-xl font-bold',
                data.balance > 0 ? 'text-error-text' : data.balance < 0 ? 'text-info-text' : 'text-success-text',
              )}
            >
              {fmtMoney(Math.abs(data.balance))}
            </p>
          </div>
        </div>
      </div>

      {/* היסטוריה */}
      <div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="type-body font-semibold">היסטוריית תשלומים</h3>
          {bare && collectButton}
        </div>
        {data.payments.length === 0 ? (
          <p className="type-caption text-ink-tertiary">עוד לא נרשמו תשלומים על האירוע.</p>
        ) : (
          <ul className="divide-y divide-line-subtle rounded-xl border border-line-subtle">
            {data.payments.map((p) => (
              <li key={p.id} className="flex items-start gap-3 px-3 py-2">
                <Banknote size={ICON.sm} strokeWidth={STROKE} className="mt-1 shrink-0 text-ink-tertiary" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="tabular-nums type-body font-semibold">
                      {fmtMoney(p.amount)}
                    </span>
                    {p.method && <Badge tone={p.method === 'cash' ? 'success' : 'neutral'}>{METHOD_LABELS[p.method]}</Badge>}
                    <span className="tabular-nums type-caption text-ink-tertiary">{fmtDate(p.received_at)}</span>
                  </div>
                  {p.note && <p className="mt-0.5 whitespace-pre-line type-caption text-ink-secondary">{p.note}</p>}
                  {p.created_by_name && (
                    <p className="mt-0.5 type-caption text-ink-tertiary">נרשם ע״י {p.created_by_name}</p>
                  )}
                </div>
                {canManage && (
                  <IconButton
                    label="מחיקת תשלום"
                    size="sm"
                    loading={remove.isPending && remove.variables === p.id}
                    onClick={() => void removePayment(p)}
                  >
                    <Trash2 size={ICON.sm} strokeWidth={STROKE} />
                  </IconButton>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <CollectPaymentModal
        open={collectOpen}
        onClose={() => setCollectOpen(false)}
        eventId={eventId}
        balance={data.balance}
      />
      <AddChargeModal open={chargeOpen} onClose={() => setChargeOpen(false)} eventId={eventId} />
      <IncomeEditModal
        open={incomeOpen}
        onClose={() => setIncomeOpen(false)}
        eventId={eventId}
        categories={data.income_categories ?? []}
      />
      <CommissionModal line={commissionLine} onClose={() => setCommissionLine(null)} eventId={eventId} />
      <FinalPriceModal
        open={finalOpen}
        onClose={() => setFinalOpen(false)}
        eventId={eventId}
        calculated={calculated}
        final={final}
      />
    </div>
  )

  if (bare) return body

  return (
    <Card className="shadow-xs">
      <CardHeader
        title="תשלומים"
        subtitle="כמה מגיע לוייפר על האירוע, וכמה כבר התקבל"
        icon={<HandCoins size={ICON.md} strokeWidth={STROKE} />}
        iconTone="success"
        actions={collectButton || undefined}
      />
      <CardBody>{body}</CardBody>
    </Card>
  )
}

const DIFF_TONES = {
  below: 'text-error-text',
  above: 'text-success-text',
  same: 'text-ink-secondary',
} as const

/**
 * ההשוואה של המחיר הסופי (0249): שלושה מספרים בשורה — מה שהחישוב אמר, מה
 * שנקבע, וכמה זה זז — ומתחתם ההערה ומי קבע. אותו מבנה של "שולם / יתרה".
 */
function FinalPriceComparison({ calculated, final }: { calculated: number; final: EventFinalPrice }) {
  const diff = finalPriceDiff(calculated, Number(final.amount))
  return (
    <div className="space-y-2 rounded-xl border border-line-subtle p-3">
      <div className="grid grid-cols-3 gap-3">
        <div className="min-w-0">
          <p className="type-caption text-ink-tertiary">מחושב</p>
          <p className="tabular-nums type-body font-semibold text-ink-secondary">
            {fmtMoney(calculated)}
          </p>
        </div>
        <div className="min-w-0">
          <p className="type-caption text-ink-tertiary">מחיר סופי</p>
          <p className="tabular-nums type-body font-semibold">
            {fmtMoney(Number(final.amount))}
          </p>
        </div>
        <div className="min-w-0">
          <p className="type-caption text-ink-tertiary">הפרש</p>
          <p dir="ltr" className={cx('text-right tabular-nums type-body font-semibold', DIFF_TONES[diff.direction])}>
            {fmtSignedMoney(diff.delta, fmtMoney)}
          </p>
          {diff.pct != null && diff.pct !== 0 && (
            <p dir="ltr" className={cx('text-right tabular-nums type-caption', DIFF_TONES[diff.direction])}>
              {fmtSignedPct(diff.pct)}
            </p>
          )}
        </div>
      </div>
      <p className="border-t border-line-subtle/60 pt-2 type-caption text-ink-tertiary">
        {final.note && <span className="whitespace-pre-line text-ink-secondary">{final.note} · </span>}
        נקבע{final.set_by_name ? ` ע״י ${final.set_by_name}` : ''} ב-{fmtDate(final.set_at)}
      </p>
    </div>
  )
}

/**
 * קביעת המחיר הסופי (0249): כמה מגיע לוייפר על האירוע בפועל. החלון מראה את
 * המחושב ואת ההפרש בזמן ההקלדה, ואומר לאן ההפרש הולך בדשבורד. שמירה — גם
 * באותו סכום — מאשרת את המחיר מול החישוב הנוכחי; "חזרה למחושב" מבטלת אותו.
 */
function FinalPriceModal({
  open,
  onClose,
  eventId,
  calculated,
  final,
}: {
  open: boolean
  onClose: () => void
  eventId: string
  calculated: number
  final: EventFinalPrice | null
}) {
  const toast = useToast()
  const set = useSetEventFinalPrice()
  const [raw, setRaw] = useState('')
  const [note, setNote] = useState('')

  const [openedFor, setOpenedFor] = useState(false)
  if (open !== openedFor) {
    setOpenedFor(open)
    if (open) {
      setRaw(final ? String(Number(final.amount)) : '')
      setNote(final?.note ?? '')
    }
  }

  // אפס מותר: "לא קיבלתי כלום על האירוע הזה" היא הכרעה
  const amount = parseCommission(raw)
  const error = raw.trim() && amount == null ? 'סכום לא תקין' : null
  const diff = amount != null ? finalPriceDiff(calculated, amount) : null

  const save = (value: number | null) => {
    set.mutate(
      { eventId, amount: value, note: value == null ? null : note.trim() || null },
      {
        onSuccess: () => {
          toast.success(value == null ? 'האירוע חזר לסכום המחושב' : `נקבע מחיר סופי של ${fmtMoney(value)}`)
          onClose()
        },
        onError: (e) => toast.error(errorMessage(e)),
      },
    )
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="מחיר סופי"
      description="כמה מגיע לוייפר על האירוע בפועל, במקום הסכום המחושב. היתרה, מסך התשלומים והרווח בדשבורד נספרים לפיו."
      footer={
        <>
          {final && (
            <Button variant="ghost" loading={set.isPending && set.variables?.amount == null} onClick={() => save(null)}>
              חזרה למחושב
            </Button>
          )}
          <Button className="ms-auto" onClick={onClose}>
            ביטול
          </Button>
          <Button
            variant="primary"
            loading={set.isPending && set.variables?.amount != null}
            disabled={amount == null}
            onClick={() => save(amount)}
          >
            שמירה
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {final?.stale && (
          <p className="rounded-lg border border-warning-border bg-warning-subtle px-3 py-2 type-caption text-warning-text">
            {finalStaleNote(Number(final.basis), calculated, fmtMoney)} שמירה — גם באותו סכום — מאשרת את המחיר
            מול החישוב החדש.
          </p>
        )}

        <div className="flex items-baseline justify-between gap-3 rounded-lg bg-subtle/60 px-3 py-2">
          <span className="type-caption text-ink-tertiary">הסכום המחושב</span>
          <span dir="ltr" className="tabular-nums type-body font-semibold">
            {fmtMoney(calculated)}
          </span>
        </div>

        <Field label="מחיר סופי (₪)" required error={error ?? undefined}>
          <Input
            autoFocus
            inputMode="decimal"
            dir="ltr"
            placeholder="0"
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
          />
        </Field>

        {diff && (
          <div className="space-y-1">
            <div className="flex items-baseline justify-between gap-3">
              <span className="type-caption text-ink-tertiary">הפרש מהחישוב</span>
              <span
                dir="ltr"
                className={cx('tabular-nums type-body font-semibold', DIFF_TONES[diff.direction])}
              >
                {fmtSignedMoney(diff.delta, fmtMoney)} {fmtSignedPct(diff.pct)}
              </span>
            </div>
            {diff.direction !== 'same' && (
              <p className="type-caption text-ink-tertiary">
                בדשבורד ההפרש נספר ברווח ובפילוח ההכנסות — מתוך עמלות הריהוט החדש והישן. הובלות ולוגיסטיקה
                אינן זזות.
              </p>
            )}
          </div>
        )}

        <Field label="הערה">
          <Textarea
            autoGrow
            rows={2}
            placeholder="למשל: סוכם בטלפון עם הלקוח"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
      </div>
    </Modal>
  )
}

/** מתחת לשורה שהעמלה עליה ידנית (0212): על כמה נקבעה, או שהמפרט זז ממנה. */
function CommissionNote({ line }: { line: EventPaymentLine }) {
  const note = commissionNote(line, fmtMoney)
  return (
    <span
      className={cx(
        'mt-0.5 flex items-start gap-1',
        note.tone === 'warning' ? 'font-medium text-warning-text' : 'tabular-nums',
      )}
    >
      {note.tone === 'warning' && <AlertTriangle size={ICON.xs} strokeWidth={STROKE} className="mt-0.5 shrink-0" />}
      {note.text}
    </span>
  )
}

/** מתחת לשורה שהסכום עליה נקבע ביד (0242): ומה ההזמנה אומרת עכשיו. */
function ManualNote({ line }: { line: EventPaymentLine }) {
  const note = manualNote(line, fmtMoney)
  if (!note) return null
  return (
    <span
      className={cx(
        'mt-0.5 flex items-start gap-1',
        note.tone === 'warning' ? 'font-medium text-warning-text' : 'tabular-nums',
      )}
    >
      {note.tone === 'warning' && <AlertTriangle size={ICON.xs} strokeWidth={STROKE} className="mt-0.5 shrink-0" />}
      {note.text}
    </span>
  )
}

/**
 * קביעת העמלה על הכיסאות (0212): סכום בשקלים, וכולו של וייפר. שמירה — גם
 * באותו סכום — מאשרת את הסכום הנוכחי כבסיס, וכך "המפרט השתנה" יורד.
 */
function CommissionModal({
  line,
  onClose,
  eventId,
}: {
  line: EventPaymentLine | null
  onClose: () => void
  eventId: string
}) {
  const toast = useToast()
  const set = useSetIncomeCommission()
  const [raw, setRaw] = useState('')

  const [openedFor, setOpenedFor] = useState<string | null>(null)
  const key = line?.key ?? null
  if (key !== openedFor) {
    setOpenedFor(key)
    if (line) setRaw(line.commission != null ? String(Number(line.commission)) : '')
  }

  const gross = Number(line?.gross ?? 0)
  const amount = parseCommission(raw)
  const error = raw.trim() ? commissionError(amount, gross) : null

  const save = (value: number | null) => {
    if (!line?.category_id) return
    set.mutate(
      { eventId, categoryId: line.category_id, amount: value },
      {
        onSuccess: () => {
          toast.success(value == null ? 'העמלה נמחקה' : `נקבעה עמלה של ${fmtMoney(value)}`)
          onClose()
        },
        onError: (e) => toast.error(errorMessage(e)),
      },
    )
  }

  return (
    <Modal
      open={!!line}
      onClose={onClose}
      title={line ? `עמלה — ${line.label}` : 'עמלה'}
      description={`הסכום: ${fmtMoney(gross)}. העמלה שתקבע כאן נספרת כולה לוייפר.`}
      footer={
        <>
          {line?.commission != null && (
            <Button variant="ghost" loading={set.isPending && set.variables?.amount == null} onClick={() => save(null)}>
              מחיקת העמלה
            </Button>
          )}
          <Button className="ms-auto" onClick={onClose}>
            ביטול
          </Button>
          <Button
            variant="primary"
            loading={set.isPending && set.variables?.amount != null}
            disabled={amount == null || !!error}
            onClick={() => save(amount)}
          >
            שמירה
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {line?.commission_stale && (
          <p className="rounded-lg border border-warning-border bg-warning-subtle px-3 py-2 type-caption text-warning-text">
            המפרט השתנה לאחר קביעת העמלה: היא נקבעה על {fmtMoney(Number(line.commission_basis ?? 0))}, והסכום
            עכשיו {fmtMoney(gross)}. שמירה — גם באותו סכום — מאשרת את העמלה מול הסכום החדש.
          </p>
        )}
        <Field label="עמלה (₪)" required error={error ?? undefined}>
          <Input
            autoFocus
            inputMode="decimal"
            dir="ltr"
            placeholder="0"
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
          />
        </Field>
      </div>
    </Modal>
  )
}

/**
 * עריכת הסכומים של האירוע (0212): כל קטגוריה שמופעלת ללקוח, ושדה ריק מוחק.
 * קטגוריה שהסכום שלה מגיע מ-ViperFlow בזמן שהסנכרון רץ מוצגת נעולה — השרת
 * היה דוחה אותה ממילא.
 */
function IncomeEditModal({
  open,
  onClose,
  eventId,
  categories,
}: {
  open: boolean
  onClose: () => void
  eventId: string
  categories: EventIncomeEditCategory[]
}) {
  const toast = useToast()
  const save = useSaveEventIncome()
  const [values, setValues] = useState<Record<string, string>>({})

  const [openedFor, setOpenedFor] = useState(false)
  if (open !== openedFor) {
    setOpenedFor(open)
    if (open) {
      setValues(Object.fromEntries(categories.map((c) => [c.id, c.amount != null ? String(Number(c.amount)) : ''])))
    }
  }

  const invalid = categories.some((c) => {
    const v = (values[c.id] ?? '').trim()
    return c.editable && v !== '' && parseCommission(v) == null
  })

  const submit = () => {
    const amounts = Object.fromEntries(
      categories
        .filter((c) => c.editable)
        .map((c) => {
          const v = (values[c.id] ?? '').trim()
          const n = v === '' ? null : parseCommission(v)
          return [c.id, n == null ? '' : String(n)]
        }),
    )
    save.mutate(
      { eventId, amounts },
      {
        onSuccess: () => {
          toast.success('הסכומים נשמרו')
          onClose()
        },
        onError: (e) => toast.error(errorMessage(e)),
      },
    )
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="עריכת סכומים"
      description="הסכום המלא של כל קטגוריה. העמלה של וייפר נגזרת ממנו — באחוז של הלקוח, או בעמלה שנקבעה ביד."
      footer={
        <>
          <Button className="ms-auto" onClick={onClose}>
            ביטול
          </Button>
          <Button variant="primary" loading={save.isPending} disabled={invalid} onClick={submit}>
            שמירה
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {categories.map((c) => {
          const v = values[c.id] ?? ''
          const bad = c.editable && v.trim() !== '' && parseCommission(v) == null
          return (
            <Field
              key={c.id}
              label={`${c.name} (₪)`}
              hint={incomeFieldHint(c, fmtMoney)}
              error={bad ? 'סכום לא תקין' : undefined}
            >
              <Input
                inputMode="decimal"
                dir="ltr"
                placeholder="0"
                disabled={!c.editable}
                value={v}
                onChange={(e) => setValues((prev) => ({ ...prev, [c.id]: e.target.value }))}
              />
            </Field>
          )
        })}
      </div>
    </Modal>
  )
}

/** חיוב ידני על האירוע (0207): על מה, כמה, והערה. */
function AddChargeModal({ open, onClose, eventId }: { open: boolean; onClose: () => void; eventId: string }) {
  const toast = useToast()
  const add = useAddEventCharge()
  const [label, setLabel] = useState('')
  const [raw, setRaw] = useState('')
  const [note, setNote] = useState('')

  const [openedFor, setOpenedFor] = useState(false)
  if (open !== openedFor) {
    setOpenedFor(open)
    if (open) {
      setLabel('')
      setRaw('')
      setNote('')
    }
  }

  const amount = parseAmount(raw)
  const valid = amount != null && !!label.trim()

  const save = () => {
    if (amount == null) return
    add.mutate(
      { eventId, label: label.trim(), amount, note: note.trim() || null },
      {
        onSuccess: () => {
          toast.success(`נוסף חיוב של ${fmtMoney(amount)}`)
          onClose()
        },
        onError: (e) => toast.error(errorMessage(e)),
      },
    )
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="הוספת חיוב"
      description="סכום נוסף שמגיע על האירוע — נכנס ל״סך הכול מגיע״ וליתרה"
      footer={
        <>
          <Button className="ms-auto" onClick={onClose}>
            ביטול
          </Button>
          <Button variant="primary" loading={add.isPending} disabled={!valid} onClick={save}>
            שמירה
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="על מה" required>
          <Input autoFocus placeholder="למשל: עלות ייצור" value={label} onChange={(e) => setLabel(e.target.value)} />
        </Field>
        <Field label="סכום (₪)" required error={raw.trim() && amount == null ? 'סכום לא תקין' : undefined}>
          <Input inputMode="decimal" dir="ltr" placeholder="0" value={raw} onChange={(e) => setRaw(e.target.value)} />
        </Field>
        <Field label="הערות">
          <Textarea autoGrow rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Modal>
  )
}

type AmountMode = 'full' | 'partial'

/**
 * "הוסף תשלום": כל הסכום או חלק ממנו, מזומן או אחר עם הערה, ותאריך — היום,
 * אלא אם נבחר אחר. השרת רושם את היתרה החדשה; החלון רק אומר אותה.
 */
export function CollectPaymentModal({
  open,
  onClose,
  eventId,
  balance,
}: {
  open: boolean
  onClose: () => void
  eventId: string
  balance: number
}) {
  const toast = useToast()
  const add = useAddEventPayment()
  const hasBalance = balance > 0
  const [mode, setMode] = useState<AmountMode>('full')
  const [raw, setRaw] = useState('')
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const [note, setNote] = useState('')
  const [date, setDate] = useState('')

  // הטופס מאותחל בכל פתיחה — אותו דפוס של חלון התקבולים
  const [openedFor, setOpenedFor] = useState(false)
  if (open !== openedFor) {
    setOpenedFor(open)
    if (open) {
      setMode(hasBalance ? 'full' : 'partial')
      setRaw('')
      setMethod('cash')
      setNote('')
      setDate(format(new Date(), 'yyyy-MM-dd'))
    }
  }

  const amount = mode === 'full' ? (hasBalance ? Math.round(balance * 100) / 100 : null) : parseAmount(raw)
  const warning = overpayWarning(amount, balance)
  const valid = amount != null && !!date

  const save = () => {
    if (amount == null) return
    add.mutate(
      { eventId, amount, method, note: note.trim() || null, receivedAt: date || null },
      {
        onSuccess: () => {
          const left = Math.round((balance - amount) * 100) / 100
          toast.success(
            left > 0
              ? `נרשם תשלום של ${fmtMoney(amount)} · נותרו ${fmtMoney(left)}`
              : `נרשם תשלום של ${fmtMoney(amount)} · האירוע שולם במלואו`,
          )
          onClose()
        },
        onError: (e) => toast.error(errorMessage(e)),
      },
    )
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="הוסף תשלום"
      description={hasBalance ? `יתרה לתשלום: ${fmtMoney(balance)}` : 'לאירוע הזה אין יתרה פתוחה'}
      footer={
        <>
          <Button className="ms-auto" onClick={onClose}>
            ביטול
          </Button>
          <Button variant="primary" loading={add.isPending} disabled={!valid} onClick={save}>
            שמירה
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="סכום">
          <SegmentedControl<AmountMode>
            block
            items={[
              { key: 'full', label: hasBalance ? `כל הסכום · ${fmtMoney(balance)}` : 'כל הסכום' },
              { key: 'partial', label: 'חלק מהסכום' },
            ]}
            value={mode}
            onChange={(m) => {
              if (m === 'full' && !hasBalance) return
              setMode(m)
            }}
          />
        </Field>

        {mode === 'partial' && (
          <Field label="כמה התקבל (₪)" required error={raw.trim() && amount == null ? 'סכום לא תקין' : undefined}>
            <Input
              inputMode="decimal"
              dir="ltr"
              autoFocus
              placeholder="0"
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
            />
          </Field>
        )}

        {warning && (
          <p className="rounded-lg border border-warning-border bg-warning-subtle px-3 py-2 type-caption text-warning-text">
            {warning}
          </p>
        )}

        <Field label="אמצעי תשלום">
          <SegmentedControl<PaymentMethod>
            block
            items={[
              { key: 'cash', label: METHOD_LABELS.cash },
              { key: 'other', label: METHOD_LABELS.other },
            ]}
            value={method}
            onChange={setMethod}
          />
        </Field>

        <Field
          label="הערות"
          hint={
            method === 'other'
              ? 'למשל: העברה בנקאית, צ׳ק, ביט — ומספר אסמכתא'
              : 'תשלום במזומן נכנס גם לארנק המזומנים'
          }
        >
          <Textarea autoGrow rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>

        <Field label="תאריך קבלה" required>
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
    </Modal>
  )
}
