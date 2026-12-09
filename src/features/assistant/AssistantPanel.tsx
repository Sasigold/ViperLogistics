/**
 * עוזר ה-AI — החלונית (0250, `docs/ASSISTANT.md`). נפתחת מכל עמוד, למנהלי
 * מערכת בלבד; בצד הסוף של המסך (שמאל ב-RTL), בטלפון על כל המסך, ובמסך רחב
 * כעמודה ליד התוכן.
 *
 * בלי הודעות: "מה חשוב היום" (מספרים מהמסד, בלי AI) והצעות לשאלה. לחיצה על
 * שורה שולחת את השאלה שלה. שינוי שהעוזר הכין מוצג ככרטיס, ורץ רק אחרי "אשר".
 */
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import {
  Check,
  Copy,
  ICON,
  MessageSquarePlus,
  RotateCcw,
  STROKE,
  SendHorizontal,
  Settings,
  Sparkles,
  Square,
  X,
} from '../../components/ui/icons'
import { Button, IconButton, Popover, Skeleton, Spinner, Switch, cx, useToast } from '../../components/ui'
import { errorMessage } from '../../lib/errors'
import { ROUTE_LABELS } from '../../app/nav'
import { useAuth } from '../../state/auth'
import type { AssistantBriefItem, AssistantPending } from '../../types/domain'
import {
  AREA_LABELS,
  SUGGESTIONS,
  TONE_DOT,
  expirePending,
  historyForServer,
  isDigestTime,
  linkLabel,
  parseAssistantText,
  plainText,
  supersedeOpen,
} from './assistant'
import type { ChatMessage, Inline, PendingState } from './assistant'
import {
  cancelPending,
  confirmPending,
  streamTurn,
  useAssistantBrief,
  useAssistantDigest,
  useMarkDigestSeen,
  useSaveDigestSettings,
} from './assistantQueries'
import { loadHistory, saveHistory, useAssistantPanel } from './assistantStore'

const newId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`)

const clock = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })
}

export function AssistantPanel() {
  const profileId = useAuth((s) => s.me?.profile.id)
  const open = useAssistantPanel((s) => s.open)
  if (!profileId) return null
  // מפתח לפי פרופיל: משתמש אחר באותה לשונית מתחיל שיחה משלו
  return <Panel key={profileId} profileId={profileId} open={open} />
}

function Panel({ profileId, open }: { profileId: string; open: boolean }) {
  const setOpen = useAssistantPanel((s) => s.setOpen)
  const location = useLocation()
  const qc = useQueryClient()
  const [messages, setMessages] = useState<ChatMessage[]>(() => loadHistory(profileId))
  const [busy, setBusy] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const abortRef = useRef<AbortController | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const panelRef = useRef<HTMLElement>(null)

  const brief = useAssistantBrief(open)
  const digest = useAssistantDigest(true)
  const markSeen = useMarkDigestSeen()

  useEffect(() => saveHistory(profileId, messages), [profileId, messages])

  // נפתחה: מתמקדים בשדה, והסיכום של היום נחשב "נקרא"
  const seenOnce = useRef(false)
  useEffect(() => {
    if (!open) return
    inputRef.current?.focus()
    setMessages((m) => expirePending(m, Date.now()))
    if (!seenOnce.current && digest.data?.digest && !digest.data.digest.seen_at) {
      seenOnce.current = true
      markSeen.mutate()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, digest.data?.digest?.seen_at])

  // הודעה חדשה או צעד חדש — גוללים לסוף
  const last = messages[messages.length - 1]
  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }, [messages.length, last?.text, last?.steps?.length, last?.pendingState])

  const update = useCallback((id: string, fn: (m: ChatMessage) => ChatMessage) => {
    setMessages((list) => list.map((m) => (m.id === id ? fn(m) : m)))
  }, [])

  const send = async (raw: string) => {
    const text = raw.trim()
    if (!text || busy) return
    const now = new Date().toISOString()
    const history = historyForServer(messages)
    const aId = newId()
    setMessages((m) => [...m, { id: newId(), role: 'user', text, at: now }, { id: aId, role: 'assistant', text: '', at: now, steps: [] }])
    setDraft('')
    setBusy(aId)
    const ac = new AbortController()
    abortRef.current = ac
    let finished = false
    try {
      await streamTurn({
        text,
        history,
        page: `${location.pathname}${location.search}`,
        signal: ac.signal,
        onEvent: (e) => {
          if (e.type === 'tool') {
            update(aId, (m) => ({ ...m, steps: m.steps?.includes(e.label) ? m.steps : [...(m.steps ?? []), e.label] }))
          } else if (e.type === 'done') {
            finished = true
            setMessages((list) =>
              (e.pending ? supersedeOpen(list) : list).map((m) =>
                m.id === aId
                  ? { ...m, text: e.text, at: new Date().toISOString(), pending: e.pending, pendingState: e.pending ? 'open' : undefined }
                  : m,
              ),
            )
          } else if (e.type === 'error') {
            finished = true
            update(aId, (m) => ({ ...m, text: e.message, error: true }))
          }
        },
      })
      if (!finished) update(aId, (m) => ({ ...m, text: 'החיבור נקטע לפני שהתשובה הגיעה. נסו שוב.', error: true }))
    } catch (err) {
      update(aId, (m) => ({ ...m, text: ac.signal.aborted ? 'נעצר.' : errorMessage(err), error: true }))
    } finally {
      abortRef.current = null
      setBusy(null)
      // שינוי שהוכן מופיע גם בכרטיס בפתיחה הבאה
      void qc.invalidateQueries({ queryKey: ['assistant', 'brief'] })
    }
  }

  const stop = () => abortRef.current?.abort()

  const newChat = () => {
    if (busy) stop()
    setMessages([])
    setDraft('')
    inputRef.current?.focus()
  }

  const retry = (assistantId: string) => {
    const i = messages.findIndex((m) => m.id === assistantId)
    const q = i > 0 ? messages[i - 1] : null
    if (!q || q.role !== 'user' || busy) return
    setMessages((list) => list.filter((m) => m.id !== assistantId && m.id !== q.id))
    void send(q.text)
  }

  // Escape סוגר כשהפוקוס בתוך החלונית
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && !e.defaultPrevented) {
      e.stopPropagation()
      setOpen(false)
    }
  }

  const configured = brief.data?.configured !== false
  const orphan =
    brief.data?.pending && !messages.some((m) => m.pending?.id === brief.data!.pending!.id) ? brief.data.pending : null

  return (
    <aside
      ref={panelRef}
      aria-label="עוזר AI"
      onKeyDown={onKeyDown}
      className={cx(
        'z-50 flex-col bg-surface',
        'fixed inset-0 sm:inset-y-0 sm:start-auto sm:end-0 sm:w-[26rem] sm:border-s sm:border-line sm:shadow-overlay',
        'xl:static xl:z-auto xl:h-full xl:shrink-0 xl:shadow-none',
        open ? 'flex' : 'hidden',
      )}
    >
      {/* ── header ── */}
      <div className="flex h-14 shrink-0 items-center gap-2.5 border-b border-line-subtle ps-4 pe-2 pt-[env(safe-area-inset-top,0px)] sm:pt-0">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-subtle text-primary-text">
          <Sparkles size={ICON.md} strokeWidth={STROKE} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate type-subtitle">העוזר</h2>
          <p className="truncate type-caption text-ink-tertiary">שאלו כל דבר על המערכת</p>
        </div>
        {messages.length > 0 && (
          <IconButton label="שיחה חדשה" size="sm" onClick={newChat}>
            <MessageSquarePlus size={ICON.md} strokeWidth={STROKE} />
          </IconButton>
        )}
        <DigestSettings />
        <IconButton label="סגירה (Esc)" size="sm" onClick={() => setOpen(false)}>
          <X size={ICON.md} strokeWidth={STROKE} />
        </IconButton>
      </div>

      {/* ── body ── */}
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4" aria-live="polite">
        {!configured && (
          <p className="mb-4 rounded-lg border border-warning-border bg-warning-subtle px-3 py-2 type-caption text-warning-text">
            השיחה עוד לא הוגדרה בשרת (חסר מפתח ה-API). הכרטיס של היום עובד גם בלעדיה.
          </p>
        )}
        {orphan && (
          <div className="mb-4">
            <OrphanPending pending={orphan} />
          </div>
        )}
        {messages.length === 0 ? (
          <Welcome
            items={brief.data?.items}
            loading={brief.isLoading}
            error={brief.error}
            onRetry={() => void brief.refetch()}
            onAsk={(q) => void send(q)}
            disabled={!configured || !!busy}
            digestAt={digest.data?.settings.enabled ? digest.data.settings.time : null}
          />
        ) : (
          <div className="flex flex-col gap-4">
            {messages.map((m) =>
              m.role === 'user' ? (
                <UserBubble key={m.id} text={m.text} />
              ) : (
                <AssistantMessage
                  key={m.id}
                  m={m}
                  running={busy === m.id}
                  onRetry={() => retry(m.id)}
                  onPending={(state, outcome) => update(m.id, (x) => ({ ...x, pendingState: state, outcome }))}
                />
              ),
            )}
          </div>
        )}
      </div>

      {/* ── composer ── */}
      <div className="shrink-0 border-t border-line-subtle px-3 pt-3 pb-[calc(0.75rem+var(--vl-safe-bottom))]">
        <Composer
          inputRef={inputRef}
          value={draft}
          onChange={setDraft}
          onSend={() => void send(draft)}
          onStop={stop}
          busy={!!busy}
          disabled={!configured}
        />
        <p className="mt-2 px-1 type-caption text-ink-tertiary">
          העוזר רואה רק מה שמותר לך, ושינוי רץ רק אחרי שתאשרו. כדאי לבדוק מספרים חשובים.
        </p>
      </div>
    </aside>
  )
}

/* ===== בלי הודעות: היום + הצעות ============================================ */

function Welcome({
  items,
  loading,
  error,
  onRetry,
  onAsk,
  disabled,
  digestAt,
}: {
  items: AssistantBriefItem[] | undefined
  loading: boolean
  error: unknown
  onRetry: () => void
  onAsk: (q: string) => void
  disabled: boolean
  digestAt: string | null
}) {
  return (
    <div className="flex flex-col gap-5">
      <section aria-labelledby="assistant-today">
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <h3 id="assistant-today" className="type-overline text-ink-tertiary">
            מה חשוב היום
          </h3>
          {digestAt && <span className="type-caption text-ink-tertiary">סיכום בהתראה כל יום ב-{digestAt}</span>}
        </div>
        {loading ? (
          <div className="flex flex-col gap-2">
            <Skeleton className="h-14 w-full rounded-lg" />
            <Skeleton className="h-14 w-full rounded-lg" />
            <Skeleton className="h-14 w-full rounded-lg" />
          </div>
        ) : error ? (
          <div className="rounded-lg border border-line px-3 py-3 type-caption text-ink-secondary">
            {errorMessage(error)}{' '}
            <button type="button" className="font-semibold text-primary-text hover:underline" onClick={onRetry}>
              לנסות שוב
            </button>
          </div>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {(items ?? []).map((it) => (
              <li key={it.id}>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onAsk(it.prompt)}
                  className={cx(
                    'group flex w-full items-start gap-2.5 rounded-lg border border-line-subtle bg-surface px-3 py-2.5 text-start',
                    'transition-colors hover:border-line hover:bg-subtle focus-visible:outline-none focus-visible:focus-ring',
                    'disabled:cursor-default disabled:hover:bg-surface',
                  )}
                >
                  <span aria-hidden className={cx('mt-1.5 size-2 shrink-0 rounded-full', TONE_DOT[it.tone])} />
                  <span className="min-w-0 flex-1">
                    <span className="block type-body font-medium text-ink">{it.title}</span>
                    {it.detail && <span className="mt-0.5 block type-caption text-ink-secondary">{it.detail}</span>}
                  </span>
                  <span className="mt-0.5 shrink-0 type-caption text-ink-tertiary">{AREA_LABELS[it.area]}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="assistant-ask">
        <h3 id="assistant-ask" className="mb-2 type-overline text-ink-tertiary">
          אפשר לשאול למשל
        </h3>
        <div className="flex flex-wrap gap-1.5">
          {SUGGESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              disabled={disabled}
              onClick={() => onAsk(q)}
              className={cx(
                'rounded-full border border-line bg-surface px-3 py-1.5 type-caption text-ink-secondary',
                'transition-colors hover:border-line-strong hover:text-ink focus-visible:outline-none focus-visible:focus-ring',
                'disabled:opacity-55',
              )}
            >
              {q}
            </button>
          ))}
        </div>
      </section>
    </div>
  )
}

/* ===== ההודעות ============================================================= */

function UserBubble({ text }: { text: string }) {
  return (
    <div className="flex justify-end">
      <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-ee-md bg-primary-subtle px-3.5 py-2 type-body text-ink">
        {text}
      </p>
    </div>
  )
}

function AssistantMessage({
  m,
  running,
  onRetry,
  onPending,
}: {
  m: ChatMessage
  running: boolean
  onRetry: () => void
  onPending: (state: PendingState, outcome?: string[]) => void
}) {
  const [copied, setCopied] = useState(false)
  const steps = m.steps ?? []

  if (running && !m.text) {
    return (
      <div className="flex items-center gap-2 type-caption text-ink-secondary" role="status">
        <Spinner size={14} />
        <span>{steps.length ? `${steps[steps.length - 1]}…` : 'חושב…'}</span>
      </div>
    )
  }

  if (m.error) {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-error-border bg-error-subtle px-3 py-2 type-caption text-error-text">
        <span className="min-w-0 flex-1">{m.text}</span>
        <button type="button" onClick={onRetry} className="inline-flex items-center gap-1 font-semibold hover:underline">
          <RotateCcw size={ICON.xs} strokeWidth={STROKE} />
          לנסות שוב
        </button>
      </div>
    )
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(plainText(m.text))
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // אין הרשאה ללוח — לא קריטי
    }
  }

  return (
    <div className="group/msg flex flex-col gap-2">
      <RichText text={m.text} />
      {m.pending && (
        <PendingCard pending={m.pending} state={m.pendingState ?? 'open'} outcome={m.outcome} onChange={onPending} />
      )}
      <div className="flex items-center gap-2 type-caption text-ink-tertiary">
        {steps.length > 0 && <span className="min-w-0 truncate">בדק: {steps.join(' · ')}</span>}
        <button
          type="button"
          onClick={() => void copy()}
          className="ms-auto inline-flex items-center gap-1 rounded px-1 opacity-0 transition-opacity hover:text-ink-secondary focus-visible:opacity-100 group-hover/msg:opacity-100 max-sm:opacity-100"
          aria-label="העתקת התשובה"
        >
          {copied ? <Check size={ICON.xs} strokeWidth={STROKE} /> : <Copy size={ICON.xs} strokeWidth={STROKE} />}
          {copied ? 'הועתק' : 'העתקה'}
        </button>
      </div>
    </div>
  )
}

function InlineParts({ parts }: { parts: Inline[] }) {
  const close = useAssistantPanel((s) => s.setOpen)
  // בטלפון החלונית מכסה את המסך: קישור סוגר אותה כדי שהעמוד ייראה
  const onLink = () => {
    if (window.matchMedia('(max-width: 639px)').matches) close(false)
  }
  return (
    <>
      {parts.map((p, i) =>
        p.t === 'bold' ? (
          <strong key={i} className="font-semibold text-ink">
            {p.v}
          </strong>
        ) : p.t === 'link' ? (
          <Link key={i} to={p.href} onClick={onLink} className="font-medium text-primary-text underline-offset-2 hover:underline">
            {p.v}
          </Link>
        ) : (
          <Fragment key={i}>{p.v}</Fragment>
        ),
      )}
    </>
  )
}

function RichText({ text }: { text: string }) {
  const blocks = useMemo(() => parseAssistantText(text), [text])
  return (
    <div className="flex flex-col gap-2.5 type-body leading-relaxed text-ink-secondary break-words">
      {blocks.map((b, i) =>
        b.type === 'p' ? (
          <p key={i}>
            {b.lines.map((l, j) => (
              <Fragment key={j}>
                {j > 0 && <br />}
                <InlineParts parts={l} />
              </Fragment>
            ))}
          </p>
        ) : (
          <ListBlock key={i} ordered={b.type === 'ol'}>
            {b.items.map((it, j) => (
              <li key={j} className="ps-1">
                <InlineParts parts={it} />
              </li>
            ))}
          </ListBlock>
        ),
      )}
    </div>
  )
}

function ListBlock({ ordered, children }: { ordered: boolean; children: ReactNode }) {
  return ordered ? (
    <ol className="flex list-decimal flex-col gap-1 ps-5 marker:text-ink-tertiary">{children}</ol>
  ) : (
    <ul className="flex list-disc flex-col gap-1 ps-5 marker:text-ink-tertiary">{children}</ul>
  )
}

/* ===== שינוי שממתין לאישור ================================================= */

const STATE_TEXT: Partial<Record<PendingState, string>> = {
  cancelled: 'בוטל — לא שונה דבר.',
  superseded: 'הוחלף בשינוי חדש יותר.',
  expired: 'פג הזמן לאישור (15 דקות). בקשו שוב אם עדיין צריך.',
}

function PendingCard({
  pending,
  state,
  outcome,
  onChange,
}: {
  pending: AssistantPending
  state: PendingState
  outcome?: string[]
  onChange: (state: PendingState, outcome?: string[]) => void
}) {
  const qc = useQueryClient()
  const toast = useToast()
  const [cancelling, setCancelling] = useState(false)

  const approve = async () => {
    if (Date.parse(pending.expires_at) <= Date.now()) {
      onChange('expired')
      return
    }
    onChange('running')
    try {
      const r = await confirmPending(pending.id)
      if (r.ok) {
        // הכרטיס עצמו אומר "בוצע" ומה בוצע — בלי טוסט שמכסה את השדה בטלפון
        onChange('done', r.done ?? [])
        // מה שהשתנה (שיבוץ, נוכחות, אירועים) — כל מסך פתוח נטען מחדש
        void qc.invalidateQueries()
      } else {
        onChange('failed', [r.error ?? 'השינוי לא בוצע'])
      }
    } catch (e) {
      onChange('failed', [errorMessage(e)])
    }
  }

  const cancel = async () => {
    setCancelling(true)
    try {
      await cancelPending(pending.id)
      onChange('cancelled')
      void qc.invalidateQueries({ queryKey: ['assistant', 'brief'] })
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setCancelling(false)
    }
  }

  const live = state === 'open' || state === 'running'
  return (
    <div
      className={cx(
        'rounded-xl border px-3.5 py-3',
        live ? 'border-primary-border bg-primary-subtle/50' : 'border-line-subtle bg-subtle/60',
      )}
    >
      <div className="mb-1.5 flex items-center gap-2">
        <span className="type-overline text-ink-tertiary">
          {state === 'done' ? 'בוצע' : state === 'failed' ? 'לא בוצע' : 'שינוי שממתין לאישור'}
        </span>
        {live && <span className="ms-auto type-caption text-ink-tertiary">עד {clock(pending.expires_at)}</span>}
      </div>
      <ul className={cx('flex flex-col gap-0.5 type-body', live ? 'text-ink' : 'text-ink-secondary')}>
        {pending.preview.map((line, i) => (
          <li key={i} className="whitespace-pre-wrap break-words">
            {line}
          </li>
        ))}
      </ul>
      {pending.links.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
          {pending.links.map((href) =>
            href.startsWith('/') && !href.startsWith('//') ? (
              <Link key={href} to={href} className="type-caption font-medium text-primary-text hover:underline">
                פתיחה: {linkLabel(href, ROUTE_LABELS)}
              </Link>
            ) : null,
          )}
        </div>
      )}
      {live ? (
        <div className="mt-3 flex items-center gap-2">
          <Button variant="primary" size="sm" loading={state === 'running'} onClick={() => void approve()}>
            אשר ובצע
          </Button>
          <Button variant="ghost" size="sm" loading={cancelling} disabled={state === 'running'} onClick={() => void cancel()}>
            ביטול
          </Button>
        </div>
      ) : state === 'done' || state === 'failed' ? (
        <ul
          className={cx(
            'mt-2 flex flex-col gap-0.5 border-t border-line-subtle pt-2 type-caption',
            state === 'done' ? 'text-success-text' : 'text-error-text',
          )}
        >
          {(outcome?.length ? outcome : [state === 'done' ? 'בוצע' : 'לא בוצע']).map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 type-caption text-ink-tertiary">{STATE_TEXT[state]}</p>
      )}
    </div>
  )
}

/** שינוי שממתין בשרת אבל לא בשיחה שבדפדפן (שיחה שנמחקה, מכשיר אחר) */
function OrphanPending({ pending }: { pending: AssistantPending }) {
  const [state, setState] = useState<PendingState>(() => (Date.parse(pending.expires_at) > Date.now() ? 'open' : 'expired'))
  const [outcome, setOutcome] = useState<string[] | undefined>()
  return (
    <PendingCard
      pending={pending}
      state={state}
      outcome={outcome}
      onChange={(s, o) => {
        setState(s)
        setOutcome(o)
      }}
    />
  )
}

/* ===== שדה ההודעה ========================================================== */

function Composer({
  inputRef,
  value,
  onChange,
  onSend,
  onStop,
  busy,
  disabled,
}: {
  inputRef: React.RefObject<HTMLTextAreaElement | null>
  value: string
  onChange: (v: string) => void
  onSend: () => void
  onStop: () => void
  busy: boolean
  disabled: boolean
}) {
  // גדל עם הטקסט עד שש שורות בערך, ואז גולל
  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`
  }, [value, inputRef])

  return (
    <div
      className={cx(
        'flex items-end gap-2 rounded-xl border border-line bg-canvas px-2 py-1.5',
        'focus-within:border-primary-border focus-within:ring-2 focus-within:ring-primary/15',
      )}
    >
      <textarea
        ref={inputRef}
        rows={1}
        value={value}
        disabled={disabled}
        maxLength={2000}
        placeholder={disabled ? 'השיחה לא זמינה' : 'מה תרצו לדעת או לעשות?'}
        aria-label="הודעה לעוזר"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            if (!busy) onSend()
          }
        }}
        className="max-h-40 min-h-9 flex-1 resize-none bg-transparent px-1.5 py-2 type-body text-ink placeholder:text-ink-tertiary focus:outline-none disabled:opacity-60"
      />
      {busy ? (
        <IconButton label="עצירה" size="sm" variant="secondary" onClick={onStop}>
          <Square size={ICON.sm} strokeWidth={STROKE} className="fill-current" />
        </IconButton>
      ) : (
        <IconButton label="שליחה (Enter)" size="sm" variant="primary" disabled={disabled || !value.trim()} onClick={onSend}>
          <SendHorizontal size={ICON.sm} strokeWidth={STROKE} className="rtl:-scale-x-100" />
        </IconButton>
      )}
    </div>
  )
}

/* ===== הגדרות הסיכום היומי ================================================= */

function DigestSettings() {
  const digest = useAssistantDigest(true)
  const save = useSaveDigestSettings()
  const toast = useToast()
  const [enabled, setEnabled] = useState(true)
  const [time, setTime] = useState('07:30')

  const reset = () => {
    if (!digest.data) return
    setEnabled(digest.data.settings.enabled)
    setTime(digest.data.settings.time)
  }

  return (
    <Popover
      panelClassName="w-[min(20rem,calc(100vw-2rem))] p-4"
      trigger={({ toggle, ...aria }) => (
        <IconButton
          label="הסיכום היומי"
          size="sm"
          onClick={() => {
            reset()
            toggle()
          }}
          {...aria}
        >
          <Settings size={ICON.md} strokeWidth={STROKE} />
        </IconButton>
      )}
    >
      {(close) => (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (!isDigestTime(time)) return
            save.mutate(
              { enabled, time },
              {
                onSuccess: () => {
                  toast.success('נשמר')
                  close()
                },
                onError: (err) => toast.error(errorMessage(err)),
              },
            )
          }}
        >
          <div>
            <h3 className="type-subtitle">הסיכום היומי</h3>
            <p className="mt-0.5 type-caption text-ink-tertiary">
              פעם ביום תגיע התראה עם מה שדחוף ומה שדורש טיפול: צוות ושיבוץ, נוכחות, כסף, רכבים ואינטגרציות. ההגדרה
              משותפת לכל מנהלי המערכת.
            </p>
          </div>
          <Switch checked={enabled} onChange={setEnabled} label="לשלוח סיכום יומי" />
          <label className="flex items-center justify-between gap-3 type-body">
            <span className={cx(!enabled && 'text-ink-tertiary')}>בשעה (שעון ישראל)</span>
            <input
              type="time"
              value={time}
              disabled={!enabled}
              onChange={(e) => setTime(e.target.value.slice(0, 5))}
              className="h-9 rounded-md border border-line bg-surface px-2 type-body tabular focus-visible:outline-none focus-visible:focus-ring disabled:opacity-55"
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={close}>
              ביטול
            </Button>
            <Button type="submit" variant="primary" size="sm" loading={save.isPending} disabled={!isDigestTime(time)}>
              שמירה
            </Button>
          </div>
        </form>
      )}
    </Popover>
  )
}
