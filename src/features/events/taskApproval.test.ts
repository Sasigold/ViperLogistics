import { describe, expect, it } from 'vitest'
import { approvalProgress, choiceOf, stateOf } from './taskApproval'

describe('taskApproval', () => {
  it('null is pending, and back', () => {
    expect(choiceOf(null)).toBe('pending')
    expect(choiceOf(undefined)).toBe('pending')
    expect(choiceOf('declined')).toBe('declined')
    expect(stateOf('pending')).toBeNull()
    expect(stateOf('approved')).toBe('approved')
  })

  it('counts only Viper tasks', () => {
    expect(
      approvalProgress([
        { id: 'a', approval: 'approved', performed_by: 'viper' },
        { id: 'b', approval: null, performed_by: null },
        { id: 'c', approval: 'declined', performed_by: 'arko' },
        { id: 'd', approval: null, performed_by: 'arko' },
      ]),
    ).toEqual({ approved: 1, total: 2 })
  })
})
