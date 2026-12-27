import { useRef } from 'react'
import type { ReactNode } from 'react'
import { cx } from './primitives'

export interface TabItem<K extends string = string> {
  key: K
  label: ReactNode
  icon?: ReactNode
  /** count or status shown after the label */
  badge?: ReactNode
  disabled?: boolean
}

/**
 * Underlined tab strip with roving-focus keyboard navigation.
 * Panels stay with the caller — every screen already renders
 * `{tab === 'x' && <XTab />}`.
 */
export function Tabs<K extends string>({
  items,
  value,
  onChange,
  className,
  size = 'md',
  rail,
}: {
  items: readonly TabItem<K>[]
  value: K
  onChange: (key: K) => void
  className?: string
  size?: 'sm' | 'md'
  /** במסך רחב הלשוניות הן עמודה בצד — למסך שיש בו יותר לשוניות משורה */
  rail?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)

  const move = (dir: 1 | -1) => {
    const enabled = items.filter((i) => !i.disabled)
    const idx = enabled.findIndex((i) => i.key === value)
    const next = enabled[(idx + dir + enabled.length) % enabled.length]
    if (!next) return
    onChange(next.key)
    ref.current?.querySelector<HTMLElement>(`[data-tab="${next.key}"]`)?.focus()
  }

  return (
    <div
      ref={ref}
      role="tablist"
      /* below `sm` the strip scrolls sideways: seven tabs wrapping onto three
         rows costs more vertical space than the panel below them */
      className={cx('flex items-center gap-x-1 border-b border-line max-sm:scroll-row sm:flex-wrap', rail && 'lg:flex-col lg:flex-nowrap lg:items-stretch lg:gap-y-0.5 lg:border-b-0', className)}
      onKeyDown={(e) => {
        // in RTL the visual "next" tab is the one to the left
        if (e.key === 'ArrowLeft' || (rail && e.key === 'ArrowDown')) {
          e.preventDefault()
          move(1)
        } else if (e.key === 'ArrowRight' || (rail && e.key === 'ArrowUp')) {
          e.preventDefault()
          move(-1)
        }
      }}
    >
      {items.map((t) => {
        const active = t.key === value
        return (
          <button
            key={t.key}
            data-tab={t.key}
            role="tab"
            type="button"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            disabled={t.disabled}
            onClick={() => onChange(t.key)}
            className={cx(
              'relative -mb-px inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 type-button transition-colors duration-150',
              'focus-visible:outline-none focus-visible:bg-hover focus-visible:rounded-t-md',
              size === 'sm' ? 'px-3 py-1.5' : 'px-4 py-2.5',
              'disabled:pointer-events-none disabled:opacity-45',
              active
                ? 'border-primary text-primary-text'
                : 'border-transparent text-ink-secondary hover:border-line-strong hover:text-ink',
              rail && 'lg:mb-0 lg:gap-2.5 lg:rounded-md lg:border-b-0 lg:px-3',
              rail && (active ? 'lg:bg-selected' : 'lg:hover:bg-hover'),
            )}
          >
            {t.icon && <span className="shrink-0">{t.icon}</span>}
            {t.label}
            {t.badge != null && (
              <span
                className={cx(
                  'ms-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 type-caption font-bold tabular',
                  active ? 'bg-primary-subtle text-primary-text' : 'bg-inset text-ink-secondary',
                )}
              >
                {t.badge}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}

/**
 * Compact segmented control — for switching a view mode inside a toolbar
 * rather than switching whole pages.
 */
export function SegmentedControl<K extends string>({
  items,
  value,
  onChange,
  className,
  block,
}: {
  items: readonly { key: K; label: ReactNode; icon?: ReactNode }[]
  value: K
  onChange: (key: K) => void
  className?: string
  /** fill the container, splitting the width evenly between the segments */
  block?: boolean
}) {
  return (
    <div
      className={cx(
        'items-center gap-0.5 rounded-md bg-inset p-[3px]',
        block ? 'flex w-full' : 'inline-flex shrink-0',
        className,
      )}
      role="group"
    >
      {items.map((it) => {
        const active = it.key === value
        return (
          <button
            key={it.key}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(it.key)}
            className={cx(
              'inline-flex items-center justify-center gap-1.5 rounded-[7px] px-3 py-1.5 type-caption font-semibold transition-colors duration-150',
              'focus-visible:outline-none focus-visible:focus-ring',
              block && 'min-w-0 flex-1',
              active ? 'bg-surface text-ink shadow-xs dark:bg-raised' : 'text-ink-secondary hover:text-ink',
            )}
          >
            {it.icon}
            {it.label}
          </button>
        )
      })}
    </div>
  )
}
