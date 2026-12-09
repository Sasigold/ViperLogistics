/**
 * הכפתור של עוזר ה-AI בסרגל העליון (מנהלי מערכת בלבד). נקודה עליו — יש
 * סיכום יומי שעוד לא נפתח: אדומה כשיש בו דבר דחוף. Ctrl/Cmd+J פותח וסוגר,
 * ו-`?assistant=open` (הקישור של התראת הסיכום, 0250) פותח.
 */
import { useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { ICON, STROKE, Sparkles } from '../../components/ui/icons'
import { IconButton, cx } from '../../components/ui'
import { useAssistantDigest } from './assistantQueries'
import { useAssistantPanel } from './assistantStore'

export function AssistantButton() {
  const open = useAssistantPanel((s) => s.open)
  const toggle = useAssistantPanel((s) => s.toggle)
  const setOpen = useAssistantPanel((s) => s.setOpen)
  const digest = useAssistantDigest(true)
  const location = useLocation()
  const navigate = useNavigate()

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'j') {
        e.preventDefault()
        toggle()
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [toggle])

  useEffect(() => {
    const params = new URLSearchParams(location.search)
    if (params.get('assistant') !== 'open') return
    setOpen(true)
    params.delete('assistant')
    const rest = params.toString()
    navigate({ pathname: location.pathname, search: rest ? `?${rest}` : '' }, { replace: true })
  }, [location.pathname, location.search, navigate, setOpen])

  const d = digest.data?.digest
  const unseen = !!d && !d.seen_at
  const label = unseen
    ? `עוזר AI — הסיכום של היום${d.danger ? `: ${d.danger} דחופים` : ''} (Ctrl J)`
    : 'עוזר AI (Ctrl J)'

  return (
    <span className="relative inline-flex">
      <IconButton
        label={label}
        size="sm"
        onClick={toggle}
        aria-pressed={open}
        className={cx(open && 'bg-primary-subtle text-primary-text hover:bg-primary-subtle')}
      >
        <Sparkles size={ICON.md} strokeWidth={STROKE} />
      </IconButton>
      {unseen && (
        <span
          aria-hidden
          className={cx(
            'pointer-events-none absolute top-1 end-1 size-2 rounded-full ring-2 ring-surface',
            d.danger ? 'bg-error' : d.warning ? 'bg-warning' : 'bg-primary',
          )}
        />
      )}
    </span>
  )
}
