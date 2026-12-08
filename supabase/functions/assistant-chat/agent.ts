// הודעה אחת מול Claude (0250): ההנחיה והכלים הקבועים במטמון, ההקשר המשתנה
// (עכשיו, מי, העמוד הפתוח, מה ממתין) בתוך ההודעה — כך שהקידומת זהה מהודעה
// להודעה. הלולאה היא של עוזר הוואטסאפ (`_shared/assistantLoop.ts`).
//
// המודל: Haiku (בחירת הבעלים). אין לו חלופה בצד השרת, ולכן אין כאן `fallbacks`
// (הוא נדחה ב-400); בלי `temperature`/`top_p` ובלי חשיבה מפורשת — ברירת המחדל
// של המודל (חשיבה מסתגלת) ו-`effort` בלבד.

import Anthropic from 'npm:@anthropic-ai/sdk@0.129.0'
import { apiTool } from '../_shared/assistant.ts'
import { WEB_MAX_ROUNDS, WEB_MODEL, WEB_SYSTEM_PROMPT, webToolsFor } from '../_shared/assistantWeb.ts'
import { runLoop } from '../_shared/assistantLoop.ts'
import type { LoopResult, ModelReply, Msg } from '../_shared/assistantLoop.ts'
import type { PendingOp, ToolCtx } from '../whatsapp-webhook/tools.ts'
import { runWebTool } from './tools.ts'

export interface WebTurnInput {
  ctx: ToolCtx
  caps: Record<string, boolean>
  history: Msg[]
  /** ההקשר (webContextBlock) והטקסט של המשתמש */
  context: string
  userText: string
  /** רגע (ms) שאחריו לא פותחים סבב נוסף */
  deadline: number
  /** לפני כל כלי — החלונית מציגה מה רץ */
  onTool?: (name: string) => void
}

const EFFORTS = ['low', 'medium', 'high'] as const
type Effort = (typeof EFFORTS)[number]

export const webModel = () => Deno.env.get('ASSISTANT_CHAT_MODEL') || WEB_MODEL

export async function runWebTurn(input: WebTurnInput): Promise<LoopResult<PendingOp>> {
  const envEffort = Deno.env.get('ASSISTANT_CHAT_EFFORT') as Effort | undefined
  const effort: Effort = envEffort && EFFORTS.includes(envEffort) ? envEffort : 'medium'
  const client = new Anthropic({ apiKey: input.ctx.anthropicKey, maxRetries: 1, timeout: 45_000 })

  const defs = webToolsFor(input.caps, input.ctx.isAdmin)
  input.ctx.offered = new Set(defs.map((d) => d.name))
  const tools = defs.map(apiTool)

  const messages: Msg[] = [...input.history, { role: 'user', content: `${input.context}\n\n${input.userText}` }]

  return await runLoop<PendingOp>(messages, {
    call: async (m) => {
      const reply = await client.messages.create({
        model: webModel(),
        max_tokens: 6000,
        output_config: { effort },
        system: [{ type: 'text', text: WEB_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
        tools: tools as Anthropic.Tool[],
        messages: m as Anthropic.MessageParam[],
      })
      return reply as unknown as ModelReply
    },
    runTool: (name, args, before) => runWebTool(input.ctx, name, args, before),
    now: () => Date.now(),
    deadline: input.deadline,
    maxRounds: WEB_MAX_ROUNDS,
    onTool: input.onTool,
  })
}

/** שורה בעברית למשתמש; השגיאה המלאה ליומן של הפונקציה */
export function aiError(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError) return 'מפתח ה-API של Anthropic אינו תקין'
  if (e instanceof Anthropic.RateLimitError) return 'יש עומס על שירות ה-AI. נסה שוב בעוד דקה'
  if (e instanceof Anthropic.APIConnectionError) return 'אין חיבור לשירות ה-AI. נסה שוב בעוד רגע'
  if (e instanceof Anthropic.APIError) return `שגיאה בשירות ה-AI (${e.status ?? '?'})`
  return 'משהו השתבש'
}
