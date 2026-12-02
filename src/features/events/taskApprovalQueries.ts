/**
 * אישור לביצוע פר משימה (0244) — קריאה וכתיבה.
 *
 * שאילתה נפרדת על `tasks` ולא עמודה ב-`work_board_view` (שהוגדר מחדש 21
 * פעם): RLS מחזירה לוייפר רק משימות וייפר, וללקוח (ארקו) גם את אלה שעברו
 * אליו — כולל אלה שוייפר לא אישרה. המפתח מתחיל ב-`workboard`, כדי שהשידור
 * החי ירענן אותו.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import type { TaskApproval } from '../../types/domain'
import type { TaskApprovalRow } from './taskApproval'

export function useEventTaskApprovals(eventId: string | undefined) {
  return useQuery({
    queryKey: ['workboard', 'approval', eventId],
    enabled: !!eventId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('tasks')
        .select('id, approval, performed_by')
        .eq('event_id', eventId!)
        .is('deleted_at', null)
      if (error) throw error
      return (data ?? []) as TaskApprovalRow[]
    },
  })
}

function useInvalidateApproval(eventId: string | undefined) {
  const qc = useQueryClient()
  return () => {
    void qc.invalidateQueries({ queryKey: ['workboard'] })
    void qc.invalidateQueries({ queryKey: ['events'] })
    void qc.invalidateQueries({ queryKey: ['calendar'] })
    void qc.invalidateQueries({ queryKey: ['event_activity', eventId] })
  }
}

export function useSetTaskApproval(eventId: string | undefined) {
  const invalidate = useInvalidateApproval(eventId)
  return useMutation({
    mutationFn: async ({ taskId, state }: { taskId: string; state: TaskApproval }) => {
      const { error } = await supabase.rpc('set_task_approval', { p_task_id: taskId, p_state: state })
      if (error) throw error
    },
    onSuccess: invalidate,
  })
}

export function useSetEventApproval(eventId: string | undefined) {
  const invalidate = useInvalidateApproval(eventId)
  return useMutation({
    mutationFn: async (state: TaskApproval) => {
      const { error } = await supabase.rpc('set_event_approval', { p_event_id: eventId, p_state: state })
      if (error) throw error
    },
    onSuccess: invalidate,
  })
}
