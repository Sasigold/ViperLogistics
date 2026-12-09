/**
 * עוזר ה-AI — הקריאות לשרת. הכרטיס, האישור והביטול עוברים ב-`invokeFunction`;
 * הודעה נקראת כזרם (שורת JSON לכל צעד), ולכן היא `fetch` ישיר עם הטוקן.
 * הסיכום היומי וההגדרות שלו הם RPC רגילים (0250 §6).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { invokeFunction, supabase } from '../../lib/supabase'
import type { AssistantBrief, AssistantDigestSettings, AssistantDigestToday, AssistantStreamEvent } from '../../types/domain'
import { createNdjsonReader } from './assistant'

const FN = 'assistant-chat'

export const assistantKeys = {
  brief: ['assistant', 'brief'] as const,
  digest: ['assistant', 'digest'] as const,
}

/** "מה חשוב היום" — מספרים מהמסד בלי AI; נטען כשהחלונית נפתחת */
export function useAssistantBrief(enabled: boolean) {
  return useQuery({
    queryKey: assistantKeys.brief,
    enabled,
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: () => invokeFunction<AssistantBrief>(FN, { op: 'brief' }),
  })
}

/** הסיכום של היום וההגדרות — לנקודה שעל הכפתור */
export function useAssistantDigest(enabled: boolean) {
  return useQuery({
    queryKey: assistantKeys.digest,
    enabled,
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('assistant_digest_today')
      if (error) throw error
      return data as AssistantDigestToday
    },
  })
}

export function useMarkDigestSeen() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('assistant_digest_seen')
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: assistantKeys.digest }),
  })
}

export function useSaveDigestSettings() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (s: AssistantDigestSettings) => {
      const { data, error } = await supabase.rpc('assistant_digest_settings_save', {
        p_enabled: s.enabled,
        p_time: s.time,
      })
      if (error) throw error
      return data as AssistantDigestSettings
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: assistantKeys.digest }),
  })
}

export const confirmPending = (id: string) =>
  invokeFunction<{ ok: boolean; done?: string[]; links?: string[]; error?: string }>(FN, { op: 'confirm', id })

export const cancelPending = (id: string) => invokeFunction<{ cancelled: boolean }>(FN, { op: 'cancel', id })

/**
 * הודעה אחת: האירועים מגיעים ל-`onEvent` לפי הסדר (start, ‏tool…, ואז done או
 * error). שגיאה לפני שהזרם התחיל (תקרה, מפתח חסר, הרשאה) נזרקת כ-Error עם
 * ההודעה בעברית מהשרת.
 */
export async function streamTurn(opts: {
  text: string
  history: { role: 'user' | 'assistant'; text: string }[]
  page: string
  signal: AbortSignal
  onEvent: (e: AssistantStreamEvent) => void
}): Promise<void> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error('ההתחברות פגה. יש להתחבר מחדש')

  const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL as string}/functions/v1/${FN}`, {
    method: 'POST',
    signal: opts.signal,
    headers: {
      Authorization: `Bearer ${token}`,
      apikey: import.meta.env.VITE_SUPABASE_ANON_KEY as string,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ op: 'turn', text: opts.text, history: opts.history, page: opts.page }),
  })

  if (!res.ok || !res.body) {
    const body = (await res.json().catch(() => null)) as { error?: string; message?: string } | null
    throw new Error(body?.error ?? body?.message ?? 'העוזר לא זמין כרגע')
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  const ndjson = createNdjsonReader(opts.onEvent)
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    ndjson.push(decoder.decode(value, { stream: true }))
  }
  ndjson.push(decoder.decode())
  ndjson.end()
}
