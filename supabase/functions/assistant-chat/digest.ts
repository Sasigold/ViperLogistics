// הסיכום היומי של עוזר ה-AI (0250 §6).
//
// התזמון במסד (pg_cron → `app.assistant_digest_kick`) קורא לפונקציית הקצה
// `assistant-digest` רק כשהשעה שנקבעה הגיעה ויש מנהל שעוד לא קיבל את הסיכום
// של היום. כאן: לכל מנהל כזה — אותו איסוף של כרטיס "מה חשוב היום" (בשמו, כמו
// בחלונית), אותו ניסוח, ושמירה דרך `app.assistant_digest_store`, ששולחת את
// ההתראה פעם אחת בלבד גם אם שתי ריצות חופפות.

import { service } from '../whatsapp-webhook/db.ts'
import { composeBrief, digestText } from '../_shared/assistantWeb.ts'
import { israelNow } from '../_shared/whatsapp.ts'
import { gatherBrief, webToolCtx } from './tools.ts'

export interface DigestRun {
  targets: number
  sent: number
  failed: number
}

export async function runDigest(now = new Date()): Promise<DigestRun> {
  const day = israelNow(now).date
  const targets = (await service((tx) => tx`
    select x.id::text as id, p.user_id::text as user_id
      from app.assistant_digest_targets() as x(id)
      join profiles p on p.id = x.id`)) as unknown as { id: string; user_id: string }[]

  let sent = 0
  let failed = 0
  for (const t of targets) {
    try {
      const items = composeBrief(await gatherBrief(webToolCtx({ uid: t.user_id, profileId: t.id }, now)))
      const { title, body } = digestText(items)
      const ok = await service(async (tx) => {
        const [r] = await tx`
          select app.assistant_digest_store(${t.id}::uuid, ${day}::date, ${tx.json(items as never)}, ${title}, ${body}) as ok`
        return r.ok === true
      })
      if (ok) sent++
    } catch (e) {
      failed++
      console.error('assistant digest:', t.id, e)
    }
  }
  return { targets: targets.length, sent, failed }
}
