/**
 * הכפתור של ראש הצוות: פותח את דף הביצוע של המשימה ב-ViperFlow (0243) —
 * התחלת המשימה, הערות, תמונות, חתימת הלקוח וסיום. במקום "החתמת לקוח"
 * באירועים שמגיעים מ-ViperFlow.
 *
 * עוגן ולא כפתור: הקישור נפתח בלשונית חדשה (בטלפון — בדפדפן), ואת הכתובת
 * הקליטה כבר בדקה (`https://…/share/field/<uuid>`, 0243 §3).
 */
import { ExternalLink, ICON, STROKE } from '../../components/ui/icons'
import { cx } from '../../components/ui'
import type { ViperflowTaskLink } from '../../types/domain'
import { TASK_LINK_LABELS, fieldStatusLabel } from './viperflowTaskLinkQueries'

export function ViperflowTaskLinkButton({
  link,
  size = 'sm',
  className,
}: {
  link: ViperflowTaskLink
  /** ‏`lg` — כפתור מלא ברוחב, למגירת המשמרת בטלפון */
  size?: 'sm' | 'lg'
  className?: string
}) {
  const status = fieldStatusLabel(link.field_status)
  return (
    <a
      href={link.url}
      target="_blank"
      rel="noopener noreferrer"
      /* אותן מחלקות של `Button` במצב primary — עוגן ולא כפתור, באותו מראה. */
      className={cx(
        'vl-btn relative inline-flex select-none items-center justify-center gap-1.5 rounded-md border type-button whitespace-nowrap',
        'border-transparent bg-primary text-on-primary shadow-xs transition-colors hover:bg-primary-hover active:scale-[.98]',
        'focus-visible:outline-none focus-visible:focus-ring',
        size === 'lg' ? 'min-h-11 w-full px-3' : 'h-8 px-2.5 text-[0.8125rem]',
        className,
      )}
    >
      <ExternalLink size={ICON.sm} strokeWidth={STROKE} />
      {TASK_LINK_LABELS[link.kind]}
      {status && <span className="opacity-80">· {status}</span>}
    </a>
  )
}
