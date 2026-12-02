/**
 * הקישור לביצוע ההקמה/הפירוק ב-ViperFlow (0243).
 *
 * הטבלה `viperflow_task_links` נכתבת רק בקליטה מ-ViperFlow, ונקראת כאן ישירות:
 * RLS מחזירה שורה רק לראש הצוות של המשימה (עובד, עובד קבלן או צוות לקוח,
 * משימה שפורסמה) ולמי שמחזיק `events.viperflow_task_link`. לכן אין כאן שום
 * בדיקת "האם אני ראש הצוות" — מה שחזר הוא מה שמותר להציג.
 *
 * המפתחות מתחילים ב-`events` / `attendance`, כדי שהשידור החי
 * (`useRealtimeSync`) ירענן אותם כשהאירוע או המשמרת זזים.
 */
import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import type { ViperflowTaskLink } from '../../types/domain'

export const TASK_LINK_LABELS: Record<ViperflowTaskLink['kind'], string> = {
  setup: 'ביצוע ההקמה',
  teardown: 'ביצוע הפירוק',
}

/** מצב המשימה ב-ViperFlow, במילים של הצוות. `pending` אינו נאמר. */
export function fieldStatusLabel(status: string | null): string | null {
  if (status === 'in_progress') return 'בתהליך'
  if (status === 'completed') return 'הושלם'
  return null
}

/** הקישורים של אירוע — לכפתורים בראש דף האירוע. הקמה לפני פירוק. */
export function useEventViperflowTaskLinks(eventId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: ['events', 'viperflow_task_links', eventId],
    enabled: !!eventId && enabled,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('viperflow_task_links')
        .select('*')
        .eq('event_id', eventId!)
      if (error) throw error
      return ((data ?? []) as ViperflowTaskLink[]).sort((a, b) => a.kind.localeCompare(b.kind))
    },
  })
}

/** הקישור של משימה אחת — לפרטי המשימה במשמרת. */
export function useTaskViperflowLink(taskId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: ['attendance', 'viperflow_task_link', taskId],
    enabled: !!taskId && enabled,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('viperflow_task_links')
        .select('*')
        .eq('task_id', taskId!)
        .maybeSingle()
      if (error) throw error
      return (data as ViperflowTaskLink | null) ?? null
    },
  })
}
