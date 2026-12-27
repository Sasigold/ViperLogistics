import type { ReactNode } from 'react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip as RTooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { CategoricalChartFunc } from 'recharts/types/chart/types'
import { Card, CardBody, CardHeader, EmptyState, ErrorState, ProgressBar, Skeleton, cx } from '../../../components/ui'
import { fmtDate } from '../../../lib/dates'
import { ChartTooltip } from './ChartTooltip'
import { applySeriesOpts, plotHeight } from '../seriesOpts'
import type { SeriesRow } from '../seriesOpts'
import type { WidgetForm, WidgetOpts } from '../dashboardTypes'

/**
 * One card, seven ways to draw it.
 *
 * The builder proved the shape (`builder/viz/vizRenderers.tsx`): flatten the
 * data to `{key, label, value, color}` once and every renderer reads it
 * without knowing where it came from. What that file cannot do is serve the
 * hand-written widgets — it takes a `QuerySpec`, which a widget that knows the
 * shape of its own section does not have and should not have to invent.
 *
 * So this is the same idea against a plain row type. A widget hands over its
 * rows and declares which forms it can honestly be drawn in; the reader picks
 * one from the card's own menu and it costs nothing — the rows are already in
 * hand, no round trip, no new section. That is the whole reason the form is a
 * client-side option and not a server one.
 *
 * `onSelect` is the other half. A number on a dashboard is a question ("who are
 * those four?") and the answer is always on another screen, so a series that
 * can say where a row leads makes its bars, its slices and its rows clickable
 * in every form at once.
 */

const TICK = { fontSize: 11, fill: 'var(--vl-text-tertiary)' } as const
const AXIS = { tick: TICK, axisLine: false, tickLine: false } as const
const BRAND = 'var(--vl-primary)'

/** a spread wide enough that neighbouring slices never read as the same colour */
const PALETTE = Array.from({ length: 8 }, (_, i) => `var(--vl-chart-${i + 1})`)

/* ===== the card =========================================================== */

export interface SeriesCardProps {
  title: ReactNode
  subtitle?: ReactNode
  icon?: ReactNode
  actions?: ReactNode
  /** `undefined` is "not loaded"; a widget whose section declined returns null itself */
  rows: SeriesRow[] | undefined
  loading?: boolean
  form: WidgetForm
  /** plotting height from the frame; the list and table forms grow instead */
  height: number
  opts: WidgetOpts
  /** the series' name in tooltips */
  seriesName: string
  /** how a value reads — money, hours, a plain count */
  format?: (v: number) => string
  /** labels are ISO dates and get formatted as such; also disables sorting */
  timeAxis?: boolean
  /** the fallback colour when a row has none */
  fill?: string
  /**
   * What the request failed with, when it did.
   *
   * `useSection` has always returned an `error` and not one widget read it, so
   * a card whose request failed said "אין נתונים בטווח" — a different and wrong
   * statement, and the one most likely to be believed.
   */
  error?: unknown
  emptyTitle?: string
  emptyDescription?: ReactNode
  /** a way out of an empty card — "add an event", "widen the range" */
  emptyAction?: ReactNode
  /** offered beside the error; absent means the card cannot retry itself */
  onRetry?: () => void
  /** makes every bar, slice and row a link to wherever this number came from */
  onSelect?: (row: SeriesRow) => void
}

export function SeriesCard(props: SeriesCardProps) {
  const {
    title,
    subtitle,
    icon,
    actions,
    rows,
    loading,
    form,
    height,
    opts,
    error,
    emptyTitle = 'אין נתונים בטווח',
    emptyDescription,
    emptyAction,
    onRetry,
  } = props

  const shown = rows ? applySeriesOpts(rows, opts, props.timeAxis) : undefined
  const busy = loading || rows === undefined

  return (
    <Card>
      <CardHeader title={title} subtitle={subtitle} icon={icon} actions={actions} />
      <CardBody padded={form === 'list' || form === 'table' ? false : undefined}>
        {error != null && !shown?.length ? (
          <ErrorState error={error} onRetry={onRetry} />
        ) : busy ? (
          <Skeleton className="m-4 w-[calc(100%-2rem)]" style={{ height: Math.max(120, height) }} />
        ) : !shown?.length ? (
          /* An empty card is where a dashboard usually gives up. It is also the
             one moment the reader is most likely to act, so the state says what
             would fill it rather than only that it is empty. */
          <EmptyState
            compact
            art="table"
            title={emptyTitle}
            description={emptyDescription}
            action={emptyAction}
          />
        ) : (
          <SeriesBody {...props} rows={shown} />
        )}
      </CardBody>
    </Card>
  )
}

/* ===== the seven forms ==================================================== */

function SeriesBody({
  rows,
  form,
  height,
  opts,
  seriesName,
  format,
  timeAxis,
  fill,
  onSelect,
}: SeriesCardProps & { rows: SeriesRow[] }) {
  const fmt = format ?? ((v: number) => v.toLocaleString('he-IL', { maximumFractionDigits: 1 }))
  const data = rows.map((r, i) => ({
    ...r,
    name: timeAxis ? fmtDate(r.label) : r.label,
    /* רק בעוגה הצבע הוא הזהות; בשאר הצורות השם כתוב ליד, וגוון אחד מספיק */
    fill: r.color ?? fill ?? (form === 'donut' ? PALETTE[i % PALETTE.length] : BRAND),
  }))
  /* A `Bar` cell and a `Pie` slice are handed the datum itself, spread onto the
     shape, so `pick` reads it straight off the argument.

     A line and an area cannot use the same handler, and this is the part that
     is easy to get wrong: an object-form `activeDot={{ onClick }}` goes through
     recharts' `adaptEventHandlers`, which calls the handler with the *config
     object* as its first argument — so it fires, receives `{onClick, cursor}`,
     finds no row, and does nothing, while the dot still shows a pointer
     cursor. Those two charts take the click on the chart instead, where
     `activeTooltipIndex` names the row. */
  const pick = onSelect
    ? (d: unknown) => {
        const row = d as SeriesRow | undefined
        if (row?.key) onSelect(row)
      }
    : undefined
  const pickByIndex: CategoricalChartFunc | undefined = onSelect
    ? (state) => {
        /* `activeTooltipIndex` is `number | TooltipIndex | undefined`, and
           TooltipIndex is a string in the polar charts. Only an integer names a
           row here. */
        const at = Number(state?.activeTooltipIndex)
        const row = Number.isInteger(at) ? rows[at] : undefined
        if (row) onSelect(row)
      }
    : undefined
  const clickable = !!onSelect

  if (form === 'table' || form === 'list') {
    return <RowsView rows={rows} form={form} fmt={fmt} timeAxis={timeAxis} fill={fill} opts={opts} onSelect={onSelect} />
  }

  const chart = () => {
    switch (form) {
      case 'row':
        return (
          <BarChart data={data} layout="vertical" margin={{ top: 4, right: 12, bottom: 4, left: 4 }}>
            <XAxis type="number" {...AXIS} />
            <YAxis type="category" dataKey="name" width={96} interval={0} {...AXIS} />
            <RTooltip cursor={{ fill: 'var(--vl-hover)' }} content={<ChartTooltip format={fmt} />} />
            <Bar dataKey="value" name={seriesName} radius={[0, 4, 4, 0]} maxBarSize={18} onClick={pick}>
              {data.map((d, i) => (
                <Cell key={i} fill={d.fill} cursor={clickable ? 'pointer' : undefined} />
              ))}
            </Bar>
          </BarChart>
        )
      case 'line':
        return (
          <LineChart data={data} margin={{ top: 4, right: 8, bottom: 4, left: -20 }} onClick={pickByIndex}>
            <XAxis dataKey="name" {...AXIS} />
            <YAxis {...AXIS} />
            <RTooltip content={<ChartTooltip format={fmt} />} />
            <Line
              type="monotone"
              dataKey="value"
              name={seriesName}
              stroke={fill ?? BRAND}
              strokeWidth={2}
              dot={data.length <= 12}
              activeDot={{ cursor: clickable ? 'pointer' : undefined }}
            />
          </LineChart>
        )
      case 'area':
        return (
          <AreaChart data={data} margin={{ top: 4, right: 8, bottom: 4, left: -20 }} onClick={pickByIndex}>
            <defs>
              <linearGradient id="vl-series-area" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={fill ?? BRAND} stopOpacity={0.35} />
                <stop offset="100%" stopColor={fill ?? BRAND} stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <XAxis dataKey="name" {...AXIS} />
            <YAxis {...AXIS} />
            <RTooltip content={<ChartTooltip format={fmt} />} />
            <Area
              type="monotone"
              dataKey="value"
              name={seriesName}
              stroke={fill ?? BRAND}
              strokeWidth={2}
              fill="url(#vl-series-area)"
              activeDot={{ cursor: clickable ? 'pointer' : undefined }}
            />
          </AreaChart>
        )
      case 'donut':
        return (
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="name"
              innerRadius="55%"
              outerRadius="82%"
              paddingAngle={2}
              onClick={pick}
            >
              {data.map((d, i) => (
                <Cell key={i} fill={d.fill} cursor={clickable ? 'pointer' : undefined} />
              ))}
            </Pie>
            <RTooltip content={<ChartTooltip format={fmt} />} />
          </PieChart>
        )
      default:
        return (
          <BarChart data={data} margin={{ top: 4, right: 4, bottom: 4, left: -20 }}>
            <XAxis
              dataKey="name"
              {...AXIS}
              interval={0}
              angle={timeAxis ? 0 : -25}
              textAnchor={timeAxis ? 'middle' : 'end'}
              height={timeAxis ? 24 : 54}
            />
            <YAxis {...AXIS} />
            <RTooltip cursor={{ fill: 'var(--vl-hover)' }} content={<ChartTooltip format={fmt} />} />
            <Bar dataKey="value" name={seriesName} radius={[4, 4, 0, 0]} maxBarSize={44} onClick={pick}>
              {data.map((d, i) => (
                <Cell key={i} fill={d.fill} cursor={clickable ? 'pointer' : undefined} />
              ))}
            </Bar>
          </BarChart>
        )
    }
  }

  const plot = (
    <ResponsiveContainer width="100%" height={plotHeight(form, rows.length, height || 250) - (form === 'donut' ? 56 : 0)}>
      {chart()}
    </ResponsiveContainer>
  )
  if (form !== 'donut') return plot

  /* עוגה בלי שמות אומרת צורה ולא תוכן; המקרא יושב תחתיה, לחיץ כמו הפרוסות */
  return (
    <>
      {plot}
      <ul className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-1.5">
        {data.map((d, i) => {
          const item = (
            <>
              <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: d.fill }} aria-hidden />
              <span className="truncate">{d.name}</span>
              {opts.values !== false && <span className="shrink-0 font-semibold tabular text-ink">{fmt(d.value)}</span>}
            </>
          )
          const cls = 'flex max-w-full items-center gap-1.5 type-caption text-ink-secondary'
          return (
            <li key={d.key} className="min-w-0 max-w-full">
              {onSelect ? (
                <button type="button" onClick={() => onSelect(rows[i])} className={cx(cls, 'rounded transition-colors hover:text-ink')}>
                  {item}
                </button>
              ) : (
                <span className={cls}>{item}</span>
              )}
            </li>
          )
        })}
      </ul>
    </>
  )
}

/* ===== the two forms that are not charts ==================================
   `list` is the progress-bar shape the spend and mix cards already use — it
   reads a share at a glance and survives a single row, which is exactly where
   a bar chart stops being a picture of anything. `table` is the fallback that
   always renders, and the honest answer for a card somebody wants to read as
   numbers rather than look at.                                              */

function RowsView({
  rows,
  form,
  fmt,
  timeAxis,
  fill,
  opts,
  onSelect,
}: {
  rows: SeriesRow[]
  form: 'list' | 'table'
  fmt: (v: number) => string
  timeAxis?: boolean
  fill?: string
  opts: WidgetOpts
  onSelect?: (row: SeriesRow) => void
}) {
  const max = rows.reduce((m, r) => Math.max(m, r.value), 0)
  const total = rows.reduce((s, r) => s + r.value, 0)
  const label = (r: SeriesRow) => (timeAxis ? fmtDate(r.label) : r.label)
  /* The option's own hint says "בטבלה וברשימה", so it has to reach both. The
     row's own hint still wins where it has one — it says something the number
     does not (a date, a share) — and turning the numbers off removes the number
     rather than the hint. */
  const showValues = opts.values !== false

  if (form === 'list') {
    return (
      <div className="space-y-3 p-4 sm:px-5">
        {rows.map((r) => {
          const bar = (
            <ProgressBar
              value={r.value}
              max={max || 1}
              color={r.color ?? fill ?? BRAND}
              label={label(r)}
              hint={r.hint ?? (showValues ? fmt(r.value) : undefined)}
            />
          )
          return onSelect ? (
            <button
              key={r.key}
              type="button"
              onClick={() => onSelect(r)}
              className="-mx-1 block w-[calc(100%+0.5rem)] rounded-lg px-1 py-0.5 text-start transition-colors hover:bg-hover"
            >
              {bar}
            </button>
          ) : (
            <div key={r.key}>{bar}</div>
          )
        })}
      </div>
    )
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <tbody>
          {rows.map((r) => (
            /* `role`/`tabIndex`/Enter rather than a bare `onClick`: a row you can
               only reach with a mouse is a drill-down half the readers do not
               have. The charts are unavoidably pointer-only, which is part of
               why every one of them can be switched to this form. */
            <tr
              key={r.key}
              role={onSelect ? 'button' : undefined}
              tabIndex={onSelect ? 0 : undefined}
              onClick={onSelect ? () => onSelect(r) : undefined}
              onKeyDown={
                onSelect
                  ? (e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        onSelect(r)
                      }
                    }
                  : undefined
              }
              className={cx(
                'border-b border-line-subtle last:border-0',
                onSelect &&
                  'cursor-pointer transition-colors hover:bg-hover focus-visible:bg-hover focus-visible:outline-none',
              )}
            >
              <td className="px-4 py-2.5 type-caption sm:px-5 text-ink-secondary">
                <span className="flex items-center gap-2">
                  {r.color && (
                    <span className="size-2.5 shrink-0 rounded-full" style={{ background: r.color }} aria-hidden />
                  )}
                  <span className="truncate">{label(r)}</span>
                </span>
                {r.hint && <span className="block truncate type-caption text-ink-tertiary">{r.hint}</span>}
              </td>
              <td className="px-4 py-2.5 text-end type-caption tabular sm:px-5 font-semibold text-ink">
                {showValues ? fmt(r.value) : null}
              </td>
            </tr>
          ))}
        </tbody>
        {rows.length > 1 && (
          <tfoot>
            <tr className="border-t border-line">
              <td className="px-4 py-2.5 type-caption sm:px-5 text-ink-tertiary">סך הכול</td>
              <td className="px-4 py-2.5 text-end type-caption tabular sm:px-5 font-bold text-ink">
                {showValues ? fmt(total) : null}
              </td>
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  )
}
