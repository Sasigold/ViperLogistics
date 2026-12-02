import { Badge, Select } from '../../components/ui'
import { Check, Clock, ICON, STROKE, XCircle } from '../../components/ui/icons'
import type { PerformedBy, TaskApproval } from '../../types/domain'
import { APPROVAL_LABELS, choiceOf, type ApprovalChoice } from './taskApproval'

/**
 * אישור לביצוע של משימה אחת (0244).
 *
 * מנהל המערכת — בורר של שלושה מצבים (ה-RPC דוחה כל אחד אחר; זו הדלת ולא
 * השער). משימה שוייפר לא אישרה כבר אינה גלויה לו, ולכן הבורר שלו תמיד על
 * משימת וייפר. כל השאר (ארקו) — תג לקריאה: מה אושר, מה ממתין, ומה וייפר
 * לא אישרה ועבר אליהם. משימה שארקו לקחו בעצמם אינה מקבלת תג.
 */
export function TaskApprovalControl({
  approval,
  performedBy,
  editable,
  canDecline,
  disabled,
  onChange,
}: {
  approval: TaskApproval | undefined
  performedBy: PerformedBy | null
  editable: boolean
  canDecline: boolean
  disabled?: boolean
  onChange: (choice: ApprovalChoice) => void
}) {
  const choice = choiceOf(approval)
  if (editable && performedBy !== 'arko') {
    return (
      <Select
        selectSize="sm"
        aria-label="אישור לביצוע"
        value={choice}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value as ApprovalChoice)}
      >
        <option value="pending">{APPROVAL_LABELS.pending}</option>
        <option value="approved">{APPROVAL_LABELS.approved}</option>
        {canDecline && <option value="declined">{APPROVAL_LABELS.declined}</option>}
      </Select>
    )
  }
  if (choice === 'declined') {
    return (
      <Badge tone="error">
        <XCircle size={ICON.xs} strokeWidth={STROKE} />
        וייפר לא אישרה
      </Badge>
    )
  }
  if (performedBy === 'arko') return null
  if (choice === 'approved') {
    return (
      <Badge tone="success">
        <Check size={ICON.xs} strokeWidth={STROKE} />
        {APPROVAL_LABELS.approved}
      </Badge>
    )
  }
  return (
    <Badge tone="neutral">
      <Clock size={ICON.xs} strokeWidth={STROKE} />
      {APPROVAL_LABELS.pending}
    </Badge>
  )
}
