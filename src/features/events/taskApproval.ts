/**
 * אישור לביצוע פר משימה (0244) — החלק הטהור.
 *
 * האמת בשרת: `tasks.approval` נכתב רק דרך `set_task_approval` /
 * `set_event_approval`, ו-`events.approved_at` = כל משימות וייפר החיות מאושרות.
 * כאן רק מה שהמסך אומר עליהן.
 */
import type { PerformedBy, TaskApproval } from '../../types/domain'

export type ApprovalChoice = 'pending' | 'approved' | 'declined'

export interface TaskApprovalRow {
  id: string
  approval: TaskApproval
  performed_by: PerformedBy | null
}

export const APPROVAL_LABELS: Record<ApprovalChoice, string> = {
  pending: 'ממתין לאישור',
  approved: 'מאושר לביצוע',
  declined: 'לא מאושר',
}

export function choiceOf(approval: TaskApproval | undefined): ApprovalChoice {
  return approval ?? 'pending'
}

export function stateOf(choice: ApprovalChoice): TaskApproval {
  return choice === 'pending' ? null : choice
}

/**
 * כמה ממשימות וייפר מאושרות — לתג "אושרו X מתוך Y" בראש הדף, כשהאירוע
 * אושר בחלקו. משימה בביצוע ארקו אינה נספרת: היא אינה של וייפר לאשר.
 */
export function approvalProgress(rows: TaskApprovalRow[]): { approved: number; total: number } {
  const viper = rows.filter((r) => (r.performed_by ?? 'viper') !== 'arko')
  return { approved: viper.filter((r) => r.approval === 'approved').length, total: viper.length }
}
