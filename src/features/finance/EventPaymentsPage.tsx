import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import {
  AlertTriangle,
  Banknote,
  HandCoins,
  ICON,
  PencilLine,
  Receipt as ReceiptIcon,
  STROKE,
  XCircle,
} from '../../components/ui/icons'
import {
  Badge,
  Button,
  Card,
  CardBody,
  DataTable,
  EmptyState,
  FilterBar,
  Input,
  Modal,
  PageHeader,
  SearchInput,
  SegmentedControl,
  StatCard,
  cx,
  fmtMoney,
} from '../../components/ui'
import type { Column } from '../../components/ui'
import { PERM } from '../../lib/permissions'
import { RequirePermission } from '../auth/guards'
import { fmtDate } from '../../lib/dates'
import type { EventPaymentRow } from '../../types/domain'
import { useEventPaymentsDashboard } from '../dashboard/dashboardQueries'
import { EventPaymentsCard } from './EventPaymentsCard'
import { useEventPaymentsList } from './eventPaymentQueries'
import {
  PRESET_LABELS,
  STATE_LABELS,
  STATE_TONES,
  finalPriceDiff,
  fmtSignedMoney,
  fmtSignedPct,
  matchesFilter,
  paymentState,
  presetRange,
  rangeError,
} from './eventPayments'
import type { PaymentFilter, RangePreset } from './eventPayments'

const FILTERS: { key: PaymentFilter; label: string }[] = [
  { key: 'all', label: 'הכול' },
  { key: 'open', label: 'פתוחים' },
  { key: 'unpaid', label: 'לא שולם' },
  { key: 'partial', label: 'חלקי' },
  { key: 'paid', label: 'שולם' },
]

/* ‏0249: מופיע רק כשיש בטווח אירוע במחיר סופי */
const FINAL_FILTER: { key: PaymentFilter; label: string } = { key: 'final', label: 'מחיר סופי' }

const DIFF_TONES = {
  below: 'text-error-text',
  above: 'text-success-text',
  same: 'text-ink-tertiary',
} as const

/** ‏0249: לשורה יש מחיר סופי (שרת מלפני 0249 אינו שולח את השדה) */
function hasFinal(r: EventPaymentRow): boolean {
  return r.final_price != null
}

const PRESETS: RangePreset[] = ['month', 'prev_month', 'quarter', 'year']

const ALL_CUSTOMERS = 'all'

/**
 * תשלומי אירועים (0205): כל האירועים של לקוחות שהמודול פתוח להם, בטווח
 * תאריכי האירוע — כמה מגיע, כמה שולם, מה היתרה. לחיצה על שורה פותחת את
 * היסטוריית התשלומים של האירוע ואת "הוסף תשלום", אותו תוכן בדיוק כמו בדף
 * האירוע.
 *
 * פס הסיכום אינו נספר כאן אלא נשאל מ-`event_payments_dashboard` — אותה פונקציה
 * שמזינה את כרטיסי הדשבורד, כדי שהמסכים לא יסתרו זה את זה.
 *
 * ‏0208: כשתשלומי אירועים דלוקים אצל יותר מלקוח אחד (למשל שיא עיצובים וקיסר)
 * מופיע פילטר לקוח. רשימת הלקוחות באה מהשרת (`customer_options`) — כל מי
 * שהמתג דלוק אצלו, גם אם אין לו אירועים בטווח — כדי שהפילטר לא יופיע וייעלם
 * בדפדוף בין חודשים. הטבלה מסוננת כאן (בחירת שורות), והסיכום בשרת.
 *
 * ‏0249: אירוע שנקבע לו מחיר סופי — "מגיע" הוא המחיר הסופי, ולצדו עמודות
 * "מחושב" ו"הפרש" (רק כשיש בטווח אירוע כזה, כדי שחודש רגיל לא יישא שתי עמודות
 * שחוזרות על "מגיע"), סינון "מחיר סופי", וכרטיס סיכום: כמה זה זז מהחישוב.
 */
export default function EventPaymentsPage() {
  const navigate = useNavigate()
  const [range, setRange] = useState(() => presetRange('month', new Date()))
  const [preset, setPreset] = useState<RangePreset | null>('month')
  const [filter, setFilter] = useState<PaymentFilter>('all')
  const [search, setSearch] = useState('')
  const [customerId, setCustomerId] = useState<string | null>(null)
  const [openRow, setOpenRow] = useState<EventPaymentRow | null>(null)

  const invalid = rangeError(range.from, range.to)
  const { data: rows = [], isLoading, error, refetch } = useEventPaymentsList(range.from, range.to, !invalid)
  const { data: summary } = useEventPaymentsDashboard(range.from, range.to, !invalid, customerId)

  const customerOptions = summary?.customer_options ?? []
  /* לקוח שנבחר והמתג כבה אצלו מאז — חוזרים ל"כל הלקוחות", גם בטבלה וגם בסיכום,
     במקום לסנן לריק. עדכון בזמן רינדור, בתנאי, הוא הדרך של React לגזור state
     מנתון שהגיע — בלי אפקט ובלי רינדור ביניים עם סיכום של לקוח אחר. */
  if (customerId && summary && !customerOptions.some((c) => c.id === customerId)) setCustomerId(null)
  const customer = customerId

  const customerRows = useMemo(
    () => (customer ? rows.filter((r) => r.customer_id === customer) : rows),
    [rows, customer],
  )
  const manyCustomers = useMemo(() => new Set(customerRows.map((r) => r.customer_id)).size > 1, [customerRows])
  const anyFinal = useMemo(() => customerRows.some(hasFinal), [customerRows])
  /* סינון "מחיר סופי" שנשאר דלוק כשעוברים לטווח בלי אירוע כזה — חוזרים ל"הכול"
     במקום טבלה ריקה בלי כפתור שמסביר אותה. */
  if (filter === 'final' && !anyFinal && !isLoading) setFilter('all')

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return customerRows.filter(
      (r) =>
        matchesFilter(Number(r.due), Number(r.paid), filter, hasFinal(r)) &&
        (!q ||
          (r.end_client_name ?? '').toLowerCase().includes(q) ||
          (r.event_number ?? '').toLowerCase().includes(q) ||
          r.customer_name.toLowerCase().includes(q)),
    )
  }, [customerRows, filter, search])

  const finalEvents = Number(summary?.final_events ?? 0)
  const finalDelta = Number(summary?.final_delta ?? 0)
  const finalPct = finalEvents > 0 ? finalPriceDiff(Number(summary?.final_calculated ?? 0), Number(summary?.final_total ?? 0)).pct : null

  const pickPreset = (p: RangePreset) => {
    setPreset(p)
    setRange(presetRange(p, new Date()))
  }

  const columns: Column<EventPaymentRow>[] = [
    {
      key: 'event_date',
      header: 'תאריך',
      sticky: true,
      fixed: true,
      width: 110,
      render: (r) => <span className="tabular">{fmtDate(r.event_date)}</span>,
      sortValue: (r) => r.event_date,
    },
    {
      key: 'event',
      header: 'אירוע',
      minWidth: 180,
      render: (r) => (
        <span className="flex min-w-0 items-center gap-2">
          <span className={cx('truncate font-medium', r.cancelled && 'text-ink-tertiary line-through')}>
            {r.end_client_name || 'אירוע'}
          </span>
          {r.event_number && <span className="shrink-0 tabular type-caption text-ink-tertiary">#{r.event_number}</span>}
          {r.cancelled && <Badge tone="neutral">בוטל</Badge>}
        </span>
      ),
      sortValue: (r) => r.end_client_name ?? '',
    },
    ...(manyCustomers
      ? [
          {
            key: 'customer',
            header: 'לקוח',
            render: (r: EventPaymentRow) => (
              <span className="flex items-center gap-2">
                <span
                  className="size-2 shrink-0 rounded-full"
                  style={{ background: r.customer_color ?? '#8a93a5' }}
                  aria-hidden
                />
                <span className="truncate">{r.customer_name}</span>
              </span>
            ),
            sortValue: (r: EventPaymentRow) => r.customer_name,
          },
        ]
      : []),
    ...(anyFinal
      ? [
          {
            key: 'calculated',
            header: 'מחושב',
            align: 'end' as const,
            render: (r: EventPaymentRow) => (
              <span className={cx('tabular', hasFinal(r) ? 'text-ink-tertiary' : 'text-ink-secondary')}>
                {fmtMoney(Number(r.calculated ?? r.due))}
              </span>
            ),
            sortValue: (r: EventPaymentRow) => Number(r.calculated ?? r.due),
          },
        ]
      : []),
    {
      key: 'due',
      header: 'מגיע',
      align: 'end',
      render: (r) => (
        <span className="inline-flex items-center gap-1.5">
          {r.final_stale && (
            <span title="החישוב השתנה אחרי שנקבע המחיר הסופי" className="text-warning-text">
              <AlertTriangle size={ICON.sm} strokeWidth={STROKE} aria-label="החישוב השתנה אחרי שנקבע המחיר הסופי" />
            </span>
          )}
          {hasFinal(r) && <Badge tone="info">סופי</Badge>}
          <span className="tabular">{fmtMoney(Number(r.due))}</span>
        </span>
      ),
      sortValue: (r) => Number(r.due),
    },
    ...(anyFinal
      ? [
          {
            key: 'final_diff',
            header: 'הפרש',
            align: 'end' as const,
            render: (r: EventPaymentRow) => {
              if (!hasFinal(r)) return <span className="type-caption text-ink-tertiary">—</span>
              const diff = finalPriceDiff(Number(r.calculated ?? r.due), Number(r.final_price))
              return (
                <span className={cx('tabular font-medium', DIFF_TONES[diff.direction])} dir="ltr">
                  {fmtSignedMoney(diff.delta, fmtMoney)}
                </span>
              )
            },
            sortValue: (r: EventPaymentRow) =>
              hasFinal(r) ? Number(r.final_price) - Number(r.calculated ?? r.due) : 0,
          },
        ]
      : []),
    {
      key: 'paid',
      header: 'שולם',
      align: 'end',
      render: (r) => <span className="tabular text-success-text">{fmtMoney(Number(r.paid))}</span>,
      sortValue: (r) => Number(r.paid),
    },
    {
      key: 'balance',
      header: 'יתרה',
      align: 'end',
      render: (r) => (
        <span
          className={cx(
            'tabular font-semibold',
            Number(r.balance) > 0 ? 'text-error-text' : Number(r.balance) < 0 ? 'text-info-text' : 'text-success-text',
          )}
        >
          {fmtMoney(Number(r.balance))}
        </span>
      ),
      sortValue: (r) => Number(r.balance),
    },
    {
      key: 'state',
      header: 'מצב',
      render: (r) => {
        const s = paymentState(Number(r.due), Number(r.paid))
        return <Badge tone={STATE_TONES[s]}>{STATE_LABELS[s]}</Badge>
      },
      sortValue: (r) => paymentState(Number(r.due), Number(r.paid)),
    },
    {
      key: 'last_paid_at',
      header: 'תשלום אחרון',
      render: (r) =>
        r.last_paid_at ? (
          <span className="tabular type-caption text-ink-secondary">
            {fmtDate(r.last_paid_at)}
            {r.payments_count > 1 && <span className="text-ink-tertiary"> · {r.payments_count} תשלומים</span>}
          </span>
        ) : (
          <span className="type-caption text-ink-tertiary">—</span>
        ),
      sortValue: (r) => r.last_paid_at ?? '',
    },
  ]

  return (
    <RequirePermission perm={PERM.FINANCE_EVENT_PAYMENTS_VIEW}>
      <div className="space-y-4">
        <PageHeader
          title="תשלומי אירועים"
          subtitle="כמה מגיע על כל אירוע, כמה שולם ומה נשאר — לפי תאריך האירוע"
        >
          <FilterBar>
            {/* גלילה ולא דחיסה: בטלפון חמש התוויות רחבות מהמסך */}
            <div className="max-w-full overflow-x-auto">
              <SegmentedControl<RangePreset | 'custom'>
                items={[
                  ...PRESETS.map((p) => ({ key: p, label: PRESET_LABELS[p] })),
                  { key: 'custom' as const, label: 'טווח' },
                ]}
                value={preset ?? 'custom'}
                onChange={(k) => (k === 'custom' ? setPreset(null) : pickPreset(k))}
              />
            </div>
            <div className="flex items-center gap-1.5">
              <Input
                type="date"
                aria-label="מתאריך"
                value={range.from}
                onChange={(e) => {
                  setPreset(null)
                  setRange((r) => ({ ...r, from: e.target.value }))
                }}
                className="w-40"
              />
              <span className="type-caption text-ink-tertiary">עד</span>
              <Input
                type="date"
                aria-label="עד תאריך"
                value={range.to}
                onChange={(e) => {
                  setPreset(null)
                  setRange((r) => ({ ...r, to: e.target.value }))
                }}
                className="w-40"
              />
            </div>
            {customerOptions.length > 1 && (
              <div className="max-w-full overflow-x-auto">
                <SegmentedControl<string>
                  items={[
                    { key: ALL_CUSTOMERS, label: 'כל הלקוחות' },
                    ...customerOptions.map((c) => ({
                      key: c.id,
                      label: (
                        <span className="flex items-center gap-1.5">
                          <span
                            className="size-2 shrink-0 rounded-full"
                            style={{ background: c.color ?? '#8a93a5' }}
                            aria-hidden
                          />
                          {c.name}
                        </span>
                      ),
                    })),
                  ]}
                  value={customer ?? ALL_CUSTOMERS}
                  onChange={(k) => setCustomerId(k === ALL_CUSTOMERS ? null : k)}
                />
              </div>
            )}
            <SearchInput
              placeholder="חיפוש לפי שם או מספר אירוע"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onClear={() => setSearch('')}
              className="w-56"
            />
          </FilterBar>
        </PageHeader>

        {invalid && (
          <p className="flex items-center gap-2 rounded-lg border border-warning-border bg-warning-subtle px-3 py-2 type-caption text-warning-text">
            <AlertTriangle size={ICON.sm} strokeWidth={STROKE} />
            {invalid}
          </p>
        )}

        {summary && (
          <div className={cx('grid gap-3', finalEvents > 0 ? 'sm:grid-cols-2 xl:grid-cols-4' : 'sm:grid-cols-3')}>
            <StatCard
              icon={<Banknote size={ICON.xl} strokeWidth={STROKE} />}
              label="סה״כ מגיע"
              value={fmtMoney(Number(summary.due))}
              tone="#a855f7"
              hint={`${summary.events} אירועים בטווח`}
            />
            <StatCard
              icon={<ReceiptIcon size={ICON.xl} strokeWidth={STROKE} />}
              label="שולם"
              value={fmtMoney(Number(summary.paid))}
              tone="#22c55e"
              hint={`${summary.paid_events} אירועים שולמו במלואם`}
            />
            <StatCard
              icon={<XCircle size={ICON.xl} strokeWidth={STROKE} />}
              label="עוד לא שולם"
              value={fmtMoney(Number(summary.unpaid))}
              tone="#ef4444"
              hint={`${summary.open_events} אירועים עם יתרה`}
            />
            {/* ‏0249: "היה אמור להגיע 20,000, קיבלתי 10,000" — על כל הטווח */}
            {finalEvents > 0 && (
              <StatCard
                icon={<PencilLine size={ICON.xl} strokeWidth={STROKE} />}
                label="מחיר סופי מול החישוב"
                value={`${fmtSignedMoney(finalDelta, fmtMoney)} ${fmtSignedPct(finalPct)}`.trim()}
                tone="#f59e0b"
                hint={
                  `${finalEvents === 1 ? 'אירוע אחד' : `${finalEvents} אירועים`} · ` +
                  `מחושב ${fmtMoney(Number(summary.final_calculated ?? 0))} ← סופי ${fmtMoney(Number(summary.final_total ?? 0))}` +
                  (summary.final_stale ? ` · ${summary.final_stale} שהחישוב שלהם השתנה` : '')
                }
              />
            )}
          </div>
        )}

        <Card>
          <div className="flex flex-wrap items-center gap-2 border-b border-line-subtle p-3">
            <div className="max-w-full overflow-x-auto">
              <SegmentedControl<PaymentFilter>
                items={anyFinal ? [...FILTERS, FINAL_FILTER] : FILTERS}
                value={filter}
                onChange={setFilter}
              />
            </div>
            <span className="ms-auto type-caption text-ink-tertiary">{visible.length} אירועים</span>
          </div>
          <CardBody padded={false}>
            <DataTable
              rows={invalid ? [] : visible}
              columns={columns}
              getRowId={(r) => r.event_id}
              loading={isLoading && !invalid}
              error={error}
              onRetry={() => void refetch()}
              onRowClick={setOpenRow}
              storageKey="event-payments"
              defaultSort={{ key: 'event_date', dir: 'asc' }}
              empty={
                <EmptyState
                  compact
                  art="table"
                  title={customerRows.length ? 'אין אירועים שעונים על הסינון' : 'אין אירועים בטווח'}
                  description={
                    customerRows.length || customer
                      ? undefined
                      : 'מוצגים אירועים של לקוחות שתשלומי אירועים מופעלים אצלם (בכרטיס הלקוח)'
                  }
                />
              }
              mobileCard={(r) => {
                const s = paymentState(Number(r.due), Number(r.paid))
                return (
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span className="type-caption font-semibold tabular text-primary-text">
                        {fmtDate(r.event_date)}
                      </span>
                      {r.event_number && (
                        <span className="type-caption tabular text-ink-tertiary">#{r.event_number}</span>
                      )}
                      <Badge tone={STATE_TONES[s]} className="ms-auto shrink-0">
                        {STATE_LABELS[s]}
                      </Badge>
                    </div>
                    <p className="truncate type-body font-semibold">{r.end_client_name || 'אירוע'}</p>
                    <p className="flex flex-wrap gap-x-3 type-caption text-ink-secondary tabular">
                      <span>
                        {hasFinal(r) ? 'מחיר סופי' : 'מגיע'} {fmtMoney(Number(r.due))}
                      </span>
                      <span className="text-success-text">שולם {fmtMoney(Number(r.paid))}</span>
                      <span className={Number(r.balance) > 0 ? 'text-error-text' : ''}>
                        יתרה {fmtMoney(Number(r.balance))}
                      </span>
                    </p>
                    {hasFinal(r) && (
                      <MobileFinalLine
                        calculated={Number(r.calculated ?? r.due)}
                        final={Number(r.final_price)}
                        stale={!!r.final_stale}
                      />
                    )}
                  </div>
                )
              }}
            />
          </CardBody>
        </Card>

        <Modal
          open={!!openRow}
          onClose={() => setOpenRow(null)}
          size="lg"
          title={
            <span className="flex flex-wrap items-center gap-2">
              <HandCoins size={ICON.md} strokeWidth={STROKE} />
              {openRow?.end_client_name || 'אירוע'}
              {openRow?.event_number && (
                <span className="tabular type-caption text-ink-tertiary">#{openRow.event_number}</span>
              )}
            </span>
          }
          description={openRow ? `${fmtDate(openRow.event_date)} · ${openRow.customer_name}` : undefined}
          footer={
            openRow && (
              <>
                <Button className="me-auto" onClick={() => navigate(`/events/${openRow.event_id}`)}>
                  לדף האירוע
                </Button>
                <Button onClick={() => setOpenRow(null)}>סגירה</Button>
              </>
            )
          }
        >
          {openRow && <EventPaymentsCard eventId={openRow.event_id} bare />}
        </Modal>
      </div>
    </RequirePermission>
  )
}

/** בכרטיס של הטלפון (0249): מה החישוב אמר וכמה זה זז — במקום שתי העמודות. */
function MobileFinalLine({ calculated, final, stale }: { calculated: number; final: number; stale: boolean }) {
  const diff = finalPriceDiff(calculated, final)
  return (
    <p className="flex flex-wrap items-center gap-x-3 type-caption tabular text-ink-tertiary">
      <span>מחושב {fmtMoney(calculated)}</span>
      <span className={DIFF_TONES[diff.direction]}>הפרש {fmtSignedMoney(diff.delta, fmtMoney)}</span>
      {stale && (
        <span className="inline-flex items-center gap-1 text-warning-text">
          <AlertTriangle size={ICON.xs} strokeWidth={STROKE} />
          החישוב השתנה
        </span>
      )}
    </p>
  )
}
