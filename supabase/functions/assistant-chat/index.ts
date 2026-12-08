// assistant-chat — עוזר ה-AI שבתוך האפליקציה (0250, `docs/ASSISTANT.md`).
//
// חלונית צד שנפתחת מכל עמוד, למנהלי מערכת בלבד (`assistant.chat`, ‏`applies_to`
// ריק — אף שכבה לא יכולה להעניק אותו). אותו מנוע של עוזר הוואטסאפ (0236):
// כל כלי רץ בשם המשתמש ישירות מול Postgres (`SUPABASE_DB_URL`, ‏`set local role
// authenticated`), כך ש-RLS, ההרשאות והטריגרים פוסקים כמו בדפדפן; שינוי רק
// מוכן ונבדק בטרנזקציה שמתבטלת, ורץ אחרי "אשר" — בדיוק מה שהוצג.
//
// בקשה אחת = פעולה אחת (POST, JSON):
//   { op: 'brief' }                           → כרטיס "מה חשוב היום" + השינוי שממתין (בלי AI)
//   { op: 'turn', text, history, page }       → NDJSON: {type:'tool'}… ואז {type:'done'} או {type:'error'}
//   { op: 'confirm', id }                     → מריץ את השינוי שממתין, בטרנזקציה אחת
//   { op: 'cancel', id }                      → מבטל אותו
//
// השיחה נשמרת בדפדפן בלבד (בחירת הבעלים) ונשלחת עם כל הודעה; בשרת נשמרים
// רק השינוי שממתין (`assistant_pending`) ושורת שימוש בלי טקסט (`assistant_usage`).
//
// סודות: ANTHROPIC_API_KEY (קיים כבר, של payslip-read/invoice-read/whatsapp-webhook),
// SUPABASE_DB_URL; רשות: ASSISTANT_CHAT_MODEL (ברירת מחדל Haiku), ASSISTANT_CHAT_EFFORT.
// פריסה רגילה — אימות JWT נשאר פעיל. מייבא מ-whatsapp-webhook/ (הכלים והחיבור
// למסד), ולכן שתי התיקיות צריכות להיות בשרת.

import { createClient } from 'npm:@supabase/supabase-js@2'
import { cleanHistory, cleanPage, composeBrief, MESSAGE_CHARS, toolLabel, webContextBlock } from '../_shared/assistantWeb.ts'
import { israelNow } from '../_shared/whatsapp.ts'
import { asUser, becomeUser, dbError, service } from '../whatsapp-webhook/db.ts'
import type { ExecResult, PendingOp, ToolCtx } from '../whatsapp-webhook/tools.ts'
import { aiError, runWebTurn, webModel } from './agent.ts'
import { execAny, gatherBrief } from './tools.ts'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

/** זמן לכל הודעה, בתוך גבול הזמן של הפונקציה */
const TURN_MS = 100_000

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
}

interface Me {
  uid: string
  profileId: string
  name: string
  caps: Record<string, boolean>
}

/** מי שולח: ה-JWT מאומת מול Auth, וההרשאה נשאלת מהמסד בשמו */
async function whoIs(req: Request): Promise<Me | Response> {
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!token) return json({ error: 'לא מחובר' }, 401)
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await sb.auth.getUser(token)
  if (error || !data.user) return json({ error: 'לא מחובר' }, 401)
  const uid = data.user.id
  const r = await asUser(uid, 'read', async (tx) => {
    const [x] = await tx`select get_my_permissions() as me, app.has('assistant.chat') as allowed`
    return x as { me: { capabilities?: Record<string, boolean>; profile?: { id?: string; full_name?: string } } | null; allowed: boolean }
  })
  if (!r.me?.profile?.id) return json({ error: 'לא נמצא פרופיל למשתמש' }, 403)
  if (r.allowed !== true) return json({ error: 'העוזר זמין למנהלי מערכת בלבד' }, 403)
  return { uid, profileId: r.me.profile.id, name: r.me.profile.full_name ?? '', caps: r.me.capabilities ?? {} }
}

function toolCtx(me: Me, now: Date): ToolCtx {
  return {
    uid: me.uid,
    profileId: me.profileId,
    isAdmin: true,
    offered: new Set(),
    // אין כאן קבוצה ואין קובץ: הכלים של וואטסאפ רואים צ'אט פרטי
    chat: { id: 'web', isGroup: false, participants: [], botWid: '' },
    today: israelNow(now).date,
    now,
    // קישורים יחסיים: החלונית פותחת אותם בתוך האפליקציה
    appUrl: '',
    file: null,
    anthropicKey: Deno.env.get('ANTHROPIC_API_KEY') ?? '',
  }
}

interface PendingOut {
  id: string
  preview: string[]
  links: string[]
  expires_at: string
}

async function openPending(profileId: string): Promise<PendingOut | null> {
  return await service(async (tx) => {
    const [r] = await tx`select app.assistant_pending_open(${profileId}::uuid) as p`
    return (r.p ?? null) as PendingOut | null
  })
}

async function logUsage(
  me: Me,
  kind: 'turn' | 'confirm' | 'brief',
  x: { model?: string | null; usage?: unknown; rounds?: number; tools?: string[]; stop?: string | null; prepared?: number; ms: number; error?: string | null },
) {
  try {
    await service((tx) => tx`
      select app.assistant_usage_log(${me.profileId}::uuid, ${kind}, ${x.model ?? null}, ${tx.json((x.usage ?? {}) as never)},
                                     ${x.rounds ?? 0}::int, array(select jsonb_array_elements_text(${tx.json(x.tools ?? [])})),
                                     ${x.stop ?? null}, ${x.prepared ?? 0}::int,
                                     ${x.ms}::int, ${x.error ?? null})`)
  } catch (e) {
    console.error('assistant usage log:', e)
  }
}

/** תשובה שנכתבת שורה אחרי שורה (JSON בכל שורה), כדי שהחלונית תראה מה רץ */
function ndjson(run: (send: (o: unknown) => void) => Promise<void>): Response {
  const enc = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (o: unknown) => {
        try {
          controller.enqueue(enc.encode(`${JSON.stringify(o)}\n`))
        } catch {
          // הדפדפן סגר את החיבור; ההודעה עדיין נרשמת
        }
      }
      try {
        await run(send)
      } catch (e) {
        console.error('assistant turn:', e)
        send({ type: 'error', message: 'משהו השתבש' })
      } finally {
        try {
          controller.close()
        } catch {
          // כבר נסגר
        }
      }
    },
  })
  return new Response(stream, {
    headers: { ...cors, 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' },
  })
}

const FALLBACK: Record<string, string> = {
  deadline: 'לקח לי יותר מדי זמן. נסה לנסח את הבקשה בקצרה, או לפצל אותה.',
  refusal: 'לא אוכל לעזור בזה.',
  max_rounds: 'לא הצלחתי להשלים את הבקשה. נסה לנסח אותה אחרת.',
  max_tokens: 'התשובה נקטעה. נסה לבקש פחות בבת אחת.',
  end: 'לא הבנתי. אפשר לנסח אחרת?',
}

// ===== הפעולות ===============================================================

async function brief(me: Me): Promise<Response> {
  const t0 = Date.now()
  const ctx = toolCtx(me, new Date())
  const [input, pending] = [await gatherBrief(ctx), await openPending(me.profileId)]
  await logUsage(me, 'brief', { ms: Date.now() - t0 })
  return json({ items: composeBrief(input), pending, configured: !!ctx.anthropicKey })
}

async function turn(me: Me, body: Record<string, unknown>): Promise<Response> {
  const text = typeof body.text === 'string' ? body.text.trim().slice(0, MESSAGE_CHARS) : ''
  if (!text) return json({ error: 'ההודעה ריקה' }, 400)
  const now = new Date()
  const ctx = toolCtx(me, now)
  if (!ctx.anthropicKey) return json({ error: 'העוזר עוד לא הוגדר: חסר מפתח ה-API של Anthropic בשרת' }, 503)

  const allowed = await service(async (tx) => {
    const [r] = await tx`select app.assistant_turn_allowed(${me.profileId}::uuid) as ok`
    return r.ok === true
  })
  if (!allowed) return json({ error: 'הגעת לתקרת ההודעות לשעה. נסה שוב מאוחר יותר' }, 429)

  const pending = await openPending(me.profileId)
  const { date, time } = israelNow(now)
  const context = webContextBlock({
    nowDate: date,
    nowTime: time,
    name: me.name,
    page: cleanPage(body.page),
    pending: pending?.preview ?? null,
  })
  const history = cleanHistory(body.history)

  return ndjson(async (send) => {
    send({ type: 'start' })
    const t0 = Date.now()
    let result
    try {
      result = await runWebTurn({
        ctx,
        caps: me.caps,
        history,
        context,
        userText: text,
        deadline: t0 + TURN_MS,
        onTool: (name) => send({ type: 'tool', name, label: toolLabel(name) }),
      })
    } catch (e) {
      console.error('assistant ai:', e)
      const message = aiError(e)
      send({ type: 'error', message })
      await logUsage(me, 'turn', { model: webModel(), ms: Date.now() - t0, error: e instanceof Error ? e.message : String(e) })
      return
    }

    let pendingOut: PendingOut | null = null
    if (result.pending.length) {
      const ops = result.pending
      const preview = ops.flatMap((p) => p.preview)
      const links = [...new Set(ops.flatMap((p) => p.links ?? []))].slice(0, 3)
      const put = await service(async (tx) => {
        const [r] = await tx`
          select app.assistant_pending_put(${me.profileId}::uuid, ${tx.json(ops as never)},
                                           array(select jsonb_array_elements_text(${tx.json(preview)})),
                                           array(select jsonb_array_elements_text(${tx.json(links)}))) as p`
        return r.p as { id: string; expires_at: string }
      })
      pendingOut = { id: put.id, preview, links, expires_at: put.expires_at }
    }
    const reply = result.text || (pendingOut ? 'הכנתי את השינוי. עבור עליו ואשר.' : FALLBACK[result.stop])
    send({ type: 'done', text: reply, pending: pendingOut, stop: result.stop })
    await logUsage(me, 'turn', {
      model: result.model ?? webModel(),
      usage: result.usage,
      rounds: result.rounds,
      tools: result.tools,
      stop: result.stop,
      prepared: result.pending.length,
      ms: Date.now() - t0,
    })
  })
}

async function confirm(me: Me, body: Record<string, unknown>): Promise<Response> {
  const id = typeof body.id === 'string' && /^[0-9a-f-]{36}$/i.test(body.id) ? body.id : null
  if (!id) return json({ error: 'חסר מזהה השינוי' }, 400)
  const t0 = Date.now()
  const ctx = toolCtx(me, new Date())
  let claimed = false
  try {
    const out = await service(async (tx) => {
      // התפיסה והביצוע באותה טרנזקציה: נכשל — הכול חוזר, והשינוי מסומן כנכשל אחר כך
      const [c] = await tx`select app.assistant_pending_claim(${id}::uuid, ${me.profileId}::uuid) as c`
      claimed = true
      const ops = (c.c as { ops: PendingOp[] }).ops
      await becomeUser(tx, me.uid)
      const results: ExecResult[] = []
      for (const op of ops) results.push(await execAny(tx, ctx, op, false))
      await tx.unsafe('reset role')
      await tx`select app.assistant_pending_finish(${id}::uuid, true, ${tx.json(results as never)}, null)`
      return { results, links: [...new Set(ops.flatMap((o) => o.links ?? []))].slice(0, 3) }
    })
    await logUsage(me, 'confirm', { prepared: out.results.length, ms: Date.now() - t0 })
    return json({ ok: true, done: out.results.map((r) => r.done), links: out.links })
  } catch (e) {
    const why = dbError(e)
    if (claimed) {
      console.error('assistant confirm:', e)
      await service((tx) => tx`select app.assistant_pending_finish(${id}::uuid, false, null, ${why})`).catch((x) =>
        console.error('assistant confirm finish:', x),
      )
    }
    await logUsage(me, 'confirm', { ms: Date.now() - t0, error: why })
    return json({ ok: false, error: why })
  }
}

async function cancel(me: Me, body: Record<string, unknown>): Promise<Response> {
  const id = typeof body.id === 'string' && /^[0-9a-f-]{36}$/i.test(body.id) ? body.id : null
  if (!id) return json({ error: 'חסר מזהה השינוי' }, 400)
  const cancelled = await service(async (tx) => {
    const [r] = await tx`select app.assistant_pending_cancel(${id}::uuid, ${me.profileId}::uuid) as ok`
    return r.ok === true
  })
  return json({ cancelled })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)
  try {
    const me = await whoIs(req)
    if (me instanceof Response) return me
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    switch (body.op) {
      case 'brief':
        return await brief(me)
      case 'turn':
        return await turn(me, body)
      case 'confirm':
        return await confirm(me, body)
      case 'cancel':
        return await cancel(me, body)
    }
    return json({ error: 'פעולה לא מוכרת' }, 400)
  } catch (e) {
    console.error('assistant-chat:', e)
    return json({ error: dbError(e) }, 500)
  }
})
