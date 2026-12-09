import { describe, expect, it } from 'vitest'
import {
  KEEP_MESSAGES,
  SEND_MESSAGES,
  createNdjsonReader,
  expirePending,
  historyForServer,
  isDigestTime,
  linkLabel,
  messagesFromStore,
  messagesToStore,
  parseAssistantText,
  parseInline,
  plainText,
  safeHref,
  supersedeOpen,
} from './assistant'
import type { ChatMessage } from './assistant'
import type { AssistantStreamEvent } from '../../types/domain'

const msg = (over: Partial<ChatMessage>): ChatMessage => ({
  id: Math.random().toString(36).slice(2),
  role: 'user',
  text: 'שלום',
  at: '2026-12-08T08:00:00Z',
  ...over,
})

describe('createNdjsonReader', () => {
  it('מחבר שורה שנחתכה בין שני חלקים', () => {
    const got: AssistantStreamEvent[] = []
    const r = createNdjsonReader((e) => got.push(e))
    r.push('{"type":"start"}\n{"type":"tool","name":"x",')
    expect(got).toEqual([{ type: 'start' }])
    r.push('"label":"מחפש"}\n')
    r.push('{"type":"done","text":"שלום","pending":null}')
    expect(got).toHaveLength(2)
    r.end()
    expect(got[2]).toEqual({ type: 'done', text: 'שלום', pending: null })
  })

  it('מדלג על שורה פגומה ועל שורות ריקות', () => {
    const got: AssistantStreamEvent[] = []
    const r = createNdjsonReader((e) => got.push(e))
    r.push('\n\n{bad json}\n{"no":"type"}\n{"type":"error","message":"x"}\n')
    r.end()
    expect(got).toEqual([{ type: 'error', message: 'x' }])
  })
})

describe('safeHref', () => {
  it('נתיב פנימי בלבד', () => {
    expect(safeHref('/board?date=2026-11-12')).toBe('/board?date=2026-11-12')
    expect(safeHref('https://evil.example')).toBeNull()
    expect(safeHref('//evil.example/x')).toBeNull()
    expect(safeHref('/\\evil.example')).toBeNull()
    expect(safeHref('javascript:alert(1)')).toBeNull()
    expect(safeHref('/a b')).toBeNull()
  })
})

describe('parseInline', () => {
  it('מודגש, קישור וטקסט', () => {
    expect(parseInline('יש **3 חוסרים** — [פתח בלו״ז](/board?date=2026-12-10).')).toEqual([
      { t: 'text', v: 'יש ' },
      { t: 'bold', v: '3 חוסרים' },
      { t: 'text', v: ' — ' },
      { t: 'link', v: 'פתח בלו״ז', href: '/board?date=2026-12-10' },
      { t: 'text', v: '.' },
    ])
  })

  it('קישור החוצה נשאר טקסט', () => {
    expect(parseInline('ראו [כאן](https://evil.example) עכשיו')).toEqual([{ t: 'text', v: 'ראו כאן עכשיו' }])
  })

  it('כוכביות בודדות אינן מודגש', () => {
    expect(parseInline('5 * 3 = 15')).toEqual([{ t: 'text', v: '5 * 3 = 15' }])
  })
})

describe('parseAssistantText', () => {
  it('פסקאות, רשימה ורשימה ממוספרת', () => {
    const blocks = parseAssistantText('שלום\nשורה שנייה\n\n- אחת\n- **שתיים**\n1. ראשון\n2) שני\n\nסוף')
    expect(blocks.map((b) => b.type)).toEqual(['p', 'ul', 'ol', 'p'])
    expect(blocks[0]).toEqual({ type: 'p', lines: [[{ t: 'text', v: 'שלום' }], [{ t: 'text', v: 'שורה שנייה' }]] })
    expect(blocks[1]).toEqual({ type: 'ul', items: [[{ t: 'text', v: 'אחת' }], [{ t: 'bold', v: 'שתיים' }]] })
    expect(blocks[2]).toEqual({ type: 'ol', items: [[{ t: 'text', v: 'ראשון' }], [{ t: 'text', v: 'שני' }]] })
  })

  it('תבליט • וכותרת הופכת למודגש', () => {
    const blocks = parseAssistantText('## סיכום\n• דבר')
    expect(blocks).toEqual([
      { type: 'p', lines: [[{ t: 'bold', v: 'סיכום' }]] },
      { type: 'ul', items: [[{ t: 'text', v: 'דבר' }]] },
    ])
  })

  it('טקסט ריק — אין קטעים', () => {
    expect(parseAssistantText('  \n\n')).toEqual([])
  })
})

describe('plainText', () => {
  it('מוריד את סימני העיצוב', () => {
    expect(plainText('**שלום** [לוח](/board) ')).toBe('שלום לוח')
  })
})

describe('השיחה בדפדפן', () => {
  it('ההיסטוריה שנשלחת: בלי שגיאות, רק האחרונות', () => {
    const list = [
      msg({ role: 'user', text: 'א' }),
      msg({ role: 'assistant', text: 'נכשל', error: true }),
      ...Array.from({ length: SEND_MESSAGES + 4 }, (_, i) => msg({ role: i % 2 ? 'assistant' : 'user', text: `${i}` })),
    ]
    const h = historyForServer(list)
    expect(h).toHaveLength(SEND_MESSAGES)
    expect(h.some((m) => m.text === 'נכשל')).toBe(false)
    expect(h[h.length - 1].text).toBe(`${SEND_MESSAGES + 3}`)
  })

  it('שינוי חדש מסמן את הפתוח הקודם כ"הוחלף"', () => {
    const p = { id: 'p', preview: ['x'], links: [], expires_at: '2026-12-08T09:00:00Z' }
    const out = supersedeOpen([
      msg({ role: 'assistant', pending: p, pendingState: 'open' }),
      msg({ role: 'assistant', pending: p, pendingState: 'done' }),
    ])
    expect(out.map((m) => m.pendingState)).toEqual(['superseded', 'done'])
  })

  it('שמירה: עד הגבול, ו"רץ" חוזר ל"פתוח"', () => {
    const list = Array.from({ length: KEEP_MESSAGES + 5 }, (_, i) => msg({ text: `${i}` }))
    list[list.length - 1] = msg({ pendingState: 'running' })
    const kept = messagesToStore(list)
    expect(kept).toHaveLength(KEEP_MESSAGES)
    expect(kept[kept.length - 1].pendingState).toBe('open')
  })

  it('קריאה: מסננת זבל ושורד JSON שבור', () => {
    expect(messagesFromStore('not json')).toEqual([])
    expect(messagesFromStore(null)).toEqual([])
    expect(messagesFromStore('{"a":1}')).toEqual([])
    const ok = msg({ text: 'שלום' })
    expect(messagesFromStore(JSON.stringify([ok, { role: 'system', text: 'x', id: 'y' }, 5]))).toEqual([ok])
  })

  it('שינוי שפג — מסומן', () => {
    const p = { id: 'p', preview: ['x'], links: [], expires_at: '2026-12-08T09:00:00Z' }
    const list = [msg({ role: 'assistant', pending: p, pendingState: 'open' })]
    expect(expirePending(list, Date.parse('2026-12-08T08:59:00Z'))).toBe(list)
    expect(expirePending(list, Date.parse('2026-12-08T09:00:01Z'))[0].pendingState).toBe('expired')
  })
})

describe('isDigestTime', () => {
  it('כמו השרת: HH:MM', () => {
    expect(isDigestTime('07:30')).toBe(true)
    expect(isDigestTime('23:59')).toBe(true)
    expect(isDigestTime('7:30')).toBe(false)
    expect(isDigestTime('24:00')).toBe(false)
    expect(isDigestTime('07:60')).toBe(false)
  })
})

describe('linkLabel', () => {
  const labels = { '/': 'דשבורד', '/board': 'לו״ז עבודה', '/reports': 'דוחות', '/reports/load': 'מפת עומסים' }
  it('שם הדף, עם התאריך כשיש', () => {
    expect(linkLabel('/board?date=2026-12-10&task=x', labels)).toBe('לו״ז עבודה · 10/12')
    expect(linkLabel('/reports/load', labels)).toBe('מפת עומסים')
  })
  it('דף פרטים ונתיב לא מוכר', () => {
    expect(linkLabel('/events/30000000-0000-0000-0000-000000000001', labels)).toBe('דף האירוע')
    expect(linkLabel('/reports/other/x', labels)).toBe('דוחות')
    expect(linkLabel('/nowhere', labels)).toBe('הדף')
  })
})
