import { useState } from 'react'
import type { ReactNode } from 'react'
import { ChevronDown, TrendingDown, TrendingUp } from 'lucide-react'
import { Button, cx } from './primitives'
import { ShellTitle } from '../../app/breadcrumbs'


/* ===== Card ===============================================================
   One container for every panel in the product: same radius, same border,
   same header rhythm, same optional hover lift.                           */

export function Card({
  children,
  className,
  padded,
  interactive,
  as: As = 'div',
  ...rest
}: {
  children: ReactNode
  className?: string
  /** apply the standard 16px inner padding directly on the card */
  padded?: boolean
  /** hover elevation — for cards that are links or buttons */
  interactive?: boolean
  as?: 'div' | 'section' | 'article'
} & React.HTMLAttributes<HTMLElement>) {
  return (
    <As
      className={cx(
        'surface overflow-hidden',
        padded && 'p-4',
        interactive &&
          'transition-[box-shadow,border-color,transform] duration-200 ease-[cubic-bezier(.4,0,.2,1)] hover:-translate-y-px hover:border-line-strong hover:shadow-md',
        className,
      )}
      {...rest}
    >
      {children}
    </As>
  )
}

export function CardHeader({
  title,
  subtitle,
  actions,
  icon,
  className,
  compact,
}: {
  title: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  icon?: ReactNode
  className?: string
  compact?: boolean
}) {
  return (
    <div
      className={cx(
        'flex gap-y-2.5 max-sm:flex-wrap items-start gap-3 border-b border-line-subtle',
        compact ? 'px-3.5 py-3' : 'px-4 py-3.5 sm:px-5',
        className,
      )}
    >
      {icon && (
        <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center text-ink-tertiary">{icon}</span>
      )}
      <div className="min-w-0 flex-1 max-sm:basis-44">
        <h2 className="truncate type-title">{title}</h2>
        {/* בטלפון המשפט יורד שורה במקום להיחתך: אין שם ריחוף שיראה את סופו */}
        {subtitle && <p className="mt-0.5 type-caption text-ink-tertiary sm:truncate">{subtitle}</p>}
      </div>
      {/* `data-card-actions` for the same reason `data-card-body` exists: a
          container outside the card — the dashboard's widget frame, which puts
          its own control in that corner — has to be able to reserve room here
          without the card knowing who is asking. */}
      {actions && <div data-card-actions className="flex shrink-0 flex-wrap items-center gap-1.5">{actions}</div>}
    </div>
  )
}

export function CardBody({ children, className, padded = true }: { children: ReactNode; className?: string; padded?: boolean }) {
  /* `data-card-body` is how a container outside the card finds the block that
     should absorb leftover height — the dashboard's `widget-fill` uses it to
     make every card in a grid row the same height. An attribute rather than a
     `:last-child` rule, because a card with a footer has its body second. */
  return (
    <div data-card-body className={cx(padded && 'p-4 sm:px-5', className)}>
      {children}
    </div>
  )
}

export function CardFooter({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cx('flex flex-wrap items-center gap-2 border-t border-line-subtle bg-subtle/50 px-4 py-3', className)}>
      {children}
    </div>
  )
}

/* ===== CollapsibleCard ====================================================
   Used to group long forms into sections that can be folded away.         */

export function CollapsibleCard({
  title,
  subtitle,
  icon,
  actions,
  defaultOpen = true,
  children,
  className,
}: {
  title: ReactNode
  subtitle?: ReactNode
  icon?: ReactNode
  actions?: ReactNode
  defaultOpen?: boolean
  children: ReactNode
  className?: string
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <Card className={className}>
      <div className="flex items-center gap-3 px-4 py-3">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-3 text-start"
        >
          <ChevronDown
            size={16}
            aria-hidden
            className={cx('shrink-0 text-ink-tertiary transition-transform duration-200', !open && '-rotate-90 rtl:rotate-90')}
          />
          {icon && <span className="shrink-0 text-ink-secondary">{icon}</span>}
          <span className="min-w-0">
            <span className="block truncate type-title">{title}</span>
            {subtitle && <span className="block truncate type-caption text-ink-tertiary">{subtitle}</span>}
          </span>
        </button>
        {actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}
      </div>
      {open && <div className="border-t border-line-subtle p-4">{children}</div>}
    </Card>
  )
}

/* ===== StatCard ===========================================================
   A figure: label, value, and an optional delta against the previous period.
   Colour here means one thing — "this one needs you" (`alert`) — so an ordinary
   figure stays quiet and the exception is the only thing that stands out.

   On its own it is a tile; inside a `StatStrip` it is a cell of one surface.  */

export function StatCard({
  icon,
  label,
  value,
  alert,
  hint,
  delta,
  /** true when a rising number is bad (e.g. overdue tasks) */
  invertDelta,
  onClick,
  className,
}: {
  icon?: ReactNode
  label: ReactNode
  value: ReactNode
  /** paint the whole figure: `error` = overdue / owed, `warning` = missing */
  alert?: 'error' | 'warning' | false | null
  hint?: ReactNode
  delta?: number | null
  invertDelta?: boolean
  onClick?: () => void
  className?: string
}) {
  const showDelta = delta != null && Number.isFinite(delta) && delta !== 0
  const up = (delta ?? 0) > 0
  const good = invertDelta ? !up : up

  const inner = (
    <>
      <span className="flex items-start gap-1.5 type-caption font-medium">
        {icon && (
          <span className="flex h-[1.125rem] shrink-0 items-center opacity-80 [&>svg]:size-[0.9375rem]" aria-hidden>
            {icon}
          </span>
        )}
        <span className="min-w-0 break-words">{label}</span>
      </span>
      <span
        className="vl-stat-value mt-1 block tabular break-words font-semibold"
        title={typeof value === 'string' || typeof value === 'number' ? String(value) : undefined}
      >
        {value}
      </span>
      {(showDelta || hint) && (
        <span className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 type-caption">
          {showDelta && (
            <span
              className={cx(
                'inline-flex shrink-0 items-center gap-0.5 font-semibold tabular',
                good ? 'text-success-text' : 'text-error-text',
              )}
            >
              {up ? <TrendingUp size={13} aria-hidden /> : <TrendingDown size={13} aria-hidden />}
              <span dir="ltr">
                {up ? '+' : ''}
                {delta.toLocaleString('he-IL', { maximumFractionDigits: 2 })}
              </span>
            </span>
          )}
          {hint && <span className="min-w-0 break-words">{hint}</span>}
        </span>
      )}
    </>
  )

  const cls = cx(
    'vl-stat surface min-w-0 px-4 py-3.5 text-start',
    alert === 'error' && 'vl-stat-error',
    alert === 'warning' && 'vl-stat-warning',
    className,
  )

  if (onClick)
    return (
      <button
        type="button"
        onClick={onClick}
        /* `block w-full`: a <button> is inline-block, so a clickable tile would
           shrink to fit its text while the plain tile below fills its cell. */
        className={cx(cls, 'vl-stat-link block w-full transition-colors duration-150 focus-visible:outline-none focus-visible:focus-ring')}
      >
        {inner}
      </button>
    )

  return <div className={cls}>{inner}</div>
}

/** מספרי המסך על משטח אחד, במקום שורת כרטיסים שווים. הרשת היא של הקורא. */
export function StatStrip({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('vl-strip surface grid gap-1 p-1.5', className)}>{children}</div>
}

/* ===== PageHeader =========================================================
   Consistent title block for every screen. The title itself is drawn in the
   frame's top bar (`ShellTitle`); what stays here is its context line, the
   actions, and whatever filters come under them.                          */

export function PageHeader({
  title,
  subtitle,
  actions,
  children,
  className,
  titleClassName,
  inline,
  leading,
  meta,
}: {
  title: ReactNode
  /** סמל או תמונה לפני השם, ותגיות אחריו. בטלפון הסרגל צר: הסמל נעלם
      והתגיות יורדות לשורה שמתחת לכותרת */
  leading?: ReactNode
  meta?: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  /** הכותרת נשארת בגוף הדף ולא עולה למסגרת — למסך שיש לו ראש משלו */
  inline?: boolean
  /** על גוש הכותרת — למשל רוחב מינימלי, שמוריד שורת כפתורים ארוכה מתחתיו */
  titleClassName?: string
  /** filter bar or tabs rendered under the title */
  children?: ReactNode
  className?: string
}) {
  return (
    <div className={cx('space-y-3', className)}>
      {!inline && (
        <ShellTitle>
          {leading && <span className="shrink-0 max-sm:hidden">{leading}</span>}
          {leading || meta ? <span className="min-w-0">{title}</span> : title}
          {meta && <span className="flex shrink-0 items-center gap-1.5 max-sm:hidden">{meta}</span>}
        </ShellTitle>
      )}
      {(inline || subtitle || actions || meta) && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
          {inline ? (
            <div className={cx('min-w-0 flex-1', titleClassName)}>
              <h1 className="type-heading">{title}</h1>
              {subtitle && <div className="mt-0.5 type-body text-ink-secondary">{subtitle}</div>}
            </div>
          ) : (
            <div className={cx('min-w-0 flex-1 type-body text-ink-secondary', titleClassName)}>
              {subtitle}
              {meta && <div className="mt-1.5 flex flex-wrap gap-1.5 sm:hidden">{meta}</div>}
            </div>
          )}
          {/* below `sm` the actions take their own full-width row rather than
              being squeezed next to a wrapping title */}
          {actions && <div className="flex w-full max-w-full shrink-0 flex-wrap items-center gap-2 sm:w-auto">{actions}</div>}
        </div>
      )}
      {children}
    </div>
  )
}

/* ===== Hero ===============================================================
   ראש של מסך שממשיך את המסגרת הכהה פנימה. ‏`data-theme` יושב עליו בלבד, ולכן
   כל מה שבתוכו נצבע בטוקנים של הכהה; תפריטים וחלונות נפתחים ב-portal ונשארים
   בערכת הדף. חייב להיות הילד הראשון של המסך — הוא נצמד לסרגל העליון.       */

export function Hero({ children, className, bodyClassName }: { children: ReactNode; className?: string; bodyClassName?: string }) {
  return (
    <div data-theme="dark" className={cx('vl-hero', className)}>
      <div className={bodyClassName}>{children}</div>
    </div>
  )
}

/* ===== FilterBar ==========================================================
   The recurring "row of filters over a table" pattern.                    */

export function FilterBar({
  children,
  onReset,
  className,
}: {
  children: ReactNode
  onReset?: () => void
  className?: string
}) {
  return (
    <div className={cx('surface flex flex-wrap items-center gap-2 p-2.5', className)}>
      {children}
      {onReset && (
        <button
          type="button"
          onClick={onReset}
          className="ms-auto rounded-md px-2.5 py-1.5 type-button text-ink-tertiary transition-colors hover:bg-hover hover:text-ink"
        >
          ניקוי סינון
        </button>
      )}
    </div>
  )
}

/* ===== StickySaveBar ======================================================
   Footer for an edit surface: quiet until something actually changed. Lived
   inside the contractor detail screen and was imported out of it by the
   customer screens, which made Customers depend on Contractors for a
   primitive that belongs to neither.                                      */

export function StickySaveBar({
  dirty,
  saving,
  onSave,
  onReset,
}: {
  dirty: boolean
  saving?: boolean
  onSave: () => void
  onReset?: () => void
}) {
  return (
    <div
      className={cx(
        'sticky bottom-0 flex items-center gap-2 border-t border-line-subtle px-4 py-3 transition-colors',
        dirty ? 'bg-warning-subtle' : 'bg-subtle/50',
      )}
    >
      <span className="type-caption text-ink-tertiary">{dirty ? 'יש שינויים שלא נשמרו' : 'הכול שמור'}</span>
      <div className="ms-auto flex gap-2">
        {dirty && onReset && (
          <Button size="sm" variant="ghost" onClick={onReset}>
            ביטול שינויים
          </Button>
        )}
        <Button size="sm" variant="primary" loading={saving} disabled={!dirty} onClick={onSave}>
          שמירה
        </Button>
      </div>
    </div>
  )
}
