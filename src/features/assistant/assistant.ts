/**
 * עוזר ה-AI באפליקציה (0250) — החלק הטהור של החלונית: קריאת הזרם מהשרת,
 * עיצוב התשובות, והשיחה ששמורה בדפדפן.
 *
 * השיחה נשמרת בדפדפן בלבד (בחירת הבעלים: אין היסטוריה בשרת), לפי פרופיל,
 * ונמחקת כשהמשתמש יוצא או מתחלף (`main.tsx`).
 */
import type { AssistantArea, AssistantPending, AssistantStreamEvent, AssistantTone } from '../../types/domain'

/* ===== הזרם: JSON בכל שורה ================================================ */

/**
 * חלקי טקסט מהרשת → אירועים שלמים. שורה נחתכת באמצע בין שני חלקים, ולכן
 * שומרים את הזנב עד שהשורה נסגרת; שורה שאינה JSON תקין מדולגת.
 */
export function createNdjsonReader(onEvent: (e: AssistantStreamEvent) => void) {
  let buf = ''
  const line = (raw: string) => {
    const s = raw.trim()
    if (!s) return
    try {
      const o = JSON.parse(s) as AssistantStreamEvent
      if (o && typeof o === 'object' && typeof o.type === 'string') onEvent(o)
    } catch {
      // שורה פגומה — לא מפילים את כל התשובה בגללה
    }
  }
  return {
    push(chunk: string) {
      buf += chunk
      let i = buf.indexOf('\n')
      while (i >= 0) {
        line(buf.slice(0, i))
        buf = buf.slice(i + 1)
        i = buf.indexOf('\n')
      }
    },
    end() {
      line(buf)
      buf = ''
    },
  }
}

/* ===== התשובה: Markdown מצומצם =============================================
   ההנחיה למודל (`assistantWeb.ts`): **מודגש**, רשימות "- ", שורה ריקה בין
   קטעים, וקישורים [טקסט](/נתיב) רק לנתיבים של האפליקציה. כל השאר טקסט. אין
   כאן HTML: הכול נבנה כאלמנטים של React.                                   */

export type Inline = { t: 'text'; v: string } | { t: 'bold'; v: string } | { t: 'link'; v: string; href: string }

export type Block =
  | { type: 'p'; lines: Inline[][] }
  | { type: 'ul'; items: Inline[][] }
  | { type: 'ol'; items: Inline[][] }

/** רק נתיב פנימי: מתחיל ב-/ אחד, בלי סכמה ובלי רווחים */
export function safeHref(href: string): string | null {
  const s = href.trim()
  if (!s.startsWith('/') || s.startsWith('//') || s.startsWith('/\\')) return null
  if (/\s/.test(s) || s.length > 300) return null
  return s
}

const INLINE_RE = /\*\*([^*]+)\*\*|\[([^\]\n]+)\]\(([^)\s]+)\)/g

export function parseInline(text: string): Inline[] {
  const out: Inline[] = []
  const pushText = (v: string) => {
    if (!v) return
    const last = out[out.length - 1]
    if (last?.t === 'text') last.v += v
    else out.push({ t: 'text', v })
  }
  let at = 0
  for (const m of text.matchAll(INLINE_RE)) {
    pushText(text.slice(at, m.index))
    if (m[1] !== undefined) {
      out.push({ t: 'bold', v: m[1] })
    } else {
      const href = safeHref(m[3])
      if (href) out.push({ t: 'link', v: m[2], href })
      else pushText(m[2])
    }
    at = (m.index ?? 0) + m[0].length
  }
  pushText(text.slice(at))
  return out
}

const BULLET_RE = /^\s*(?:[-•*])\s+(.*)$/
const NUMBER_RE = /^\s*\d{1,2}[.)]\s+(.*)$/

export function parseAssistantText(text: string): Block[] {
  const blocks: Block[] = []
  let para: Inline[][] | null = null
  let list: { type: 'ul' | 'ol'; items: Inline[][] } | null = null
  const close = () => {
    if (para) blocks.push({ type: 'p', lines: para })
    if (list) blocks.push(list)
    para = null
    list = null
  }
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    // כותרות Markdown שהמודל בכל זאת כתב — כטקסט מודגש
    const line = raw.replace(/^\s*#{1,6}\s+(.*)$/, '**$1**')
    if (!line.trim()) {
      close()
      continue
    }
    const b = BULLET_RE.exec(line)
    const n = b ? null : NUMBER_RE.exec(line)
    const hit = b ?? n
    if (hit) {
      const kind = b ? 'ul' : 'ol'
      if (!list || list.type !== kind) {
        close()
        list = { type: kind, items: [] }
      }
      list.items.push(parseInline(hit[1]))
      continue
    }
    if (!para) {
      close()
      para = []
    }
    para.push(parseInline(line.trim()))
  }
  close()
  return blocks
}

const DETAIL_PAGES: [RegExp, string][] = [
  [/^\/events\/[^/]+$/, 'דף האירוע'],
  [/^\/vehicles\/[^/]+$/, 'דף הרכב'],
  [/^\/customers\/[^/]+$/, 'דף הלקוח'],
  [/^\/contractors\/[^/]+$/, 'דף הקבלן'],
]

/**
 * שם הדף של קישור שהעוזר החזיר ("לו״ז עבודה · 10/12") — נתיב גולמי נקרא
 * הפוך בתוך טקסט עברי. `labels` = ‏`ROUTE_LABELS` של התפריט.
 */
export function linkLabel(href: string, labels: Record<string, string>): string {
  const [path, query = ''] = href.split('?')
  let label = labels[path] ?? DETAIL_PAGES.find(([re]) => re.test(path))?.[1]
  if (!label) {
    const prefix = Object.keys(labels)
      .filter((k) => k !== '/' && path.startsWith(`${k}/`))
      .sort((a, b) => b.length - a.length)[0]
    label = prefix ? labels[prefix] : 'הדף'
  }
  const date = /(?:^|&)date=(\d{4})-(\d{2})-(\d{2})/.exec(query)
  return date ? `${label} · ${date[3]}/${date[2]}` : label
}

/** הטקסט בלי סימני העיצוב — להעתקה */
export function plainText(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, '$1')
    .trim()
}

/* ===== השיחה ============================================================== */

export type PendingState = 'open' | 'running' | 'done' | 'failed' | 'cancelled' | 'superseded' | 'expired'

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  at: string
  /** תשובה שלא הגיעה (שגיאה) — לא נשלחת כהיסטוריה */
  error?: boolean
  /** הכלים שרצו בדרך — "מחפש בנתונים", "בודק את הרכבים" */
  steps?: string[]
  pending?: AssistantPending | null
  pendingState?: PendingState
  /** מה בוצע אחרי "אשר", או למה נכשל */
  outcome?: string[]
}

/** כמה הודעות נשמרות בדפדפן */
export const KEEP_MESSAGES = 60
/** כמה נשלחות לשרת (הוא חותך שוב) */
export const SEND_MESSAGES = 16

export const STORAGE_PREFIX = 'vl-assistant:'

/** ההיסטוריה שנשלחת עם הודעה: רק טקסט, בלי שגיאות, בסדר */
export function historyForServer(messages: ChatMessage[]): { role: 'user' | 'assistant'; text: string }[] {
  return messages
    .filter((m) => !m.error && m.text.trim())
    .slice(-SEND_MESSAGES)
    .map((m) => ({ role: m.role, text: m.text }))
}

/**
 * הודעה חדשה עם שינוי ממתין: השרת השאיר פתוח רק אותו (`assistant_pending_put`
 * מחליף את הקודם), ולכן כל שינוי פתוח קודם מסומן "הוחלף".
 */
export function supersedeOpen(messages: ChatMessage[]): ChatMessage[] {
  return messages.map((m) => (m.pendingState === 'open' ? { ...m, pendingState: 'superseded' as const } : m))
}

/** מה שנשמר: מעט הודעות, בלי מצב "רץ" שלא יחזור אחרי רענון */
export function messagesToStore(messages: ChatMessage[]): ChatMessage[] {
  return messages.slice(-KEEP_MESSAGES).map((m) => (m.pendingState === 'running' ? { ...m, pendingState: 'open' as const } : m))
}

export function messagesFromStore(raw: string | null): ChatMessage[] {
  if (!raw) return []
  try {
    const v = JSON.parse(raw) as unknown
    if (!Array.isArray(v)) return []
    return v
      .filter(
        (m): m is ChatMessage =>
          !!m &&
          typeof m === 'object' &&
          ((m as ChatMessage).role === 'user' || (m as ChatMessage).role === 'assistant') &&
          typeof (m as ChatMessage).text === 'string' &&
          typeof (m as ChatMessage).id === 'string',
      )
      .slice(-KEEP_MESSAGES)
  } catch {
    return []
  }
}

/** שינוי שעבר את זמנו לא יאושר בשרת — מסמנים אותו מראש */
export function expirePending(messages: ChatMessage[], now: number): ChatMessage[] {
  let changed = false
  const out = messages.map((m) => {
    if (m.pendingState !== 'open' || !m.pending) return m
    if (Date.parse(m.pending.expires_at) > now) return m
    changed = true
    return { ...m, pendingState: 'expired' as const }
  })
  return changed ? out : messages
}

/* ===== הכרטיס וההגדרות ===================================================== */

export const AREA_LABELS: Record<AssistantArea, string> = {
  crew: 'צוות ושיבוץ',
  attendance: 'נוכחות',
  money: 'כסף',
  fleet: 'רכבים',
  system: 'אינטגרציות',
  general: 'כללי',
}

export const TONE_DOT: Record<AssistantTone, string> = {
  danger: 'bg-error',
  warning: 'bg-warning',
  success: 'bg-success',
  info: 'bg-info',
}

/** אותו כלל כמו `assistant_digest_settings_save` */
export const isDigestTime = (s: string) => /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(s)

/** הצעות לשאלה ראשונה — אחת מכל נושא שהבעלים ביקש */
export const SUGGESTIONS = [
  'מי עבד אתמול וכמה שעות?',
  'תכין שיבוץ לשבוע הבא',
  'איך החודש מבחינת הכנסות ורווח?',
  'מה השתנה היום באירועים ומי שינה?',
  'אילו מסמכים של רכבים פגים החודש?',
] as const
