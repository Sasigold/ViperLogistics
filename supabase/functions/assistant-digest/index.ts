// הסיכום היומי של עוזר ה-AI (0250 §6) — הכניסה מהתזמון.
//
// pg_cron כל רבע שעה → `app.assistant_digest_kick()` → POST לכאן עם
// `x-digest-secret` (‏Vault: ‏assistant_digest_url / assistant_digest_secret).
// בלי JWT: הסוד הוא האימות (`--no-verify-jwt`; בשרת — חריג ב-main/index.ts,
// כמו fleet-departure-sweep). העבודה עצמה ב-assistant-chat/digest.ts, ולכן
// התיקיות assistant-chat/ ו-whatsapp-webhook/ צריכות להיות בשרת לידה.
//
// סודות: ASSISTANT_DIGEST_SECRET, ‏SUPABASE_DB_URL. בלי AI — המספרים מהמסד
// והניסוח בקוד, ולכן אין כאן עלות של מודל.

import { runDigest } from '../assistant-chat/digest.ts'

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)
  const secret = Deno.env.get('ASSISTANT_DIGEST_SECRET') ?? ''
  if (!secret) return json({ error: 'digest secret not configured' }, 503)
  if (req.headers.get('x-digest-secret') !== secret) return json({ error: 'forbidden' }, 403)
  try {
    return json(await runDigest())
  } catch (e) {
    console.error('assistant digest run:', e)
    return json({ error: 'digest failed' }, 500)
  }
})
